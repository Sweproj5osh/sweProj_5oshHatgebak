/**
 * The committee's attendants and tickets screen data layer (Karim's slice of the team work plan, screen 11): the
 * attendants with name, site and licence state (a logged read, Rule F), the licences about to expire in a district,
 * a ticket waiver, the disputes and their decision, and the Chair's monthly waiver review (ADR-30). A licence move is a
 * request through the approvals client. Every rule is the server's (Rule A).
 */
import type { RequestId } from '../../../server/shared/request-id';
import { randomRequestId } from '../request-id';
import { asRecord, optionalString, requiredList, requiredNumber, requiredRecord, requiredString, requiredWord, type ServerAnswer } from '../server-answer';
import { ServerCall, type EntryPointHandle } from '../server-call';
import {
  COMMITTEE_ATTENDANTS_PATH,
  COMMITTEE_DISPUTE_DECISION_PATH,
  COMMITTEE_DISPUTES_PATH,
  COMMITTEE_LICENCE_EXPIRY_PATH,
  COMMITTEE_WAIVER_PATH,
  COMMITTEE_WAIVER_REVIEWS_PATH,
} from './committee-routes';
import { KeptWrites } from './kept-writes';

const LICENCE_STATES = ['valid', 'suspended', 'revoked'] as const;
export const DISPUTE_STATES = ['open', 'waived', 'upheld'] as const;
export type DisputeState = (typeof DISPUTE_STATES)[number];
export type DisputeDecision = 'waive' | 'uphold';

export interface AttendantLine {
  readonly attendantId: string;
  /** Null when the name cannot be shown (the person was erased). */
  readonly name: string | null;
  readonly siteId: string | null;
  readonly licenceId: string;
  readonly licenceState: (typeof LICENCE_STATES)[number];
}

export interface ExpiringLicence {
  readonly licenceId: string;
  readonly attendantId: string;
  readonly expiresAt: string;
  readonly siteId?: string;
}

export interface DisputeLine {
  readonly ticketId: string;
  readonly siteId: string;
  readonly driverRef: string;
  readonly reason: string;
  readonly disputedAt: string;
  readonly state: DisputeState;
  readonly decidedBy?: string;
  readonly decisionReason?: string;
}

export interface ReviewedWaiver {
  readonly ticketId: string;
  readonly siteId: string;
  readonly reason: string;
  readonly waivedAt: string;
  readonly throughDispute: boolean;
}

export interface WaiverReviewView {
  readonly month: string;
  readonly threshold: number;
  readonly reviews: readonly { readonly memberId: string; readonly waiverCount: number; readonly waivers: readonly ReviewedWaiver[] }[];
}

export function createAttendantsClient(handle: EntryPointHandle, token: string, createRequestId: () => RequestId = randomRequestId) {
  const server = new ServerCall({ handle, token: () => token });
  const writes = new KeptWrites(server, createRequestId);

  return {
    /** Showing names is a logged join: the server writes one audit entry naming the attendants listed. */
    async attendants(): Promise<readonly AttendantLine[]> {
      const answer = await server.loggedRead(COMMITTEE_ATTENDANTS_PATH, {}, createRequestId());
      return requiredList(answer, 'attendants').map((value) => {
        const attendant = asRecord(value);
        return {
          attendantId: requiredString(attendant, 'attendantId'),
          name: attendant['name'] === null ? null : requiredString(attendant, 'name'),
          siteId: attendant['siteId'] === null ? null : requiredString(attendant, 'siteId'),
          licenceId: requiredString(attendant, 'licenceId'),
          licenceState: requiredWord(attendant, 'licenceState', LICENCE_STATES),
        };
      });
    },
    /** Soonest expiry first. */
    async expiringLicences(districtId: string): Promise<readonly ExpiringLicence[]> {
      return requiredList(await server.read(COMMITTEE_LICENCE_EXPIRY_PATH, { districtId }), 'flags').map((value) => {
        const flag = asRecord(value);
        const place = flag['place'] === undefined ? undefined : asRecord(flag['place']);
        const siteId = place === undefined ? undefined : optionalString(place, 'siteId');
        return {
          licenceId: requiredString(flag, 'licenceId'),
          attendantId: requiredString(flag, 'attendantId'),
          expiresAt: requiredString(flag, 'expiresAt'),
          ...(siteId === undefined ? {} : { siteId }),
        };
      });
    },
    /** Answers the ticket's payment status after the waiver: waived. */
    async waiveTicket(ticketId: string, reason: string): Promise<string> {
      return requiredString(requiredRecord(await writes.send(COMMITTEE_WAIVER_PATH, { ticketId, reason }), 'ticket'), 'paymentStatus');
    },
    /** Oldest first; a member sees their own district's. */
    async disputes(state: DisputeState): Promise<readonly DisputeLine[]> {
      return requiredList(await server.read(COMMITTEE_DISPUTES_PATH, { state }), 'disputes').map((value) => readDispute(asRecord(value)));
    },
    async decideDispute(ticketId: string, decision: DisputeDecision, reason: string): Promise<DisputeLine> {
      return readDispute(requiredRecord(await writes.send(COMMITTEE_DISPUTE_DECISION_PATH, { ticketId, decision, reason }), 'dispute'));
    },
    /** The Chair's list of members with more waivers in the month than the threshold; the current Cairo month by default. */
    async waiverReviews(month?: string): Promise<WaiverReviewView> {
      const answer = await server.read(COMMITTEE_WAIVER_REVIEWS_PATH, month === undefined ? {} : { month });
      return {
        month: requiredString(answer, 'month'),
        threshold: requiredNumber(answer, 'threshold'),
        reviews: requiredList(answer, 'reviews').map((value) => {
          const review = asRecord(value);
          return {
            memberId: requiredString(review, 'memberId'),
            waiverCount: requiredNumber(review, 'waiverCount'),
            waivers: requiredList(review, 'waivers').map((waiverValue) => {
              const waiver = asRecord(waiverValue);
              return {
                ticketId: requiredString(waiver, 'ticketId'),
                siteId: requiredString(waiver, 'siteId'),
                reason: requiredString(waiver, 'reason'),
                waivedAt: requiredString(waiver, 'waivedAt'),
                throughDispute: waiver['throughDispute'] === true,
              };
            }),
          };
        }),
      };
    },
  };
}

export type AttendantsClient = ReturnType<typeof createAttendantsClient>;

function readDispute(dispute: ServerAnswer): DisputeLine {
  const decidedBy = optionalString(dispute, 'decidedBy');
  const decisionReason = optionalString(dispute, 'decisionReason');
  return {
    ticketId: requiredString(dispute, 'ticketId'),
    siteId: requiredString(dispute, 'siteId'),
    driverRef: requiredString(dispute, 'driverRef'),
    reason: requiredString(dispute, 'reason'),
    disputedAt: requiredString(dispute, 'disputedAt'),
    state: requiredWord(dispute, 'state', DISPUTE_STATES),
    ...(decidedBy === undefined ? {} : { decidedBy }),
    ...(decisionReason === undefined ? {} : { decisionReason }),
  };
}
