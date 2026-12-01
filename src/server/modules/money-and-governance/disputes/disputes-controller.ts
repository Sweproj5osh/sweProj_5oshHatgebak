import { refuse, respond, type ReadOperation, type ReadOutcome, type WriteContext, type WriteOperation, type WriteOutcome } from '../../../shared/operation-contract';
import type { TableAccess } from '../../../shared/unit-of-work';
import { createTicketPaymentStatus } from '../../parking-and-prices/ticketing/index';
import { WAIVERS_TABLE, type WaiverRecord } from '../waivers/index';
import type { DisputeDecision, DisputeRecord, DisputesDependencies, DisputeState } from './index';
import { SAMPLE_DISPUTED_TICKET, SAMPLE_UNPAID_TICKET } from './sample-rows';

export const DISPUTE_TICKET_OPERATION = 'disputes.dispute';
export const DECIDE_DISPUTE_OPERATION = 'disputes.decide';
export const DISPUTE_OF_TICKET_OPERATION = 'disputes.ofTicket';
export const DISPUTES_LIST_OPERATION = 'disputes.list';

/** One record per disputed ticket, in the disputes schema (migration 0010), keyed by the ticket: one dispute each. */
export const DISPUTES_TABLE = 'disputes.disputes';

type SampleSeeder = (database: TableAccess) => Promise<void>;

const DECISIONS: readonly DisputeDecision[] = ['waive', 'uphold'];
const STATES: readonly DisputeState[] = ['open', 'waived', 'upheld'];

/**
 * POST /tickets/:ticketId/dispute: the driver disputes their own closed, unpaid ticket, with a reason. A ticket is
 * disputed once: after a decision it cannot be disputed again. The ticket becomes disputed until a member decides.
 */
export function disputeTicketOperation(dependencies: DisputesDependencies, seedTicket: SampleSeeder): WriteOperation {
  const paymentStatus = createTicketPaymentStatus({ store: dependencies.tickets });
  return {
    kind: 'write',
    name: DISPUTE_TICKET_OPERATION,
    method: 'POST',
    path: '/tickets/:ticketId/dispute',
    allowedRoles: ['driver'],
    bodySchema: { fields: { ticketId: 'string', reason: 'string' } },
    examples: { valid: { ticketId: SAMPLE_UNPAID_TICKET, reason: 'I stayed twenty minutes, not three hours' }, invalid: { ticketId: SAMPLE_UNPAID_TICKET } },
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
      if (ticket.driverRef !== actor.personId) {
        return { response: refuse(403, 'not your ticket') };
      }
      if ((await transaction.read(DISPUTES_TABLE, ticketId)) !== undefined) {
        return { response: refuse(409, 'a ticket is disputed only once') };
      }
      if (ticket.state !== 'closed' || ticket.paymentStatus !== 'unpaid') {
        return { response: refuse(409, 'only a closed, unpaid ticket can be disputed') };
      }
      const disputed = await paymentStatus.changePaymentStatus(transaction, requestId, ticketId, 'disputed');
      if (!disputed.ok) {
        return { response: refuse(409, disputed.error) };
      }
      const districtId = (await dependencies.places.locateSite(ticket.siteId))?.districtId;
      const dispute: DisputeRecord = {
        ticketId,
        siteId: ticket.siteId,
        ...(districtId === undefined ? {} : { districtId }),
        driverRef: ticket.driverRef,
        reason,
        disputedAt: dependencies.clock.now().toISOString(),
        state: 'open',
      };
      await transaction.insert(DISPUTES_TABLE, ticketId, dispute);
      return { response: respond(201, { dispute }), audit: districtId === undefined ? { reason } : { reason, districtId } };
    },
  };
}

/**
 * POST /tickets/:ticketId/dispute-decision: a member of the ticket's district (or the Chair) decides an open dispute,
 * with a reason. "waive" makes the ticket waived and keeps a waiver record that counts in the member's monthly review
 * (ADR-30); "uphold" makes it unpaid again, so the driver owes the fee and the 48 hours of ADR-30 start from now.
 */
