import type { EventPublisher } from '../../../shared/events/event';
import type { DistrictId, LicenceId, SiteId } from '../../../shared/identifiers';
import { refuse, respond, type AuditDetail, type ReadOperation, type ReadOutcome, type WriteContext, type WriteOperation, type WriteOutcome } from '../../../shared/operation-contract';
import { fail, succeed, type Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import type { ApprovalDesk, ApprovalReads, ApprovalRefusal, ApprovalRequest, ApprovalState, RequestedChange } from './index';
import { SAMPLE_APPROVAL_REQUEST, SAMPLE_SITE } from './sample-rows';

export const FILE_APPROVAL_REQUEST_OPERATION = 'approvals.fileRequest';
export const APPROVAL_REQUESTS_OPERATION = 'approvals.requests';
export const APPROVE_REQUEST_OPERATION = 'approvals.approve';
export const REJECT_REQUEST_OPERATION = 'approvals.reject';

/** What the operations need from the module: the desk bound to the write, the reads, and where a change happens. */
export interface ApprovalsModule {
  deskBoundTo(transaction: TableAccess, events: EventPublisher): ApprovalDesk;
  readsOver(tables: TableAccess): ApprovalReads;
  readonly places: Pick<SiteRegistry, 'locateSite'>;
  readonly siteOfLicence: (licenceId: LicenceId) => Promise<SiteId | undefined>;
}

type SampleSeeder = (database: TableAccess) => Promise<void>;

const STATUS_BY_REFUSAL: Readonly<Record<ApprovalRefusal, number>> = {
  'reason required': 400,
  'prices must be whole pounds, zero or more': 400,
  'hours must be a whole number above zero': 400,
  'not allowed here': 403,
  'unknown request': 404,
  'cannot approve own request': 403,
  'only the Chair approves': 403,
  'already decided': 409,
  'could not apply the change': 409,
  'unknown licence': 404,
  'not a permitted licence change': 409,
};

const STATES: readonly ApprovalState[] = ['pending', 'approved', 'rejected'];

/**
 * POST /approval-requests: a member files a price change or a licence move for a place in their district, with a
 * reason. The Chair may file too, and the request is then approved at once, as acting directly. The body names the kind
 * and only the fields that kind needs: `siteId` and the three prices, or `licenceId`.
 */
export function fileRequestOperation(module: ApprovalsModule, seedCommitteeAndSite: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: FILE_APPROVAL_REQUEST_OPERATION,
    method: 'POST',
    path: '/approval-requests',
    allowedRoles: ['member', 'chair'],
    bodySchema: {
      fields: {
        kind: 'string',
        reason: 'string',
        siteId: { optional: 'string' },
        firstHourFee: { optional: 'number' },
        eachLaterHourFee: { optional: 'number' },
        dailyCap: { optional: 'number' },
        licenceId: { optional: 'string' },
        hours: { optional: 'number' },
      },
    },
    examples: {
      valid: { kind: 'price change', reason: 'Fuel costs went up', siteId: SAMPLE_SITE, firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50 },
      invalid: { kind: 'price change' },
    },
    fixture: seedCommitteeAndSite,
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const requested = requestedChangeFrom(body);
      if (!requested.ok) {
        return { response: refuse(400, requested.error) };
      }
      const reason = String(body['reason']);
      const filed = await module.deskBoundTo(transaction, events).fileRequest(requestId, actor.personId, requested.value, reason);
      if (!filed.ok) {
        return { response: refuse(STATUS_BY_REFUSAL[filed.error], filed.error) };
      }
      const approver = filed.value.state === 'approved' ? { approverId: actor.personId } : {};
      return { response: respond(201, { approvalRequest: filed.value }), audit: await inDistrictOf(module, filed.value, { reason: filed.value.reason, ...approver }) };
    },
  };
}

/**
 * GET /approval-requests?state=pending: the Chair sees every request in that state (the inbox); a member sees only
 * the requests they filed. Oldest first.
 */
export function approvalRequestsOperation(module: ApprovalsModule): ReadOperation {
  return {
    kind: 'read',
    name: APPROVAL_REQUESTS_OPERATION,
    method: 'GET',
    path: '/approval-requests',
    allowedRoles: ['member', 'chair'],
    scope: 'own',
    async handle({ actor, query, database }): Promise<ReadOutcome> {
      const state = STATES.find((known) => known === query['state']);
      if (state === undefined) {
        return { response: refuse(400, 'state must be pending, approved or rejected') };
      }
      const requests = await module.readsOver(database).requestsIn(state);
      const visible = actor.role === 'chair' ? requests : requests.filter((request) => request.requesterId === actor.personId);
      return { response: respond(200, { state, approvalRequests: visible }) };
    },
  };
}

