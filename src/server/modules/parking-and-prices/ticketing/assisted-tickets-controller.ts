import { refuse, respond, type Operation, type WriteOperation } from '../../../shared/operation-contract';
import type { Actor } from '../../../shared/identifiers';
import type { ClockedInAttendant, TicketClosing, TicketOpening } from './index';
import type { UnpaidBlock } from './unpaid-block';
import { STATUS_FOR_CLOSE_REFUSAL, TICKET_CLOSED_TOPIC, feeAuditDetail, STATUS_FOR_OPEN_REFUSAL } from './tickets-controller';
import { SAMPLE_CAR, SAMPLE_ENTRY_CODE, SAMPLE_EXIT_CODE, SAMPLE_SITE, SAMPLE_TICKET, type SampleSeeder } from './sample-rows';

/**
 * The two requests an attendant uses for a driver without a phone. The attendant is proven by the entry point: the
 * token names them and `actor.boundSiteId` is the site their clock-in bound the session to (P26 Q4); both requests are
 * refused unless that site is the ticket's. The photo reference is recorded in the audit entry through the request
 * body; the body schema has no optional field, so an empty text means no photo. The Staff App is where a photo is made
 * mandatory, because the photo store may fail without stopping parking (ADR-03).
 */
export function createAssistedTicketOperations(opening: TicketOpening, closing: TicketClosing, seedSampleTicket: SampleSeeder, unpaidBlock?: UnpaidBlock): readonly Operation[] {
  return [openAssisted(opening, unpaidBlock), closeAssisted(closing, seedSampleTicket)];
}

/** The answer also says what the car owes on tickets unpaid past the block time (ADR-30), so the attendant collects it. */
function openAssisted(opening: TicketOpening, unpaidBlock?: UnpaidBlock): WriteOperation {
  return {
    kind: 'write',
    name: 'ticketing.openAssistedTicket',
    method: 'POST',
    path: '/assisted-tickets',
    allowedRoles: ['attendant'],
    bodySchema: { fields: { siteId: 'string', carRef: 'string', driverRef: 'string', entryCode: 'string', photoId: 'string' } },
    examples: {
      valid: { siteId: SAMPLE_SITE, carRef: SAMPLE_CAR, driverRef: 'driver-9', entryCode: SAMPLE_ENTRY_CODE, photoId: 'photo-1' },
      invalid: { siteId: 7 },
    },
    async handle({ actor, requestId, body, transaction }) {
      const driverRef = String(body['driverRef']);
      const opened = await opening.openAssistedTicket(
        transaction,
        { requestId, driverRef, carRef: String(body['carRef']), siteId: String(body['siteId']), entryCode: String(body['entryCode']) },
        clockedInAttendant(actor),
      );
      if (!opened.ok) {
        return { response: refuse(STATUS_FOR_OPEN_REFUSAL[opened.error], opened.error) };
      }
      const owedByCar = unpaidBlock === undefined ? 0 : (await unpaidBlock.debtOf(transaction, { carRef: opened.value.carRef })).owed;
      return { response: respond(201, { ticket: opened.value, owedByCar }), audit: { subjectPersonIds: [driverRef] } };
    },
  };
}

function closeAssisted(closing: TicketClosing, seedSampleTicket: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: 'ticketing.closeAssistedTicket',
    method: 'POST',
    path: '/assisted-tickets/:ticketId/closure',
    allowedRoles: ['attendant'],
    bodySchema: { fields: { ticketId: 'string', carRef: 'string', exitCode: 'string', photoId: 'string' } },
    examples: {
      valid: { ticketId: SAMPLE_TICKET, carRef: SAMPLE_CAR, exitCode: SAMPLE_EXIT_CODE, photoId: 'photo-2' },
      invalid: { ticketId: 7 },
    },
    fixture: seedSampleTicket,
    async handle({ actor, requestId, body, events, transaction }) {
      const closed = await closing.closeAssistedTicket(
        transaction,
        requestId,
        String(body['ticketId']),
        String(body['exitCode']),
        clockedInAttendant(actor),
        String(body['carRef']),
      );
      if (!closed.ok) {
        return { response: refuse(STATUS_FOR_CLOSE_REFUSAL[closed.error], closed.error) };
      }
      const { value } = closed;
      events.publish({
        topic: TICKET_CLOSED_TOPIC,
        payload: { ticketId: value.ticketId, siteId: value.siteId, driverRef: value.driverRef, closedAt: value.closedAt, fee: value.fee },
      });
      return { response: respond(200, { ticket: value }), audit: { ...feeAuditDetail(value), subjectPersonIds: [value.driverRef] } };
    },
  };
}

function clockedInAttendant(actor: Actor): ClockedInAttendant {
  return actor.boundSiteId === undefined ? { attendantId: actor.personId } : { attendantId: actor.personId, boundSiteId: actor.boundSiteId };
}