export function decideDisputeOperation(dependencies: DisputesDependencies, seedDispute: SampleSeeder): WriteOperation {
  const paymentStatus = createTicketPaymentStatus({ store: dependencies.tickets });
  return {
    kind: 'write',
    name: DECIDE_DISPUTE_OPERATION,
    method: 'POST',
    path: '/tickets/:ticketId/dispute-decision',
    allowedRoles: ['member', 'chair'],
    bodySchema: { fields: { ticketId: 'string', decision: 'string', reason: 'string' } },
    examples: {
      valid: { ticketId: SAMPLE_DISPUTED_TICKET, decision: 'waive', reason: 'The exit scan failed; the attendant confirmed twenty minutes' },
      invalid: { ticketId: SAMPLE_DISPUTED_TICKET, decision: 'waive' },
    },
    fixture: seedDispute,
    async handle({ actor, requestId, body, transaction }: WriteContext): Promise<WriteOutcome> {
      const ticketId = String(body['ticketId']);
      const decision = DECISIONS.find((known) => known === body['decision']);
      const reason = String(body['reason']).trim();
      if (decision === undefined) {
        return { response: refuse(400, 'decision must be waive or uphold') };
      }
      if (reason === '') {
        return { response: refuse(400, 'reason required') };
      }
      const dispute = await transaction.read<DisputeRecord>(DISPUTES_TABLE, ticketId);
      if (dispute === undefined) {
        return { response: refuse(404, 'no dispute for this ticket') };
      }
      if (!(await dependencies.authorization.may(actor.personId, DECIDE_DISPUTE_OPERATION, { siteId: dispute.siteId }))) {
        return { response: refuse(403, 'not allowed here') };
      }
      if (dispute.state !== 'open') {
        return { response: refuse(409, 'already decided') };
      }
      const now = dependencies.clock.now().toISOString();
      // An upheld dispute makes the ticket unpaid again from now: the unpaid-ticket block counts from this decision (ADR-30).
      const changed = decision === 'waive'
        ? await paymentStatus.changePaymentStatus(transaction, requestId, ticketId, 'waived')
        : await paymentStatus.changePaymentStatus(transaction, requestId, ticketId, 'unpaid', now);
      if (!changed.ok) {
        return { response: refuse(409, changed.error) };
      }
      const decided: DisputeRecord = {
        ...dispute,
        state: decision === 'waive' ? 'waived' : 'upheld',
        decidedBy: actor.personId,
        decisionReason: reason,
        decidedAt: now,
      };
      await transaction.replace(DISPUTES_TABLE, ticketId, decided);
      if (decision === 'waive') {
        const waiver: WaiverRecord = {
          ticketId,
          siteId: dispute.siteId,
          ...(dispute.districtId === undefined ? {} : { districtId: dispute.districtId }),
          waivedBy: actor.personId,
          role: actor.role,
          reason,
          waivedAt: now,
          throughDispute: true,
        };
        await transaction.insert(WAIVERS_TABLE, ticketId, waiver);
      }
      const where = dispute.districtId === undefined ? {} : { districtId: dispute.districtId };
      return { response: respond(200, { dispute: decided }), audit: { reason, subjectPersonIds: [dispute.driverRef], ...where } };
    },
  };
}

/** GET /tickets/:ticketId/dispute: the dispute and its decision, for the ticket's driver or staff with scope over the site. */
export function disputeOfTicketOperation(dependencies: DisputesDependencies): ReadOperation {
  return {
    kind: 'read',
    name: DISPUTE_OF_TICKET_OPERATION,
    method: 'GET',
    path: '/tickets/:ticketId/dispute',
    allowedRoles: ['driver', 'member', 'chair'],
    scope: 'own',
    async handle({ actor, query, database }): Promise<ReadOutcome> {
      const dispute = await database.read<DisputeRecord>(DISPUTES_TABLE, query['ticketId'] ?? '');
      const mayRead =
        dispute !== undefined &&
        (actor.role === 'driver' ? dispute.driverRef === actor.personId : await dependencies.authorization.may(actor.personId, DISPUTE_OF_TICKET_OPERATION, { siteId: dispute.siteId }));
      return { response: mayRead ? respond(200, { dispute }) : refuse(404, 'no dispute for this ticket') };
    },
  };
}

/** GET /committee/disputes?state=open: the disputes in that state (default open), oldest first; a member's own district only. */
export function disputesListOperation(dependencies: DisputesDependencies): ReadOperation {
  return {
    kind: 'read',
    name: DISPUTES_LIST_OPERATION,
    method: 'GET',
    path: '/committee/disputes',
    allowedRoles: ['member', 'chair'],
    scope: 'own',
    async handle({ actor, query, database }): Promise<ReadOutcome> {
      const state = STATES.find((known) => known === (query['state'] ?? 'open'));
      if (state === undefined) {
        return { response: refuse(400, 'state must be open, waived or upheld') };
      }
      const visible: DisputeRecord[] = [];
      for (const dispute of await database.list<DisputeRecord>(DISPUTES_TABLE)) {
        if (dispute.state === state && (await dependencies.authorization.may(actor.personId, DISPUTES_LIST_OPERATION, { siteId: dispute.siteId }))) {
          visible.push(dispute);
        }
      }
      return { response: respond(200, { state, disputes: visible }) };
    },
  };
}
