/**
 * The committee's prices and approvals screen data layer (Karim's slice of the team work plan, screen 10): a site's
 * price history, a request for a price change or a licence move, the requests in one state (the Chair's inbox, or a
 * member's own requests), and the Chair's approval or rejection. Approved means applied, on the server (§8); the app
 * holds no rule (Rule A) and shows what the server answered.
 */
import type { RequestId } from '../../../server/shared/request-id';
import { asRecord, optionalNumber, optionalString, requiredList, requiredNumber, requiredRecord, requiredString, requiredWord, type ServerAnswer } from '../server-answer';
import { ServerCall, type EntryPointHandle } from '../server-call';
import { COMMITTEE_APPROVAL_REQUESTS_PATH, COMMITTEE_APPROVE_PATH, COMMITTEE_PRICE_HISTORY_PATH, COMMITTEE_REJECT_PATH } from './committee-routes';
import { KeptWrites } from './kept-writes';

export interface PriceVersionLine {
  readonly versionId: string;
  readonly siteId: string;
  readonly firstHourFee: number;
  readonly eachLaterHourFee: number;
  readonly dailyCap: number;
  readonly validFrom: string;
}

export interface PriceHistoryView {
  readonly siteId: string;
  /** Absent when the site has no price in force yet. */
  readonly current?: PriceVersionLine;
  /** Earliest start first. */
  readonly versions: readonly PriceVersionLine[];
}

export interface Prices {
  readonly firstHourFee: number;
  readonly eachLaterHourFee: number;
  readonly dailyCap: number;
}

export const APPROVAL_STATES = ['pending', 'approved', 'rejected'] as const;
export type ApprovalState = (typeof APPROVAL_STATES)[number];

export const LICENCE_REQUEST_KINDS = ['licence suspension', 'licence revocation', 'licence reinstatement'] as const;
export type LicenceRequestKind = (typeof LICENCE_REQUEST_KINDS)[number];

const REQUEST_KINDS = ['price change', ...LICENCE_REQUEST_KINDS, 'unpaid block hours'] as const;

/** One request as the screen lists it: what it asks for (the fields its kind carries), who, why, and where it stands. */
export interface ApprovalLine {
  readonly approvalRequestId: string;
  readonly kind: (typeof REQUEST_KINDS)[number];
  readonly requesterId: string;
  readonly reason: string;
  readonly state: ApprovalState;
  readonly filedAt: string;
  readonly change: {
    readonly siteId?: string;
    readonly firstHourFee?: number;
    readonly eachLaterHourFee?: number;
    readonly dailyCap?: number;
    readonly licenceId?: string;
    /** The block time asked for, in hours (ADR-30). */
    readonly hours?: number;
  };
  readonly decidedBy?: string;
  readonly decisionReason?: string;
}

export function createApprovalsClient(handle: EntryPointHandle, token: string, createRequestId?: () => RequestId) {
  const server = new ServerCall({ handle, token: () => token });
  const writes = new KeptWrites(server, createRequestId);
  const request = async (body: Readonly<Record<string, unknown>>) => readApproval(requiredRecord(await writes.send(COMMITTEE_APPROVAL_REQUESTS_PATH, body), 'approvalRequest'));

  return {
    async priceHistory(siteId: string): Promise<PriceHistoryView> {
      const answer = await server.read(COMMITTEE_PRICE_HISTORY_PATH, { siteId });
      const current = answer['current'];
      return {
        siteId: requiredString(answer, 'siteId'),
        ...(current === undefined || current === null ? {} : { current: readVersion(asRecord(current)) }),
        versions: requiredList(answer, 'versions').map((value) => readVersion(asRecord(value))),
      };
    },
    /** A member's request waits for the Chair; the Chair's own request is approved, and the price applied, at once. */
    requestPriceChange(siteId: string, prices: Prices, reason: string): Promise<ApprovalLine> {
      return request({ kind: 'price change', siteId, ...prices, reason });
    },
    requestLicenceChange(kind: LicenceRequestKind, licenceId: string, reason: string): Promise<ApprovalLine> {
      return request({ kind, licenceId, reason });
    },
    /** The Chair's change to the hours an unpaid ticket waits before it blocks (ADR-30); applied at once. */
    requestBlockHours(hours: number, reason: string): Promise<ApprovalLine> {
      return request({ kind: 'unpaid block hours', hours, reason });
    },
    /** The Chair sees every request in the state; a member sees the requests they filed. Oldest first. */
    async requests(state: ApprovalState): Promise<readonly ApprovalLine[]> {
      return requiredList(await server.read(COMMITTEE_APPROVAL_REQUESTS_PATH, { state }), 'approvalRequests').map((value) => readApproval(asRecord(value)));
    },
    async approve(approvalRequestId: string): Promise<ApprovalLine> {
      return readApproval(requiredRecord(await writes.send(COMMITTEE_APPROVE_PATH, { approvalRequestId }), 'approvalRequest'));
    },
    async reject(approvalRequestId: string, reason: string): Promise<ApprovalLine> {
      return readApproval(requiredRecord(await writes.send(COMMITTEE_REJECT_PATH, { approvalRequestId, reason }), 'approvalRequest'));
    },
  };
}

export type ApprovalsClient = ReturnType<typeof createApprovalsClient>;

function readVersion(version: ServerAnswer): PriceVersionLine {
  return {
    versionId: requiredString(version, 'versionId'),
    siteId: requiredString(version, 'siteId'),
    firstHourFee: requiredNumber(version, 'firstHourFee'),
    eachLaterHourFee: requiredNumber(version, 'eachLaterHourFee'),
    dailyCap: requiredNumber(version, 'dailyCap'),
    validFrom: requiredString(version, 'validFrom'),
  };
}

function readApproval(request: ServerAnswer): ApprovalLine {
  const change = requiredRecord(request, 'change');
  const siteId = optionalString(change, 'siteId');
  const firstHourFee = optionalNumber(change, 'firstHourFee');
  const eachLaterHourFee = optionalNumber(change, 'eachLaterHourFee');
  const dailyCap = optionalNumber(change, 'dailyCap');
  const licenceId = optionalString(change, 'licenceId');
  const hours = optionalNumber(change, 'hours');
  const decidedBy = optionalString(request, 'decidedBy');
  const decisionReason = optionalString(request, 'decisionReason');
  return {
    approvalRequestId: requiredString(request, 'approvalRequestId'),
    kind: requiredWord(request, 'kind', REQUEST_KINDS),
    requesterId: requiredString(request, 'requesterId'),
    reason: requiredString(request, 'reason'),
    state: requiredWord(request, 'state', APPROVAL_STATES),
    filedAt: requiredString(request, 'filedAt'),
    change: {
      ...(siteId === undefined ? {} : { siteId }),
      ...(firstHourFee === undefined ? {} : { firstHourFee }),
      ...(eachLaterHourFee === undefined ? {} : { eachLaterHourFee }),
      ...(dailyCap === undefined ? {} : { dailyCap }),
      ...(licenceId === undefined ? {} : { licenceId }),
      ...(hours === undefined ? {} : { hours }),
    },
    ...(decidedBy === undefined ? {} : { decidedBy }),
    ...(decisionReason === undefined ? {} : { decisionReason }),
  };
}
