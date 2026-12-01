/**
 * Approvals — owner: Karim (Teammate B), following the team work plan (ADR-27). May-fail set.
 * A member requests with a reason, the Chair approves or rejects, the change is applied; nobody approves their own
 * request. Needs PriceList, LicenceStatus, Authorization, AuditTrail.
 */
import type { Clock } from '../../../shared/clock';
import type { EventPublisher } from '../../../shared/events/event';
import type { ApprovalRequestId, LicenceId, PersonId, SiteId } from '../../../shared/identifiers';
import type { RequestId } from '../../../shared/request-id';
import type { Operation } from '../../../shared/operation-contract';
import type { Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { Authorization } from '../../identity-and-registry/accounts-and-access-control/index';
import type { ApprovalVerifier, LicenceState, LicenceStatus } from '../../identity-and-registry/licensing-assignment-attendance/index';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import type { Money, PriceVersion } from '../../parking-and-prices/committee-prices/index';
import type { UnpaidBlock } from '../../parking-and-prices/ticketing/index';
import { ApprovalDeskService, ApprovalReadsService } from './approval-desk';
import { approvalRequestsOperation, approveRequestOperation, fileRequestOperation, rejectRequestOperation } from './approvals-controller';
import { seedCommitteeAndSite, seedPendingSampleRequest } from './sample-rows';

/** New prices for one site, in whole Egyptian pounds. They start when the Chair approves, by the server clock (Rule I). */
export interface PriceChange {
  readonly siteId: SiteId;
  readonly firstHourFee: Money;
  readonly eachLaterHourFee: Money;
  readonly dailyCap: Money;
}

/**
 * The licence a suspension, revocation or reinstatement is about; the kind of request says which. A reinstatement names
 * the revoked licence: its attendant gets a new licence and the revoked one stays revoked (task C19).
 */
export interface LicenceChange {
  readonly licenceId: LicenceId;
}

/** What a request asks for: each kind carries its own change, so a price request cannot carry a licence. */
export type RequestedChange =
  | { readonly kind: 'price change'; readonly change: PriceChange }
  | { readonly kind: 'licence suspension'; readonly change: LicenceChange }
  | { readonly kind: 'licence revocation'; readonly change: LicenceChange }
  | { readonly kind: 'licence reinstatement'; readonly change: LicenceChange }
  | { readonly kind: 'unpaid block hours'; readonly change: BlockHoursChange };

/** The hours a ticket may stay unpaid after it closes before it blocks the driver and the car (ADR-30); the Chair's. */
export interface BlockHoursChange {
  readonly hours: number;
}

export type ApprovableKind = RequestedChange['kind'];
export type ApprovalState = 'pending' | 'approved' | 'rejected';

export type ApprovalRequest = RequestedChange & {
  readonly approvalRequestId: ApprovalRequestId;
  /** The client request id of the write that filed it (Rule H). */
  readonly requestId: RequestId;
  readonly requesterId: PersonId;
  readonly reason: string;
  readonly state: ApprovalState;
  /** Server time (Rule I). */
  readonly filedAt: string;
  /** The Chair who approved or rejected, the reason for a rejection, and when; absent while the request is pending. */
  readonly decidedBy?: PersonId;
  readonly decisionReason?: string;
  readonly decidedAt?: string;
};

export type ApprovalRefusal =
  | 'reason required'
  | 'prices must be whole pounds, zero or more'
  | 'hours must be a whole number above zero'
  | 'not allowed here'
  | 'unknown request'
  | 'cannot approve own request'
  | 'only the Chair approves'
  | 'already decided'
  | ApplyRefusal;

/**
 * Why an approved change could not be applied. "Approved" and "applied" happen in one transaction (ARCHITECTURE_RULES
 * §8), so the whole approval is then refused and the entry point rolls it back: the request stays pending.
 */
export type ApplyRefusal = 'could not apply the change' | 'unknown licence' | 'not a permitted licence change';

/** The writes, bound to one unit of work so the request, the applied change and the audit entry commit together (Rule E). */
export interface ApprovalDesk {
  /** A member files a request for a site in their own district. */
  fileRequest(requestId: RequestId, requesterId: PersonId, requested: RequestedChange, reason: string): Promise<Result<ApprovalRequest, ApprovalRefusal>>;
  approve(requestId: RequestId, approvalRequestId: ApprovalRequestId, approverId: PersonId): Promise<Result<ApprovalRequest, ApprovalRefusal>>;
  reject(requestId: RequestId, approvalRequestId: ApprovalRequestId, approverId: PersonId, reason: string): Promise<Result<ApprovalRequest, ApprovalRefusal>>;
  /** The Chair acting directly goes through the same path, so the audit entry has the same shape (C14). */
  actDirectly(requestId: RequestId, chairId: PersonId, requested: RequestedChange, reason: string): Promise<Result<ApprovalRequest, ApprovalRefusal>>;
}

/** The reads. Read through a unit of work, they also see what that unit of work has written but not yet committed. */
export interface ApprovalReads {
  /** Oldest first: the Chair's inbox is `requestsIn('pending')`. */
  requestsIn(state: ApprovalState): Promise<readonly ApprovalRequest[]>;
  requestById(approvalRequestId: ApprovalRequestId): Promise<ApprovalRequest | undefined>;
  /** True only when the request exists, was approved by the Chair, and asks for exactly this change (P24). */
  isApproved(approvalRequestId: ApprovalRequestId, requested: RequestedChange): Promise<boolean>;
}

/** The payload of `RequestAwaitingChair`, published when a member files a request (not when the Chair acts directly). */
export interface RequestAwaitingChairPayload {
  readonly approvalRequestId: ApprovalRequestId;
  readonly kind: ApprovableKind;
}

/** What this module needs from the others; the composition root fills it. */
export interface ApprovalsDependencies {
  /** Lino's role and scope ladder: is this person the Chair, and may this member act on this site (their district)? */
  readonly authorization: Pick<Authorization, 'may' | 'roleOf'>;
  /** The site of the licence's attendant, or undefined when the attendant has no site (then only the Chair may act). */
  readonly siteOfLicence: (licenceId: LicenceId) => Promise<SiteId | undefined>;
  /** The district a site belongs to, for the audit entry the district's members read. */
  readonly places: Pick<SiteRegistry, 'locateSite'>;
  /** Lino's licences: an approved licence change is applied through them, in the approving unit of work. */
  readonly licences: Pick<LicenceStatus, 'applyApprovedStateChange' | 'reinstate'>;
  /** Ticketing's unpaid-ticket block: an approved "unpaid block hours" request sets its hours (ADR-30). */
  readonly unpaidBlock: Pick<UnpaidBlock, 'setHours'>;
  readonly clock: Clock;
}

export interface Approvals {
  deskBoundTo(transaction: TableAccess, events: EventPublisher): ApprovalDesk;
  readsOver(tables: TableAccess): ApprovalReads;
  readonly operations: readonly Operation[];
}

/** The composition root builds this module through this one function; nothing else constructs its internals. */
export function createApprovals(dependencies: ApprovalsDependencies): Approvals {
  const deskBoundTo: Approvals['deskBoundTo'] = (transaction, events) => new ApprovalDeskService(dependencies, transaction, events);
  const readsOver: Approvals['readsOver'] = (tables) => new ApprovalReadsService(tables);
  const module = { deskBoundTo, readsOver, places: dependencies.places, siteOfLicence: dependencies.siteOfLicence };
  const operations: readonly Operation[] = [
    fileRequestOperation(module, seedCommitteeAndSite),
    approvalRequestsOperation(module),
    approveRequestOperation(module, seedPendingSampleRequest(dependencies.clock)),
    rejectRequestOperation(module, seedPendingSampleRequest(dependencies.clock)),
  ];
  return { deskBoundTo, readsOver, operations };
}

/** The operations this module registers with the entry point (P4); the root builds the module once and hands it in. */
export function operations(dependencies: { readonly approvals: Approvals }): readonly Operation[] {
  return dependencies.approvals.operations;
}

/** The price request a price version stands for, so "is this approved?" compares exactly these prices. */
export function priceChangeOf(version: PriceVersion): RequestedChange {
  const { siteId, firstHourFee, eachLaterHourFee, dailyCap } = version;
  return { kind: 'price change', change: { siteId, firstHourFee, eachLaterHourFee, dailyCap } };
}

/** The licence request a licence move stands for: suspended, revoked, or valid again (a reinstatement). */
export function licenceChangeOf(licenceId: LicenceId, to: LicenceState): RequestedChange {
  if (to === 'suspended') {
    return { kind: 'licence suspension', change: { licenceId } };
  }
  if (to === 'revoked') {
    return { kind: 'licence revocation', change: { licenceId } };
  }
  return { kind: 'licence reinstatement', change: { licenceId } };
}

/**
 * Lino's ApprovalVerifier, answered by this module: was the request approved for exactly this licence move? It reads
 * through the tables it is given, so inside the approving unit of work it sees the approval being made.
 */
export const LICENCE_APPROVAL_VERIFIER: ApprovalVerifier = {
  isApproved: (tables, approvalRequestId, { licenceId, to }) => new ApprovalReadsService(tables).isApproved(approvalRequestId, licenceChangeOf(licenceId, to)),
};

export { APPROVAL_REQUESTS_TABLE, REQUEST_AWAITING_CHAIR_TOPIC } from './approval-desk';
/** The committee and `site-1` the sample bodies name (F5); waivers seeds the same people and place. */
export { seedCommitteeAndSite } from './sample-rows';
