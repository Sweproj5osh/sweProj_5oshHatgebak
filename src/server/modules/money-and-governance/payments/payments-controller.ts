import type { EventPublisher } from '../../../shared/events/event';
import { refuse, respond, type WriteContext, type WriteOperation, type WriteOutcome } from '../../../shared/operation-contract';
import type { TableAccess, Transaction } from '../../../shared/unit-of-work';
import type { CorrectionRefusal, PaymentLedger, PayRefusal } from './index';
import { PAY_LATER_OR_PAY_CASH } from './payment-ledger';
import { SAMPLE_PAYMENT, SAMPLE_TICKET } from './sample-rows';

/** What the write operations need from the module: a ledger joined to the write's unit of work. */
export interface LedgerFactory {
  ledgerBoundTo(transaction: Transaction, events: EventPublisher): PaymentLedger;
}

/** Seeds the rows a sample body names, so the audit-coverage harness (F5) can run the operation (P26 Q10). */
export type SampleSeeder = (database: TableAccess) => Promise<void>;

export const PAY_IN_APP_OPERATION = 'payments.payInApp';
export const ADD_CORRECTION_OPERATION = 'payments.addCorrection';

/** The HTTP status for each refusal. 409 is "the ticket is not in a state to be paid now". */
const STATUS_BY_PAY_REFUSAL: Readonly<Record<PayRefusal, number>> = {
  'unknown ticket': 404,
  declined: 402,
  'ticket not closed': 409,
  'nothing to pay': 409,
  'not your ticket': 403,
  'payment pending, try again shortly': 409,
  'request id reused for another ticket or payer': 409,
};

const STATUS_BY_CORRECTION_REFUSAL: Readonly<Record<CorrectionRefusal, number>> = {
  'unknown payment': 404,
  'reason required': 400,
  'correction must be a whole number of pounds other than zero': 400,
  'only a paid payment can be corrected': 409,
  'request id reused for another payment': 409,
};

/**
 * POST /payments: a driver pays a closed ticket in the app (task C2). The pipeline has already checked the token, the
 * role, the request id and the body; the handler only runs the ledger and shapes the answer. A refusal carries a status
 * of 400 or above, so the pipeline rolls the unit of work back and keeps no row and no entry. A pending attempt is not
 * a refusal but not a success either: 202 with the attempt and "pay later or pay cash", so the row that blocks a second
 * charge commits (P18) and the driver is never told the ticket is paid.
 */
export function payInAppOperation(payments: LedgerFactory, seedSampleTicket: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: PAY_IN_APP_OPERATION,
    method: 'POST',
    path: '/payments',
    allowedRoles: ['driver'],
    bodySchema: { fields: { ticketId: 'string' } },
    examples: { valid: { ticketId: SAMPLE_TICKET }, invalid: {} },
    fixture: seedSampleTicket,
    async handle(context: WriteContext): Promise<WriteOutcome> {
      const ledger = payments.ledgerBoundTo(context.transaction, context.events);
      const paid = await ledger.payInApp(context.requestId, String(context.body['ticketId']), context.actor.personId);
      if (!paid.ok) {
        return { response: refuse(STATUS_BY_PAY_REFUSAL[paid.error], paid.error) };
      }
      if (paid.value.state === 'pending') {
        return { response: respond(202, { payment: paid.value, message: PAY_LATER_OR_PAY_CASH }), audit: {} };
      }
      return { response: respond(201, { payment: paid.value }), audit: {} };
    },
  };
}

/**
 * POST /payments/:paymentId/corrections: a committee member or the Chair corrects a payment with a reason (task C7).
 * The payment row is never edited; the correction is a new row whose amount, positive or negative, adds to the first.
 * The reason goes on the one audit entry (section 8 of the rules: a reason is mandatory for corrections).
 */
export function addCorrectionOperation(payments: LedgerFactory, seedSamplePayment: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: ADD_CORRECTION_OPERATION,
    method: 'POST',
    path: '/payments/:paymentId/corrections',
    allowedRoles: ['member', 'chair'],
    bodySchema: { fields: { paymentId: 'string', amount: 'number', reason: 'string' } },
    examples: {
      valid: { paymentId: SAMPLE_PAYMENT, amount: -5, reason: 'The attendant ticked 5 pounds too much' },
      invalid: { paymentId: SAMPLE_PAYMENT, amount: -5 },
    },
    fixture: seedSamplePayment,
    async handle(context: WriteContext): Promise<WriteOutcome> {
      const reason = String(context.body['reason']);
      const ledger = payments.ledgerBoundTo(context.transaction, context.events);
      const corrected = await ledger.addCorrection(context.requestId, String(context.body['paymentId']), Number(context.body['amount']), reason);
      if (!corrected.ok) {
        return { response: refuse(STATUS_BY_CORRECTION_REFUSAL[corrected.error], corrected.error) };
      }
      return { response: respond(201, { payment: corrected.value }), audit: { reason, subjectPersonIds: [corrected.value.driverRef] } };
    },
  };
}
