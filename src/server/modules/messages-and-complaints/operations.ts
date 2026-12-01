import type { Clock } from '../../shared/clock';
import type { DistrictId, SiteId } from '../../shared/identifiers';
import { refuse, respond, type Operation, type ReadOperation, type WriteOperation } from '../../shared/operation-contract';
import type { TableAccess } from '../../shared/unit-of-work';
import type { Authorization } from '../identity-and-registry/accounts-and-access-control/index';
import type { Attendance } from '../identity-and-registry/licensing-assignment-attendance/index';
import { TableTicketStore, type Ticket } from '../parking-and-prices/ticketing/index';
import type { MessagesAndComplaints } from './index';
import type { MisconductReportRefusal } from './misconduct-reports';
import { messagesTo } from './notifier';
import type { PhotoRefusal } from './photos';
import type { RatingRefusal } from './ratings';
import { staffOperations } from './staff-operations';

export interface MessagesOperationsDependencies {
  readonly messages: MessagesAndComplaints;
  /** Lino's scope ladder and posts, for the reads whose place is a person's post (the rating average). */
  readonly accounts: { readonly authorization: Pick<Authorization, 'may' | 'postOf'> };
  /** Lino's attendance: the shifts the rating average looks over. */
  readonly licensing: { readonly attendance: Pick<Attendance, 'shiftsOf'> };
  readonly clock: Clock;
}

/**
 * The requests of this module. The driver's (ADR-29): attach a photo, report misconduct from the ticket, rate the
 * attendant after paying, read one's own notifications. The staff side (ADR-32, `staff-operations.ts`): complaints and
 * their handling, inspection reports, road blocks, mismatch reports and the rating average per attendant.
 */
export function messagesOperations(dependencies: MessagesOperationsDependencies): readonly Operation[] {
  const { messages } = dependencies;
  return [attachPhoto(messages), reportMisconduct(messages), rateTicket(messages), readOwnMessages(messages), ...staffOperations(dependencies)];
}

const PHOTO_REFUSAL_STATUS: Readonly<Record<PhotoRefusal, number>> = { 'unsupported type': 415, 'not an image': 400, 'photo too large': 413 };
const REPORT_REFUSAL_STATUS: Readonly<Record<MisconductReportRefusal, number>> = { 'unknown ticket': 404, 'text required': 400, 'unknown photo': 404 };
const RATING_REFUSAL_STATUS: Readonly<Record<RatingRefusal, number>> = { 'unknown ticket': 404, 'ticket not paid': 409, 'already rated': 409, 'stars out of range': 400 };

/** The smallest valid PNG, for the sample request of the audit-coverage harness (F5). */
const SAMPLE_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const SAMPLE_TICKET = 'ticket-sample-1';
const SAMPLE_SITE: SiteId = 'site-1';
const SAMPLE_DRIVER = 'driver-1';

/** POST /photos: the picture as base64 text; the audit entry keeps the photo id, never the picture (P2). */
function attachPhoto(messages: MessagesAndComplaints): WriteOperation {
  return {
    kind: 'write',
    name: 'evidence.attachPhoto',
    method: 'POST',
    path: '/photos',
    allowedRoles: ['driver', 'attendant', 'inspector'],
    bodySchema: { fields: { content: 'string', contentType: 'string' } },
    audit: { omit: ['content'] },
    examples: { valid: { content: SAMPLE_PNG, contentType: 'image/png' }, invalid: { content: 'x' } },
    async handle({ body, transaction }) {
      const attached = await messages.photos.attach(transaction, { content: String(body['content']), contentType: String(body['contentType']) });
      if (!attached.ok) {
        return { response: refuse(PHOTO_REFUSAL_STATUS[attached.error], attached.error) };
      }
      return { response: respond(201, { photoId: attached.value }), audit: { references: { photoId: attached.value } } };
    },
  };
}

