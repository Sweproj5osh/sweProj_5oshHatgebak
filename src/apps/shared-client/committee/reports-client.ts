/**
 * The committee's complaints and reports screen data layer (Marcelino's slice of the team work plan, ADR-32): the
 * complaints inbox with assignment, escalation and decision; inspection reports; road blocks and their clearance;
 * mismatch reports; the refused-scan counter (SR9); the chosen-site rank (SR11); and an attendant's rating average.
 * Every rule is the server's (Rule A): the client sends what the screen collected and reads what the server answered.
 */
import type { RequestId } from '../../../server/shared/request-id';
import { randomRequestId } from '../request-id';
import {
  asRecord,
  nullableNumber,
  optionalString,
  requiredList,
  requiredNumber,
  requiredRecord,
  requiredString,
  requiredWord,
  type ServerAnswer,
} from '../server-answer';
import { ServerCall, type EntryPointHandle } from '../server-call';
import {
  COMMITTEE_ATTENDANT_RATING_PATH,
  COMMITTEE_COMPLAINT_ASSIGNMENT_PATH,
  COMMITTEE_COMPLAINT_DECISION_PATH,
  COMMITTEE_COMPLAINT_ESCALATION_PATH,
  COMMITTEE_COMPLAINTS_PATH,
  COMMITTEE_INSPECTION_REPORTS_PATH,
  COMMITTEE_MISMATCH_REPORTS_PATH,
  COMMITTEE_REFUSED_SCANS_PATH,
  COMMITTEE_ROAD_BLOCK_CLEARANCE_PATH,
  COMMITTEE_ROAD_BLOCK_REPORTS_PATH,
  COMMITTEE_SITE_RANKING_PATH,
} from './committee-routes';
import { KeptWrites } from './kept-writes';

export const COMPLAINT_STATES = ['filed', 'assigned', 'upheld', 'dismissed'] as const;
export const ROAD_BLOCK_STATES = ['reported', 'confirmed', 'rejected', 'cleared'] as const;
export type ComplaintView = 'open' | 'decided';
export type ComplaintDecision = 'upheld' | 'dismissed';
export type RoadBlockState = (typeof ROAD_BLOCK_STATES)[number];

/** A place a list is asked for: one of a site, a zone or a district. */
export type PlaceQuery = { readonly siteId: string } | { readonly zoneId: string } | { readonly districtId: string };

export interface ComplaintLine {
  readonly caseId: string;
  readonly kind: 'staff complaint' | 'driver report';
  readonly filerRef: string;
  readonly aboutPersonId?: string;
  readonly ticketId?: string;
  readonly siteId?: string;
  readonly districtId?: string;
  readonly text: string;
  readonly filedAt: string;
  readonly state: (typeof COMPLAINT_STATES)[number];
  readonly handledBy: 'member' | 'chair';
  readonly assignedTo?: string;
  readonly decisionReason?: string;
}

export interface SiteNoteLine {
  readonly reportId: string;
  readonly siteId: string;
  readonly by: string;
  readonly text: string;
  readonly at: string;
}

export interface RoadBlockLine extends SiteNoteLine {
  readonly state: RoadBlockState;
}

export interface MismatchLine {
  readonly reportId: string;
  readonly siteId: string;
  readonly kind: 'car without ticket' | 'ticket without car';
  readonly carRef: string;
  readonly ticketId?: string;
  readonly inspectorRef: string;
  readonly text?: string;
  readonly reportedAt: string;
}

export interface RefusedScansAtSite {
  readonly siteId: string;
  readonly entry: number;
  readonly exit: number;
  readonly total: number;
  readonly byRefusal: Readonly<Record<string, number>>;
}

export interface RankedSiteLine {
  readonly rank: number;
  readonly siteId: string;
  readonly label: string;
  readonly visits: number;
  readonly visitsPerSpace: number | null;
}

export interface AttendantRating {
  readonly attendantId: string;
  readonly average: number | null;
  readonly ratings: number;
}

