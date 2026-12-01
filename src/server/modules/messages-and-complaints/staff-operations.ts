import type { DistrictId, PersonId } from '../../shared/identifiers';
import { refuse, respond, type AuditDetail, type Operation, type ReadOperation, type WriteOperation, type WriteOutcome } from '../../shared/operation-contract';
import type { Result } from '../../shared/result';
import {
  ASSIGN_COMPLAINT_OPERATION,
  COMPLAINTS_INBOX_OPERATION,
  DECIDE_COMPLAINT_OPERATION,
  ESCALATE_COMPLAINT_OPERATION,
  FILE_COMPLAINT_OPERATION,
  type ComplaintCase,
  type FileComplaintRefusal,
  type HandleComplaintRefusal,
  type InboxView,
} from './complaints';
import {
  CLEAR_ROAD_BLOCK_OPERATION,
  CONFIRM_ROAD_BLOCK_OPERATION,
  FILE_INSPECTION_REPORT_OPERATION,
  INSPECTION_REPORTS_OPERATION,
  REJECT_ROAD_BLOCK_OPERATION,
  REPORT_ROAD_BLOCK_OPERATION,
  ROAD_BLOCK_REPORTS_OPERATION,
  type InspectionRefusal,
  type RoadBlockRefusal,
  type RoadBlockReport,
  type RoadBlockState,
} from './inspections';
import { MISMATCH_REPORTS_OPERATION, REPORT_MISMATCH_OPERATION, type MismatchRefusal } from './mismatch-reports';
import type { MessagesOperationsDependencies } from './operations';
import { placeAsked, type Place } from './places';
import {
  SAMPLE_COMPLAINT,
  SAMPLE_CONFIRMED_ROAD_BLOCK,
  SAMPLE_ROAD_BLOCK_REPORT,
  SAMPLE_SITE,
  seedSampleComplaint,
  seedSampleRoadBlock,
  seedSampleRoadBlockReports,
  seedStaffAtSite,
} from './sample-rows';

export const ATTENDANT_RATING_OPERATION = 'scores.attendantRating';

const FILE_COMPLAINT_STATUS: Readonly<Record<FileComplaintRefusal, number>> = {
  'text required': 400,
  'unknown person': 404,
  'only about staff': 400,
  'cannot complain upward': 403,
  'not allowed here': 403,
  'unknown photo': 404,
};
const HANDLE_COMPLAINT_STATUS: Readonly<Record<HandleComplaintRefusal, number>> = {
  'unknown complaint': 404,
  'not allowed here': 403,
  'already decided': 409,
  'reason required': 400,
  'cannot assign this person': 409,
  'decision must be upheld or dismissed': 400,
};
const INSPECTION_STATUS: Readonly<Record<InspectionRefusal, number>> = { 'text required': 400, 'not allowed here': 403, 'unknown photo': 404 };
const ROAD_BLOCK_STATUS: Readonly<Record<RoadBlockRefusal, number>> = {
  'text required': 400,
  'reason required': 400,
  'not allowed here': 403,
  'unknown photo': 404,
  'unknown report': 404,
  'site already blocked': 409,
  'already decided': 409,
  'not a confirmed block': 409,
  'cannot decide your own report': 409,
};
const MISMATCH_STATUS: Readonly<Record<MismatchRefusal, number>> = {
  'kind must be car without ticket or ticket without car': 400,
  'plate required': 400,
  'ticket required': 400,
  'text too long': 400,
  'not allowed here': 403,
  'unknown photo': 404,
  'invalid plate': 400,
  'the car has an open ticket here': 409,
  'not an open ticket at this site': 409,
};
const INBOX_VIEWS: readonly InboxView[] = ['open', 'decided'];
const ROAD_BLOCK_STATES: readonly RoadBlockState[] = ['reported', 'confirmed', 'rejected', 'cleared'];
const NAME_THE_PLACE = 'name the siteId, zoneId or districtId to list';

/**
 * The staff side of Messages & Complaints (tasks D13 to D15, ADR-32). Free text (a complaint, a report, findings) stays
 * out of the audit entry, as the driver's report's does; reasons are the audit entry's reason. A plate an inspector
 * names is replaced by its car reference (ADR-14, F12).
 */