/** POST /misconduct-reports: one action from the ticket screen (SR21); the text stays out of the audit entry. */
function reportMisconduct(messages: MessagesAndComplaints): WriteOperation {
  return {
    kind: 'write',
    name: 'complaints.reportMisconduct',
    method: 'POST',
    path: '/misconduct-reports',
    allowedRoles: ['driver'],
    bodySchema: { fields: { ticketId: 'string', text: 'string', photoId: { optional: 'string' } } },
    audit: { omit: ['text'] },
    examples: { valid: { ticketId: SAMPLE_TICKET, text: 'The attendant asked for more than the posted price.' }, invalid: { ticketId: SAMPLE_TICKET } },
    fixture: seedSamplePaidTicket,
    async handle({ actor, body, transaction }) {
      const photoId = body['photoId'];
      const filed = await messages.misconductReports.file(transaction, {
        driverRef: actor.personId,
        ticketId: String(body['ticketId']),
        text: String(body['text']),
        ...(typeof photoId === 'string' ? { photoId } : {}),
      });
      if (!filed.ok) {
        return { response: refuse(REPORT_REFUSAL_STATUS[filed.error], filed.error) };
      }
      const { reportId, districtId } = filed.value;
      return {
        response: respond(201, { reportId, state: filed.value.state }),
        audit: { references: { reportId, ticketId: filed.value.ticketId }, ...districtField(districtId) },
      };
    },
  };
}

/** PUT /tickets/:ticketId/rating: one rating per paid ticket (FR2.16). */
function rateTicket(messages: MessagesAndComplaints): WriteOperation {
  return {
    kind: 'write',
    name: 'scores.rateTicket',
    method: 'PUT',
    path: '/tickets/:ticketId/rating',
    allowedRoles: ['driver'],
    bodySchema: { fields: { ticketId: 'string', stars: 'number' } },
    examples: { valid: { ticketId: SAMPLE_TICKET, stars: 5 }, invalid: { ticketId: SAMPLE_TICKET, stars: 'five' } },
    fixture: seedSamplePaidTicket,
    async handle({ actor, body, transaction }) {
      const rated = await messages.ratings.rate(transaction, { driverRef: actor.personId, ticketId: String(body['ticketId']), stars: Number(body['stars']) });
      if (!rated.ok) {
        return { response: refuse(RATING_REFUSAL_STATUS[rated.error], rated.error) };
      }
      return { response: respond(201, { ticketId: rated.value.ticketId, stars: rated.value.stars }), audit: { references: { ticketId: rated.value.ticketId } } };
    },
  };
}

/** GET /notifications: one's own messages, newest first; one's own data, so nothing for accountability to gain (P9). */
function readOwnMessages(messages: MessagesAndComplaints): ReadOperation {
  return {
    kind: 'read',
    name: 'notifications.mine',
    method: 'GET',
    path: '/notifications',
    allowedRoles: ['driver', 'attendant', 'inspector', 'member', 'chair'],
    scope: 'own',
    logged: false,
    async handle({ actor, database }) {
      const own = await messagesTo(database, actor.personId);
      return { response: respond(200, { messages: own.map(({ messageId, text, createdAt }) => ({ messageId, text, createdAt })) }) };
    },
  };
}

/** The sample request's closed, paid ticket of the sample driver, seeded by the F5 harness before the request. */
async function seedSamplePaidTicket(database: TableAccess): Promise<void> {
  const ticket: Ticket = {
    ticketId: SAMPLE_TICKET,
    siteId: SAMPLE_SITE,
    driverRef: SAMPLE_DRIVER,
    carRef: 'car-sample-1',
    state: 'closed',
    paymentStatus: 'paid',
    openedAt: '2026-11-06T08:00:00.000Z',
    closedAt: '2026-11-06T10:00:00.000Z',
    fee: 10,
    assisted: false,
  };
  const opened = await new TableTicketStore().openIfPossible(database, { requestKey: `seed-${SAMPLE_TICKET}`, ticket, capacity: 1_000 });
  if (!opened.ok) {
    throw new Error(`could not seed ${SAMPLE_TICKET}: ${opened.error}`);
  }
}

function districtField(districtId: DistrictId | undefined): { readonly districtId?: DistrictId } {
  return districtId === undefined ? {} : { districtId };
}