/** POST /approval-requests/:approvalRequestId/approval: the Chair approves a pending request someone else filed. */
export function approveRequestOperation(module: ApprovalsModule, seedPendingRequest: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: APPROVE_REQUEST_OPERATION,
    method: 'POST',
    path: '/approval-requests/:approvalRequestId/approval',
    allowedRoles: ['chair'],
    bodySchema: { fields: { approvalRequestId: 'string' } },
    examples: { valid: { approvalRequestId: SAMPLE_APPROVAL_REQUEST }, invalid: {} },
    fixture: seedPendingRequest,
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const approved = await module.deskBoundTo(transaction, events).approve(requestId, String(body['approvalRequestId']), actor.personId);
      if (!approved.ok) {
        return { response: refuse(STATUS_BY_REFUSAL[approved.error], approved.error) };
      }
      const detail: AuditDetail = { reason: approved.value.reason, approverId: actor.personId, subjectPersonIds: [approved.value.requesterId] };
      return { response: respond(200, { approvalRequest: approved.value }), audit: await inDistrictOf(module, approved.value, detail) };
    },
  };
}

/** POST /approval-requests/:approvalRequestId/rejection: the Chair rejects a pending request, with a mandatory reason. */
export function rejectRequestOperation(module: ApprovalsModule, seedPendingRequest: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: REJECT_REQUEST_OPERATION,
    method: 'POST',
    path: '/approval-requests/:approvalRequestId/rejection',
    allowedRoles: ['chair'],
    bodySchema: { fields: { approvalRequestId: 'string', reason: 'string' } },
    examples: { valid: { approvalRequestId: SAMPLE_APPROVAL_REQUEST, reason: 'Too high for this street' }, invalid: { approvalRequestId: SAMPLE_APPROVAL_REQUEST } },
    fixture: seedPendingRequest,
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const reason = String(body['reason']);
      const rejected = await module.deskBoundTo(transaction, events).reject(requestId, String(body['approvalRequestId']), actor.personId, reason);
      if (!rejected.ok) {
        return { response: refuse(STATUS_BY_REFUSAL[rejected.error], rejected.error) };
      }
      const detail: AuditDetail = { reason: reason.trim(), subjectPersonIds: [rejected.value.requesterId] };
      return { response: respond(200, { approvalRequest: rejected.value }), audit: await inDistrictOf(module, rejected.value, detail) };
    },
  };
}

/** The change the body asks for, or what is missing for its kind. */
function requestedChangeFrom(body: Readonly<Record<string, unknown>>): Result<RequestedChange, string> {
  const kind = body['kind'];
  if (kind === 'price change') {
    const { siteId, firstHourFee, eachLaterHourFee, dailyCap } = body;
    if (typeof siteId !== 'string' || typeof firstHourFee !== 'number' || typeof eachLaterHourFee !== 'number' || typeof dailyCap !== 'number') {
      return fail('a price change needs siteId, firstHourFee, eachLaterHourFee and dailyCap');
    }
    return succeed({ kind, change: { siteId, firstHourFee, eachLaterHourFee, dailyCap } });
  }
  if (kind === 'licence suspension' || kind === 'licence revocation' || kind === 'licence reinstatement') {
    const licenceId = body['licenceId'];
    return typeof licenceId === 'string' ? succeed({ kind, change: { licenceId } }) : fail(`a ${kind} needs licenceId`);
  }
  if (kind === 'unpaid block hours') {
    const hours = body['hours'];
    return typeof hours === 'number' ? succeed({ kind, change: { hours } }) : fail('an unpaid block hours request needs hours');
  }
  return fail('kind must be price change, licence suspension, licence revocation, licence reinstatement or unpaid block hours');
}

/** The audit detail with the district the change happens in, when known, so the district's members read the entry. */
async function inDistrictOf(module: ApprovalsModule, request: ApprovalRequest, detail: AuditDetail): Promise<AuditDetail> {
  if (request.kind === 'unpaid block hours') {
    return detail; // system-wide: no district
  }
  const siteId = request.kind === 'price change' ? request.change.siteId : await module.siteOfLicence(request.change.licenceId);
  const districtId: DistrictId | undefined = siteId === undefined ? undefined : (await module.places.locateSite(siteId))?.districtId;
  return districtId === undefined ? detail : { ...detail, districtId };
}