export function staffOperations(dependencies: MessagesOperationsDependencies): readonly Operation[] {
  return [
    fileComplaint(dependencies),
    complaintsInbox(dependencies),
    assignComplaint(dependencies),
    escalateComplaint(dependencies),
    decideComplaint(dependencies),
    fileInspectionReport(dependencies),
    inspectionReports(dependencies),
    reportRoadBlock(dependencies),
    roadBlockReports(dependencies),
    confirmRoadBlock(dependencies),
    rejectRoadBlock(dependencies),
    clearRoadBlock(dependencies),
    reportMismatch(dependencies),
    mismatchReports(dependencies),
    attendantRating(dependencies),
  ];
}

/** POST /complaints: about someone below the filer, inside the filer's scope; it goes to the level directly above the filer. */
function fileComplaint({ messages }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: FILE_COMPLAINT_OPERATION,
    method: 'POST',
    path: '/complaints',
    allowedRoles: ['inspector', 'member', 'chair', 'attendant'],
    bodySchema: { fields: { aboutPersonId: 'string', text: 'string', photoId: { optional: 'string' } } },
    audit: { omit: ['text'] },
    examples: { valid: { aboutPersonId: 'attendant-1', text: 'Asked drivers for double the posted price' }, invalid: { aboutPersonId: 'attendant-1' } },
    fixture: seedStaffAtSite,
    async handle({ actor, body, transaction }) {
      const photoId = optionalText(body['photoId']);
      const filed = await messages.complaints.file(transaction, {
        filerRef: actor.personId,
        aboutPersonId: String(body['aboutPersonId']),
        text: String(body['text']),
        ...(photoId === undefined ? {} : { photoId }),
      });
      if (!filed.ok) {
        return { response: refuse(FILE_COMPLAINT_STATUS[filed.error], filed.error) };
      }
      const { complaintId, state, handledBy, districtId } = filed.value;
      return { response: respond(201, { complaintId, state, handledBy }), audit: { references: { complaintId }, ...districtField(districtId) } };
    },
  };
}

/** GET /complaints?view=open|decided: the reader's cases, oldest first (open by default). */
function complaintsInbox({ messages }: MessagesOperationsDependencies): ReadOperation {
  return {
    kind: 'read',
    name: COMPLAINTS_INBOX_OPERATION,
    method: 'GET',
    path: '/complaints',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'own',
    async handle({ actor, query, database }) {
      const view = INBOX_VIEWS.find((known) => known === (query['view'] ?? 'open'));
      if (view === undefined) {
        return { response: refuse(400, 'view must be open or decided') };
      }
      return { response: respond(200, { view, complaints: await messages.complaints.inbox(database, actor.personId, view) }) };
    },
  };
}

/** POST /complaints/:complaintId/assignment: the handler gives the case to an inspector or a member of its place to look into. */
function assignComplaint({ messages, clock }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: ASSIGN_COMPLAINT_OPERATION,
    method: 'POST',
    path: '/complaints/:complaintId/assignment',
    allowedRoles: ['member', 'chair'],
    bodySchema: { fields: { complaintId: 'string', assigneeId: 'string' } },
    examples: { valid: { complaintId: SAMPLE_COMPLAINT, assigneeId: 'inspector-2' }, invalid: { complaintId: SAMPLE_COMPLAINT } },
    fixture: seedSampleComplaint(clock),
    async handle({ actor, body, transaction }) {
      const assigneeId = String(body['assigneeId']);
      const assigned = await messages.complaints.assign(transaction, actor.personId, String(body['complaintId']), assigneeId);
      if (!assigned.ok) {
        return { response: refuse(HANDLE_COMPLAINT_STATUS[assigned.error], assigned.error) };
      }
      return { response: respond(200, { complaint: assigned.value }), audit: caseAudit(assigned.value, { subjectPersonIds: [assigneeId] }) };
    },
  };
}

/** POST /complaints/:complaintId/escalation: a member passes a case of their district to the Chair, with a reason. */
function escalateComplaint({ messages, clock }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: ESCALATE_COMPLAINT_OPERATION,
    method: 'POST',
    path: '/complaints/:complaintId/escalation',
    allowedRoles: ['member'],
    bodySchema: { fields: { complaintId: 'string', reason: 'string' } },
    examples: { valid: { complaintId: SAMPLE_COMPLAINT, reason: 'The attendant is a relative of mine' }, invalid: { complaintId: SAMPLE_COMPLAINT } },
    fixture: seedSampleComplaint(clock),
    async handle({ actor, body, transaction }) {
      const reason = String(body['reason']);
      const escalated = await messages.complaints.escalate(transaction, actor.personId, String(body['complaintId']), reason);
      if (!escalated.ok) {
        return { response: refuse(HANDLE_COMPLAINT_STATUS[escalated.error], escalated.error) };
      }
      return { response: respond(200, { complaint: escalated.value }), audit: caseAudit(escalated.value, { reason: reason.trim() }) };
    },
  };
}

