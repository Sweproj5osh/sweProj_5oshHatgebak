import type { PaymentStatus, TicketPaymentStatus } from './index';
import type { TicketStore } from './ticket-store';

/**
 * The only paths a payment status may take. Paid and waived are final: a paid ticket cannot be waived because the
 * money would have to go back. The one way back to unpaid is a dispute the district's member upholds (the owner's
 * decision for disputes, ADR-30): the driver owes the fee again, and a ticket is disputed only once.
 */
export const ALLOWED_PAYMENT_CHANGES: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  unpaid: ['paid', 'disputed', 'waived'],
  disputed: ['paid', 'waived', 'unpaid'],
  paid: [],
  waived: [],
};

export function createTicketPaymentStatusService(store: TicketStore): TicketPaymentStatus {
  return {
    changePaymentStatus(unitOfWork, requestId, ticketId, to, unpaidSince) {
      const requestKey = `payment:${requestId}:${ticketId}`;
      return store.changePaymentStatus(unitOfWork, unpaidSince === undefined ? { requestKey, ticketId, to } : { requestKey, ticketId, to, unpaidSince });
    },
  };
}