export function createReportsClient(handle: EntryPointHandle, token: string, createRequestId: () => RequestId = randomRequestId) {
  const server = new ServerCall({ handle, token: () => token });
  const writes = new KeptWrites(server, createRequestId);
  const caseAnswer = async (path: string, body: Record<string, unknown>) => readCase(requiredRecord(await writes.send(path, body), 'complaint'));

  return {
    /** Oldest first: what the reader handles, was given to look into, or filed. */
    async complaints(view: ComplaintView): Promise<readonly ComplaintLine[]> {
      return requiredList(await server.read(COMMITTEE_COMPLAINTS_PATH, { view }), 'complaints').map((value) => readCase(asRecord(value)));
    },
    assignComplaint: (complaintId: string, assigneeId: string) => caseAnswer(COMMITTEE_COMPLAINT_ASSIGNMENT_PATH, { complaintId, assigneeId }),
    escalateComplaint: (complaintId: string, reason: string) => caseAnswer(COMMITTEE_COMPLAINT_ESCALATION_PATH, { complaintId, reason }),
    decideComplaint: (complaintId: string, decision: ComplaintDecision, reason: string) => caseAnswer(COMMITTEE_COMPLAINT_DECISION_PATH, { complaintId, decision, reason }),
    async inspectionReports(place: PlaceQuery): Promise<readonly SiteNoteLine[]> {
      return requiredList(await server.read(COMMITTEE_INSPECTION_REPORTS_PATH, { ...place }), 'reports').map((value) => {
        const report = asRecord(value);
        return { reportId: requiredString(report, 'reportId'), siteId: requiredString(report, 'siteId'), by: requiredString(report, 'inspectorRef'), text: requiredString(report, 'text'), at: requiredString(report, 'filedAt') };
      });
    },
    async roadBlocks(place: PlaceQuery, state?: RoadBlockState): Promise<readonly RoadBlockLine[]> {
      const answer = await server.read(COMMITTEE_ROAD_BLOCK_REPORTS_PATH, state === undefined ? { ...place } : { ...place, state });
      return requiredList(answer, 'reports').map((value) => readRoadBlock(asRecord(value)));
    },
    async clearRoadBlock(reportId: string, reason: string): Promise<RoadBlockLine> {
      return readRoadBlock(requiredRecord(await writes.send(COMMITTEE_ROAD_BLOCK_CLEARANCE_PATH, { reportId, reason }), 'report'));
    },
    async mismatchReports(place: PlaceQuery): Promise<readonly MismatchLine[]> {
      return requiredList(await server.read(COMMITTEE_MISMATCH_REPORTS_PATH, { ...place }), 'reports').map((value) => {
        const report = asRecord(value);
        const ticketId = optionalString(report, 'ticketId');
        const text = optionalString(report, 'text');
        return {
          reportId: requiredString(report, 'reportId'),
          siteId: requiredString(report, 'siteId'),
          kind: requiredWord(report, 'kind', ['car without ticket', 'ticket without car'] as const),
          carRef: requiredString(report, 'carRef'),
          inspectorRef: requiredString(report, 'inspectorRef'),
          reportedAt: requiredString(report, 'reportedAt'),
          ...(ticketId === undefined ? {} : { ticketId }),
          ...(text === undefined ? {} : { text }),
        };
      });
    },
    /** One Cairo day (today when none is given), the sites with the most refusals first. */
    async refusedScans(place: PlaceQuery, day?: string): Promise<{ readonly day: string; readonly sites: readonly RefusedScansAtSite[] }> {
      const answer = await server.read(COMMITTEE_REFUSED_SCANS_PATH, day === undefined ? { ...place } : { ...place, day });
      return {
        day: requiredString(answer, 'day'),
        sites: requiredList(answer, 'sites').map((value) => {
          const site = asRecord(value);
          const byRefusal = asRecord(site['byRefusal']);
          return {
            siteId: requiredString(site, 'siteId'),
            entry: requiredNumber(site, 'entry'),
            exit: requiredNumber(site, 'exit'),
            total: requiredNumber(site, 'total'),
            byRefusal: Object.fromEntries(Object.keys(byRefusal).map((refusal) => [refusal, requiredNumber(byRefusal, refusal)])),
          };
        }),
      };
    },
    /** A member names their district; the Chair may name none. The current Cairo month when none is given. */
    async siteRanking(districtId?: string, month?: string): Promise<{ readonly month: string; readonly sites: readonly RankedSiteLine[] }> {
      const query = { ...(districtId === undefined ? {} : { districtId }), ...(month === undefined ? {} : { month }) };
      const answer = await server.read(COMMITTEE_SITE_RANKING_PATH, query);
      return {
        month: requiredString(answer, 'month'),
        sites: requiredList(answer, 'sites').map((value) => {
          const site = asRecord(value);
          return {
            rank: requiredNumber(site, 'rank'),
            siteId: requiredString(site, 'siteId'),
            label: requiredString(site, 'label'),
            visits: requiredNumber(site, 'visits'),
            visitsPerSpace: nullableNumber(site, 'visitsPerSpace'),
          };
        }),
      };
    },
    async attendantRating(attendantId: string): Promise<AttendantRating> {
      const answer = await server.read(COMMITTEE_ATTENDANT_RATING_PATH, { attendantId });
      return { attendantId: requiredString(answer, 'attendantId'), average: nullableNumber(answer, 'average'), ratings: requiredNumber(answer, 'ratings') };
    },
  };
}

export type ReportsClient = ReturnType<typeof createReportsClient>;

function readCase(answer: ServerAnswer): ComplaintLine {
  const optional = (field: string) => {
    const value = optionalString(answer, field);
    return value === undefined ? {} : { [field]: value };
  };
  return {
    caseId: requiredString(answer, 'caseId'),
    kind: requiredWord(answer, 'kind', ['staff complaint', 'driver report'] as const),
    filerRef: requiredString(answer, 'filerRef'),
    text: requiredString(answer, 'text'),
    filedAt: requiredString(answer, 'filedAt'),
    state: requiredWord(answer, 'state', COMPLAINT_STATES),
    handledBy: requiredWord(answer, 'handledBy', ['member', 'chair'] as const),
    ...optional('aboutPersonId'),
    ...optional('ticketId'),
    ...optional('siteId'),
    ...optional('districtId'),
    ...optional('assignedTo'),
    ...optional('decisionReason'),
  };
}

function readRoadBlock(report: ServerAnswer): RoadBlockLine {
  return {
    reportId: requiredString(report, 'reportId'),
    siteId: requiredString(report, 'siteId'),
    by: requiredString(report, 'reporterRef'),
    text: requiredString(report, 'text'),
    at: requiredString(report, 'reportedAt'),
    state: requiredWord(report, 'state', ROAD_BLOCK_STATES),
  };
}