/** POST /complaints/:complaintId/decision: upheld or dismissed, once, with a reason; the subject reads the entry naming them. */
function decideComplaint({ messages, clock }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: DECIDE_COMPLAINT_OPERATION,
    method: 'POST',
    path: '/complaints/:complaintId/decision',
    allowedRoles: ['member', 'chair'],
    bodySchema: { fields: { complaintId: 'string', decision: 'string', reason: 'string' } },
    examples: {
      valid: { complaintId: SAMPLE_COMPLAINT, decision: 'upheld', reason: 'Three drivers confirmed the price asked' },
      invalid: { complaintId: SAMPLE_COMPLAINT, decision: 'upheld' },
    },
    fixture: seedSampleComplaint(clock),
    async handle({ actor, body, transaction }) {
      const reason = String(body['reason']);
      const decided = await messages.complaints.decide(transaction, actor.personId, String(body['complaintId']), String(body['decision']), reason);
      if (!decided.ok) {
        return { response: refuse(HANDLE_COMPLAINT_STATUS[decided.error], decided.error) };
      }
      const subject = decided.value.aboutPersonId === undefined ? {} : { subjectPersonIds: [decided.value.aboutPersonId] };
      return { response: respond(200, { complaint: decided.value }), audit: caseAudit(decided.value, { reason: reason.trim(), ...subject }) };
    },
  };
}

/** POST /inspection-reports: an inspector's findings at a site of their zone, with a photo. */
function fileInspectionReport({ messages }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: FILE_INSPECTION_REPORT_OPERATION,
    method: 'POST',
    path: '/inspection-reports',
    allowedRoles: ['inspector', 'member', 'chair'],
    bodySchema: { fields: { siteId: 'string', text: 'string', photoId: { optional: 'string' } } },
    audit: { omit: ['text'] },
    examples: { valid: { siteId: SAMPLE_SITE, text: 'Signs readable; attendant wearing the badge' }, invalid: { siteId: SAMPLE_SITE } },
    fixture: seedStaffAtSite,
    async handle({ actor, body, transaction }) {
      const photoId = optionalText(body['photoId']);
      const filed = await messages.inspections.fileReport(transaction, {
        actor: actor.personId,
        siteId: String(body['siteId']),
        text: String(body['text']),
        ...(photoId === undefined ? {} : { photoId }),
      });
      if (!filed.ok) {
        return { response: refuse(INSPECTION_STATUS[filed.error], filed.error) };
      }
      const { reportId, districtId } = filed.value;
      return { response: respond(201, { reportId }), audit: { references: { reportId }, ...districtField(districtId) } };
    },
  };
}

/** GET /inspection-reports?siteId|zoneId|districtId: the reports inside a place the reader has scope over, newest first. */
function inspectionReports({ messages }: MessagesOperationsDependencies): ReadOperation {
  return placeListRead(INSPECTION_REPORTS_OPERATION, '/inspection-reports', ['inspector', 'member', 'chair'], async (database, place) => ({
    reports: await messages.inspections.inspectionReportsIn(database, place),
  }));
}

/** POST /road-block-reports: an attendant at their own site, or an inspector of the zone, reports the road blocked. */
function reportRoadBlock({ messages }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: REPORT_ROAD_BLOCK_OPERATION,
    method: 'POST',
    path: '/road-block-reports',
    allowedRoles: ['attendant', 'inspector'],
    bodySchema: { fields: { siteId: 'string', text: 'string', photoId: { optional: 'string' } } },
    audit: { omit: ['text'] },
    examples: { valid: { siteId: SAMPLE_SITE, text: 'A truck is parked across the entrance' }, invalid: { siteId: SAMPLE_SITE } },
    fixture: seedStaffAtSite,
    async handle({ actor, body, transaction }) {
      const photoId = optionalText(body['photoId']);
      const reported = await messages.inspections.reportRoadBlock(transaction, {
        actor: actor.personId,
        siteId: String(body['siteId']),
        text: String(body['text']),
        ...(photoId === undefined ? {} : { photoId }),
      });
      if (!reported.ok) {
        return { response: refuse(ROAD_BLOCK_STATUS[reported.error], reported.error) };
      }
      const { reportId, state, districtId } = reported.value;
      return { response: respond(201, { reportId, state }), audit: { references: { reportId }, ...districtField(districtId) } };
    },
  };
}

