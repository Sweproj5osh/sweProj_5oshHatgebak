import { refuse, respond, type AuditDetail, type WriteContext, type WriteOperation, type WriteOutcome } from '../../../shared/operation-contract';
import type { TableAccess } from '../../../shared/unit-of-work';
import { createTicketPaymentStatus } from '../../parking-and-prices/ticketing/index';
import type { WaiverRecord, WaiversDependencies } from './index';
import { SAMPLE_WAIVER_TICKET } from './sample-rows';

export const WAIVE_TICKET_OPERATION = 'waivers.waiveTicket';

/** One record per waived ticket, in the waivers schema (migration 0009), keyed by the ticket: waived is final. */
export const WAIVERS_TABLE = 'waivers.waivers';

type SampleSeeder = (database: TableAccess) => Promise<void>;

/** The ticket's own refusals (task B9's allowed paths): paid and waived are final, an open ticket has nothing to waive. */
const STATUS_BY_TICKET_REFUSAL: Readonly<Record<string, number>> = {
  'unknown ticket': 404,
  'ticket not closed': 409,
  'status change not allowed': 409,
};

/**
 * POST /tickets/:ticketId/waiver: a member waives a closed ticket at a site in their own district, or the Chair any
 * ticket, with a mandatory reason that goes on the audit entry (task C15). Unpaid or disputed becomes waived; a paid
 * ticket is refused, because the money would have to go back (that is a payment correction).
 */
export function waiveTicketOperation(dependencies: WaiversDependencies, seedTicket: SampleSeeder): WriteOperation {
  const paymentStatus = createTicketPaymentStatus({ store: dependencies.tickets });
  return {
    kind: 'write',
    name: WAIVE_TICKET_OPERATION,
    method: 'POST',
    path: '/tickets/:ticketId/waiver',
    allowedRoles: ['member', 'chair'],
    bodySchema: { fields: { ticketId: 'string', reason: 'string' } },
    examples: { valid: { ticketId: SAMPLE_WAIVER_TICKET, reason: 'Road blocked by works all afternoon' }, invalid: { ticketId: SAMPLE_WAIVER_TICKET } },
    fixture: seedTicket,
    async handle({ actor, requestId, body, transaction }: WriteContext): Promise<WriteOutcome> {
      const ticketId = String(body['ticketId']);
      const reason = String(body['reason']).trim();
      if (reason === '') {
        return { response: refuse(400, 'reason required') };
      }
      const ticket = await dependencies.tickets.findById(transaction, ticketId);
      if (ticket === undefined) {
        return { response: refuse(404, 'unknown ticket') };
      }
      if (!(await dependencies.authorization.may(actor.personId, WAIVE_TICKET_OPERATION, { siteId: ticket.siteId }))) {
        return { response: refuse(403, 'not allowed here') };
      }
      const waived = await paymentStatus.changePaymentStatus(transaction, requestId, ticketId, 'waived');
      if (!waived.ok) {
        return { response: refuse(STATUS_BY_TICKET_REFUSAL[waived.error] ?? 409, waived.error) };
      }
      const districtId = (await dependencies.places.locateSite(ticket.siteId))?.districtId;
      const waiver: WaiverRecord = {
        ticketId,
        siteId: ticket.siteId,
        waivedBy: actor.personId,
        role: actor.role,
        reason,
        waivedAt: dependencies.clock.now().toISOString(),
        ...(districtId === undefined ? {} : { districtId }),
      };
      // The same unit of work as the ticket's new status: the waiver and its record commit together (Rule E, ADR-30).
      await transaction.insert(WAIVERS_TABLE, ticketId, waiver);
      const audit: AuditDetail = districtId === undefined ? { reason } : { reason, districtId };
      return { response: respond(200, { ticket: waived.value }), audit };
    },
  };
}
