import { randomUUID } from 'node:crypto';
import type { EventPublisher } from '../../../shared/events/event';
import type { ApprovalRequestId, LicenceId, PersonId } from '../../../shared/identifiers';
import type { RequestId } from '../../../shared/request-id';
import { fail, succeed, type Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { Scope } from '../../identity-and-registry/accounts-and-access-control/index';
import { createPriceList, type PriceVersion } from '../../parking-and-prices/committee-prices/index';
import { priceChangeOf } from './index';
import type {
  ApplyRefusal,
  ApprovalDesk,
  ApprovalReads,
  ApprovalRefusal,
  ApprovalRequest,
  ApprovalsDependencies,
  ApprovalState,
  RequestAwaitingChairPayload,
  RequestedChange,
} from './index';

/** Every approval request, stored whole under its id in the approvals schema (migration 0006). */
export const APPROVAL_REQUESTS_TABLE = 'approvals.requests';

/** Published when a member files a request, so the Chair can be told a request is waiting (ARCHITECTURE_RULES §8). */
export const REQUEST_AWAITING_CHAIR_TOPIC = 'RequestAwaitingChair';

const FILE_REQUEST_OPERATION = 'approvals.fileRequest';

/**
 * The desk, bound to one unit of work. A member files for a place in their own district; the Chair approves or rejects.
 * A request the Chair files is approved at once, as acting directly: nobody stands above the Chair to approve it, and
 * the record shows who decided and why all the same.
 */
export class ApprovalDeskService implements ApprovalDesk {
  constructor(
    private readonly dependencies: ApprovalsDependencies,
    private readonly tables: TableAccess,
    private readonly events: EventPublisher,
  ) {}

  async fileRequest(requestId: RequestId, requesterId: PersonId, requested: RequestedChange, reason: string): Promise<Result<ApprovalRequest, ApprovalRefusal>> {
    const problem = problemWith(requested, reason);
    if (problem !== undefined) {
      return fail(problem);
    }
    const role = await this.dependencies.authorization.roleOf(requesterId);
    if (role === 'chair') {
      return this.actDirectly(requestId, requesterId, requested, reason);
    }
    if (role !== 'member' || !(await this.dependencies.authorization.may(requesterId, FILE_REQUEST_OPERATION, await this.placeOf(requested)))) {
      return fail('not allowed here');
    }
    const request = this.newRequest(requestId, requesterId, requested, reason);
    await this.tables.insert(APPROVAL_REQUESTS_TABLE, request.approvalRequestId, request);
    const payload: RequestAwaitingChairPayload = { approvalRequestId: request.approvalRequestId, kind: request.kind };
    this.events.publish({ topic: REQUEST_AWAITING_CHAIR_TOPIC, payload });
    return succeed(request);
  }

  async approve(_requestId: RequestId, approvalRequestId: ApprovalRequestId, approverId: PersonId): Promise<Result<ApprovalRequest, ApprovalRefusal>> {
    const pending = await this.pendingRequestFor(approvalRequestId, approverId);
    return pending.ok ? this.approveAndApply(pending.value, approverId) : pending;
  }

  async reject(_requestId: RequestId, approvalRequestId: ApprovalRequestId, approverId: PersonId, reason: string): Promise<Result<ApprovalRequest, ApprovalRefusal>> {
    if (isBlank(reason)) {
      return fail('reason required');
    }
    const pending = await this.pendingRequestFor(approvalRequestId, approverId);
    return pending.ok ? succeed(await this.decide(pending.value, 'rejected', approverId, reason.trim())) : pending;
  }

  async actDirectly(requestId: RequestId, chairId: PersonId, requested: RequestedChange, reason: string): Promise<Result<ApprovalRequest, ApprovalRefusal>> {
    const problem = problemWith(requested, reason);
    if (problem !== undefined) {
      return fail(problem);
    }
    if ((await this.dependencies.authorization.roleOf(chairId)) !== 'chair') {
      return fail('only the Chair approves');
    }
    const request = this.newRequest(requestId, chairId, requested, reason);
    await this.tables.insert(APPROVAL_REQUESTS_TABLE, request.approvalRequestId, request);
    return this.approveAndApply(request, chairId);
  }

  /**
   * "Approved" and "applied" in one unit of work (ARCHITECTURE_RULES §8): the request is marked approved first, so the
   * price list's own approvals check, reading through the same unit of work, sees it; then the change is applied. A
   * change that cannot be applied refuses the whole approval, and the entry point rolls everything back.
   */
  private async approveAndApply(request: ApprovalRequest, approverId: PersonId): Promise<Result<ApprovalRequest, ApprovalRefusal>> {
    const approved = await this.decide(request, 'approved', approverId);
    const applied = await this.applyChange(approved);
    return applied.ok ? succeed(approved) : applied;
  }

  private async applyChange(approved: ApprovalRequest): Promise<Result<void, ApplyRefusal>> {
    if (approved.kind === 'unpaid block hours') {
      // Ticketing keeps the hours in its own table, so a scan never waits on this module (Rule D, ADR-30).
      await this.dependencies.unpaidBlock.setHours(this.tables, approved.change.hours, approved.approvalRequestId, approved.decidedAt ?? this.dependencies.clock.now().toISOString());
      return succeed(undefined);
    }
    if (approved.kind !== 'price change') {
      return this.applyLicenceChange(approved, approved.change.licenceId);
    }
    const reads = new ApprovalReadsService(this.tables);
    const prices = createPriceList({ tables: this.tables, isApproved: (approvalRequestId, version) => reads.isApproved(approvalRequestId, priceChangeOf(version)) });
    const version: PriceVersion = {
      versionId: `price-${approved.approvalRequestId}`,
      ...approved.change,
      // The new prices start the moment the Chair approves, by the server clock (Rule I).
      validFrom: approved.decidedAt ?? this.dependencies.clock.now().toISOString(),
    };
    const outcome = await prices.applyApprovedVersion(version, approved.approvalRequestId);
    return outcome.applied ? succeed(undefined) : fail('could not apply the change');
  }

  /**
   * Lino's licences make the move in this unit of work: suspended or revoked (the shift closes, the attendant is refused
   * on the next call), or, for a reinstatement, a new valid licence beside the revoked one (task C19).
   */
  private async applyLicenceChange(approved: ApprovalRequest, licenceId: LicenceId): Promise<Result<void, ApplyRefusal>> {
    const unitOfWork = { transaction: this.tables, events: this.events };
    const { licences } = this.dependencies;
    const outcome =
      approved.kind === 'licence reinstatement'
        ? await licences.reinstate(unitOfWork, licenceId, approved.approvalRequestId, approved.decidedBy ?? approved.requesterId)
        : await licences.applyApprovedStateChange(unitOfWork, licenceId, approved.kind === 'licence suspension' ? 'suspended' : 'revoked', approved.approvalRequestId);
    if (outcome.ok) {
      return succeed(undefined);
    }
    if (outcome.error === 'unknown licence') {
      return fail('unknown licence');
    }
    return fail(outcome.error === 'not a permitted change' || outcome.error === 'already licensed' ? 'not a permitted licence change' : 'could not apply the change');
  }

  /** The request, when this person may decide it now; otherwise the first reason they may not. */
  private async pendingRequestFor(approvalRequestId: ApprovalRequestId, deciderId: PersonId): Promise<Result<ApprovalRequest, ApprovalRefusal>> {
    const request = await this.tables.read<ApprovalRequest>(APPROVAL_REQUESTS_TABLE, approvalRequestId);
    if (request === undefined) {
      return fail('unknown request');
    }
    if (request.requesterId === deciderId) {
      return fail('cannot approve own request');
    }
    if ((await this.dependencies.authorization.roleOf(deciderId)) !== 'chair') {
      return fail('only the Chair approves');
    }
    if (request.state !== 'pending') {
      return fail('already decided');
    }
    return succeed(request);
  }

  private async decide(request: ApprovalRequest, state: Exclude<ApprovalState, 'pending'>, deciderId: PersonId, decisionReason?: string): Promise<ApprovalRequest> {
    const decided: ApprovalRequest = {
      ...request,
      state,
      decidedBy: deciderId,
      decidedAt: this.dependencies.clock.now().toISOString(),
      ...(decisionReason === undefined ? {} : { decisionReason }),
    };
    await this.tables.replace(APPROVAL_REQUESTS_TABLE, decided.approvalRequestId, decided);
    return decided;
  }

  private newRequest(requestId: RequestId, requesterId: PersonId, requested: RequestedChange, reason: string): ApprovalRequest {
    return {
      ...requested,
      approvalRequestId: `approval-${randomUUID()}`,
      requestId,
      requesterId,
      reason: reason.trim(),
      state: 'pending',
      filedAt: this.dependencies.clock.now().toISOString(),
    };
  }

  /** Where the change happens: a price at its site; a licence at its attendant's site, or nowhere (system-wide) when unassigned. */
  private async placeOf(requested: RequestedChange): Promise<Scope> {
    if (requested.kind === 'price change') {
      return { siteId: requested.change.siteId };
    }
    if (requested.kind === 'unpaid block hours') {
      // System-wide: only the Chair acts system-wide, so a member's request is refused and the Chair's is direct.
      return {};
    }
    const siteId = await this.dependencies.siteOfLicence(requested.change.licenceId);
    return siteId === undefined ? {} : { siteId };
  }
}

/** The reads over any tables: the committed ones, or a unit of work's, which then also sees what it has not committed yet. */
export class ApprovalReadsService implements ApprovalReads {
  constructor(private readonly tables: TableAccess) {}

  async requestsIn(state: ApprovalState): Promise<readonly ApprovalRequest[]> {
    return (await this.tables.list<ApprovalRequest>(APPROVAL_REQUESTS_TABLE)).filter((request) => request.state === state);
  }

  requestById(approvalRequestId: ApprovalRequestId): Promise<ApprovalRequest | undefined> {
    return this.tables.read<ApprovalRequest>(APPROVAL_REQUESTS_TABLE, approvalRequestId);
  }

  async isApproved(approvalRequestId: ApprovalRequestId, requested: RequestedChange): Promise<boolean> {
    const request = await this.requestById(approvalRequestId);
    return request?.state === 'approved' && asksForTheSameChange(request, requested);
  }
}

function asksForTheSameChange(stored: RequestedChange, requested: RequestedChange): boolean {
  if (stored.kind === 'price change' && requested.kind === 'price change') {
    return (
      stored.change.siteId === requested.change.siteId &&
      stored.change.firstHourFee === requested.change.firstHourFee &&
      stored.change.eachLaterHourFee === requested.change.eachLaterHourFee &&
      stored.change.dailyCap === requested.change.dailyCap
    );
  }
  if (stored.kind === 'unpaid block hours' && requested.kind === 'unpaid block hours') {
    return stored.change.hours === requested.change.hours;
  }
  if (stored.kind === 'price change' || requested.kind === 'price change' || stored.kind === 'unpaid block hours' || requested.kind === 'unpaid block hours') {
    return false;
  }
  return stored.kind === requested.kind && stored.change.licenceId === requested.change.licenceId;
}

/** What is wrong with a request before anyone looks at who files it: no reason, or prices that are not whole pounds, zero or more. */
function problemWith(requested: RequestedChange, reason: string): ApprovalRefusal | undefined {
  if (isBlank(reason)) {
    return 'reason required';
  }
  if (requested.kind === 'price change') {
    const { firstHourFee, eachLaterHourFee, dailyCap } = requested.change;
    // The price list's own rule for a well-formed version (committee-prices, task B1), checked here so the member sees it at once.
    if (![firstHourFee, eachLaterHourFee, dailyCap].every((amount) => Number.isInteger(amount) && amount >= 0)) {
      return 'prices must be whole pounds, zero or more';
    }
  }
  if (requested.kind === 'unpaid block hours' && !(Number.isInteger(requested.change.hours) && requested.change.hours > 0)) {
    return 'hours must be a whole number above zero';
  }
  return undefined;
}

function isBlank(text: string): boolean {
  return text.trim() === '';
}