/** GET /road-block-reports?siteId|zoneId|districtId&state: the reports inside a place, newest first. */
function roadBlockReports({ messages }: MessagesOperationsDependencies): ReadOperation {
  return placeListRead(ROAD_BLOCK_REPORTS_OPERATION, '/road-block-reports', ['inspector', 'member', 'chair', 'attendant'], async (database, place, query) => {
    const state = query['state'];
    const known = ROAD_BLOCK_STATES.find((candidate) => candidate === state);
    if (state !== undefined && known === undefined) {
      return undefined;
    }
    return { reports: await messages.inspections.roadBlockReportsIn(database, place, known) };
  }, 'state must be reported, confirmed, rejected or cleared');
}

/** POST /road-block-reports/:reportId/confirmation: the site takes no new ticket until the block is cleared. */
function confirmRoadBlock({ messages, clock }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: CONFIRM_ROAD_BLOCK_OPERATION,
    method: 'POST',
    path: '/road-block-reports/:reportId/confirmation',
    allowedRoles: ['inspector', 'member', 'chair'],
    bodySchema: { fields: { reportId: 'string' } },
    examples: { valid: { reportId: SAMPLE_ROAD_BLOCK_REPORT }, invalid: { reportId: 7 } },
    fixture: seedSampleRoadBlockReports(clock),
    async handle({ actor, body, transaction }) {
      const confirmed = await messages.inspections.confirmRoadBlock(transaction, actor.personId, String(body['reportId']));
      return roadBlockAnswer(confirmed);
    },
  };
}

/** POST /road-block-reports/:reportId/rejection: with a reason; the site stays as it was. */
function rejectRoadBlock({ messages, clock }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: REJECT_ROAD_BLOCK_OPERATION,
    method: 'POST',
    path: '/road-block-reports/:reportId/rejection',
    allowedRoles: ['inspector', 'member', 'chair'],
    bodySchema: { fields: { reportId: 'string', reason: 'string' } },
    examples: { valid: { reportId: SAMPLE_ROAD_BLOCK_REPORT, reason: 'The road was clear when I arrived' }, invalid: { reportId: SAMPLE_ROAD_BLOCK_REPORT } },
    fixture: seedSampleRoadBlockReports(clock),
    async handle({ actor, body, transaction }) {
      const reason = String(body['reason']);
      const rejected = await messages.inspections.rejectRoadBlock(transaction, actor.personId, String(body['reportId']), reason);
      return roadBlockAnswer(rejected, reason.trim());
    },
  };
}

/** POST /road-block-reports/:reportId/clearance: the road is open again, with a reason; the site takes tickets again. */
function clearRoadBlock({ messages, clock }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: CLEAR_ROAD_BLOCK_OPERATION,
    method: 'POST',
    path: '/road-block-reports/:reportId/clearance',
    allowedRoles: ['inspector', 'member', 'chair'],
    bodySchema: { fields: { reportId: 'string', reason: 'string' } },
    examples: { valid: { reportId: SAMPLE_CONFIRMED_ROAD_BLOCK, reason: 'The truck was towed' }, invalid: { reportId: SAMPLE_CONFIRMED_ROAD_BLOCK } },
    fixture: seedSampleRoadBlock(clock),
    async handle({ actor, body, transaction }) {
      const reason = String(body['reason']);
      const cleared = await messages.inspections.clearRoadBlock(transaction, actor.personId, String(body['reportId']), reason);
      return roadBlockAnswer(cleared, reason.trim());
    },
  };
}

