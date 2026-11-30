import type { PaymentId, PersonId, SiteId, TicketId } from '../../../shared/identifiers';
import type { RequestId } from '../../../shared/request-id';
import type { PaymentRecord } from './index';

/**
 * Storage ports owned by this module. The table-access adapter in `adapters/` implements them over TableAccess, which
 * PostgreSQL serves (ADR-21), records kept in the `payments` schema.
 */

/** One row of the payments table: the public record plus what the module keeps for itself. */
export interface StoredPayment extends PaymentRecord {
  /** The request id of the write that created the row; for an app payment, the provider's idempotency key (ADR-08). */
  readonly requestId: RequestId;
  /** Server time, from the clock (Rule I). */
  readonly recordedAt: string;
  /** When the attempt reached its final state; absent while an app attempt is pending. */
  readonly settledAt?: string;
  /** What the provider literally said when it was not paid, declined or pending: timed out, an error, or an unknown word. */
  readonly rawProviderOutcome?: string;
}

/**
 * The payments table. An app attempt's row is added before the provider is asked and its state is replaced when the
 * answer arrives (P18); a cash tick and a correction are rows written once. Amounts are never edited: a correction is a
 * new row (task C7).
 */
export interface PaymentStore {
  add(payment: StoredPayment): Promise<void>;
  replace(payment: StoredPayment): Promise<void>;
  byId(paymentId: PaymentId): Promise<StoredPayment | undefined>;
  /** The row a request id already created, if any: a repeat must find it before anything is charged or written (C3). */
  byRequestId(requestId: RequestId): Promise<StoredPayment | undefined>;
  forTicket(ticketId: TicketId): Promise<readonly StoredPayment[]>;
  /** Every row of one site, oldest first, for the sums the money check reads (C16). */
  atSite(siteId: SiteId): Promise<readonly StoredPayment[]>;
  /** The cash rows of one attendant at one site on one Cairo day, corrections included (C8). */
  cashOfShift(attendantId: PersonId, siteId: SiteId, shiftDay: string): Promise<readonly StoredPayment[]>;
  /** The app attempts still waiting for the provider's final answer, for reconciliation (P18, C5). */
  pending(): Promise<readonly StoredPayment[]>;
}