/** POST /mismatch-reports: a car with no open ticket (by plate), or an open ticket with no car, at a site of the inspector's zone. */
function reportMismatch({ messages }: MessagesOperationsDependencies): WriteOperation {
  return {
    kind: 'write',
    name: REPORT_MISMATCH_OPERATION,
    method: 'POST',
    path: '/mismatch-reports',
    allowedRoles: ['inspector', 'member', 'chair'],
    bodySchema: {
      fields: {
        siteId: 'string',
        kind: 'string',
        plate: { optional: 'string' },
        ticketId: { optional: 'string' },
        text: { optional: 'string' },
        photoId: { optional: 'string' },
      },
    },
    audit: { omit: ['text'], replace: { plate: 'carRef' } },
    examples: { valid: { siteId: SAMPLE_SITE, kind: 'car without ticket', plate: 'ABC123' }, invalid: { siteId: SAMPLE_SITE } },
    fixture: seedStaffAtSite,
    async handle({ actor, body, transaction }) {
      const optional = (field: string) => optionalText(body[field]);
      const [plate, ticketId, text, photoId] = [optional('plate'), optional('ticketId'), optional('text'), optional('photoId')];
      const reported = await messages.mismatches.report(transaction, {
        inspectorRef: actor.personId,
        siteId: String(body['siteId']),
        kind: String(body['kind']),
        ...(plate === undefined ? {} : { plate }),
        ...(ticketId === undefined ? {} : { ticketId }),
        ...(text === undefined ? {} : { text }),
        ...(photoId === undefined ? {} : { photoId }),
      });
      if (!reported.ok) {
        return { response: refuse(MISMATCH_STATUS[reported.error], reported.error) };
      }
      const { reportId, kind, carRef, districtId } = reported.value;
      return { response: respond(201, { reportId, kind, carRef }), audit: { references: { reportId, carRef }, ...districtField(districtId) } };
    },
  };
}

/** GET /mismatch-reports?siteId|zoneId|districtId: what the district's member works through, newest first. */
function mismatchReports({ messages }: MessagesOperationsDependencies): ReadOperation {
  return placeListRead(MISMATCH_REPORTS_OPERATION, '/mismatch-reports', ['inspector', 'member', 'chair'], async (database, place) => ({
    reports: await messages.mismatches.reportsIn(database, place),
  }));
}

/**
 * GET /attendants/:attendantId/rating: the mean of the drivers' stars over the attendant's shifts (task D15), for the
 * attendant themself and for staff with scope over the attendant's site.
 */
function attendantRating({ messages, accounts, licensing }: MessagesOperationsDependencies): ReadOperation {
  return {
    kind: 'read',
    name: ATTENDANT_RATING_OPERATION,
    method: 'GET',
    path: '/attendants/:attendantId/rating',
    allowedRoles: ['attendant', 'inspector', 'member', 'chair'],
    scope: 'own',
    async handle({ actor, query, database }) {
      const attendantId = query['attendantId'] ?? '';
      const post = await accounts.authorization.postOf(attendantId);
      if (post?.role !== 'attendant') {
        return { response: refuse(404, 'unknown attendant') };
      }
      const mayRead = actor.role === 'attendant' ? actor.personId === attendantId : await accounts.authorization.may(actor.personId, ATTENDANT_RATING_OPERATION, post.place);
      if (!mayRead) {
        return { response: refuse(403, 'not allowed here') };
      }
      const { average, ratings } = await messages.ratings.averageOverShifts(database, await licensing.attendance.shiftsOf(attendantId));
      return { response: respond(200, { attendantId, average: average ?? null, ratings }) };
    },
  };
}

/** A staff-scoped list read over the place its query names: the pipeline has checked the reader's scope over that place. */
function placeListRead(
  name: string,
  path: string,
  allowedRoles: ReadOperation['allowedRoles'],
  list: (database: Parameters<ReadOperation['handle']>[0]['database'], place: Place, query: Readonly<Record<string, string>>) => Promise<object | undefined>,
  badQuery = 'the query is not understood',
): ReadOperation {
  return {
    kind: 'read',
    name,
    method: 'GET',
    path,
    allowedRoles,
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const place = placeAsked(query);
      if (place === undefined) {
        return { response: refuse(400, NAME_THE_PLACE) };
      }
      const answer = await list(database, place, query);
      return { response: answer === undefined ? refuse(400, badQuery) : respond(200, answer) };
    },
  };
}

function roadBlockAnswer(result: Result<RoadBlockReport, RoadBlockRefusal>, reason?: string): WriteOutcome {
  if (!result.ok) {
    return { response: refuse(ROAD_BLOCK_STATUS[result.error], result.error) };
  }
  const audit: AuditDetail = { references: { reportId: result.value.reportId }, ...districtField(result.value.districtId), ...(reason === undefined ? {} : { reason }) };
  return { response: respond(200, { report: result.value }), audit };
}

function caseAudit(handled: ComplaintCase, detail: { readonly reason?: string; readonly subjectPersonIds?: readonly PersonId[] }): AuditDetail {
  return { references: { complaintId: handled.caseId }, ...districtField(handled.districtId), ...detail };
}

function districtField(districtId: DistrictId | undefined): { readonly districtId?: DistrictId } {
  return districtId === undefined ? {} : { districtId };
}

function optionalText(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
