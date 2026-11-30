import { randomUUID } from 'node:crypto';
import type { ClockedInAttendant, Ticket, TicketPaymentStatus, TicketStore } from '../../parking-and-prices/ticketing/index';
import type { Clock } from '../../../shared/clock';
import type { EventPublisher } from '../../../shared/events/event';
import type { PaymentId, PersonId, TicketId } from '../../../shared/identifiers';
import type { RequestId } from '../../../shared/request-id';
import { fail, succeed, type Result } from '../../../shared/result';
import type { Transaction } from '../../../shared/unit-of-work';
import { cairoDay } from './cairo-day';
import type { CashTickRefusal, CorrectionRefusal, PaymentGateway, PaymentLedger, PaymentRecord, PayRefusal } from './index';
import type { InFlightAttempts } from './in-flight-attempts';
import type { PaymentStore, StoredPayment } from './ports';
import { askProvider, askProviderStatus, type ProviderAnswer } from './provider-answer';

/** The provider gets this long to answer before the attempt stays pending and the driver is told to pay later (P18, C4). */
export const PROVIDER_TIMEOUT_MILLISECONDS = 8_000;

/** Published after a payment lands, in the app or in cash, for Notifications, the dashboard and the money check (ADR-07). */
export const TICKET_PAID_TOPIC = 'TicketPaid';

/** What the driver reads when the attempt is pending: the provider has not given its final answer (section 9 of the rules). */
export const PAY_LATER_OR_PAY_CASH = 'pay later or pay cash';

export interface TicketPaidPayload {
  readonly ticketId: TicketId;
  readonly paymentId: PaymentId;
  readonly amount: number;
  readonly method: 'app' | 'cash';
  readonly providerReference?: string;
  readonly attendantId?: PersonId;
}

export interface PaymentLedgerDependencies {
  readonly gateway: PaymentGateway;
  readonly tickets: Pick<TicketStore, 'findById'>;
  readonly ticketDesk: TicketPaymentStatus;
  readonly clock: Clock;
  /** Shared by every ledger of the module: the per-ticket lock outlives one unit of work. */
  readonly inFlight: InFlightAttempts;
}

/** The refusals a ticket's own state gives, shared by paying in the app and ticking cash. */
type TicketStateRefusal = 'ticket not closed' | 'nothing to pay' | 'payment pending, try again shortly';

/**
 * The payments ledger for one unit of work (tasks C2, C6, C7). Paying in the app: find the ticket, record a pending
 * attempt, charge the provider with the request id as the idempotency key, record the answer on the attempt, mark the
 * ticket paid and publish "ticket paid". Ticking cash: the attendant clocked in at the ticket's site records that the
 * driver paid in cash; the row is paid at once. The row, the ticket status, the audit entry and the event commit together
 * (Rule E).
 *
 * One attempt per ticket (P18): an attempt stays `pending` until the provider's final answer, and a ticket with a
 * pending attempt refuses a second charge or a cash tick, whether that attempt is committed (the row) or still in
 * flight in another unit of work (the per-ticket claim in `InFlightAttempts`). The 8-second timer is the ledger's, so
 * every adapter is timed the same way; the attempt row is written before the provider is asked, so a late answer
 * finds its row at reconciliation.
 *
 * One charge per request id (task C3) holds at two levels: the entry point answers a repeat from its stored response
 * without calling the ledger, and the ledger itself answers from the row the id already created, so even a caller
 * that bypasses the entry point cannot charge the provider, or record a cash tick, twice for one id.
 */
export class PaymentLedgerService implements PaymentLedger {
  constructor(
    private readonly dependencies: PaymentLedgerDependencies,
    private readonly store: PaymentStore,
    private readonly events: EventPublisher,
    /** The write's unit of work, handed to Ticketing so the ticket's status commits with the payment row (P1, ADR-13). */
    private readonly transaction: Transaction,
  ) {}

  async payInApp(requestId: RequestId, ticketId: TicketId, payer: PersonId): Promise<Result<PaymentRecord, PayRefusal>> {
    const alreadyRecorded = await this.store.byRequestId(requestId);
    if (alreadyRecorded !== undefined) {
      return this.repeatOfPay(alreadyRecorded, ticketId, payer);
    }
    const ticket = await this.dependencies.tickets.findById(this.transaction, ticketId);
    if (ticket === undefined) {
      return fail('unknown ticket');
    }
    if (ticket.driverRef !== payer) {
      return fail('not your ticket');
    }
    const feeDue = await this.feeDueOn(ticket);
    if (!feeDue.ok) {
      return feeDue;
    }
    if (!this.dependencies.inFlight.claim(ticketId, requestId)) {
      return fail('payment pending, try again shortly');
    }
    const attempt = await this.recordPendingAttempt(requestId, ticket, feeDue.value);
    const answer = await askProvider(() => this.dependencies.gateway.charge(feeDue.value, requestId), PROVIDER_TIMEOUT_MILLISECONDS);
    return this.recordAnswer(attempt, answer);
  }

  async tickCash(requestId: RequestId, ticketId: TicketId, attendant: ClockedInAttendant): Promise<Result<PaymentRecord, CashTickRefusal>> {
    const alreadyRecorded = await this.store.byRequestId(requestId);
    if (alreadyRecorded !== undefined) {
      return alreadyRecorded.ticketId === ticketId && alreadyRecorded.attendantId === attendant.attendantId
        ? succeed(toRecord(alreadyRecorded))
        : fail('request id reused for another ticket or payer');
    }
    const ticket = await this.dependencies.tickets.findById(this.transaction, ticketId);
    if (ticket === undefined) {
      return fail('unknown ticket');
    }
    if (attendant.boundSiteId === undefined || attendant.boundSiteId !== ticket.siteId) {
      return fail('attendant not clocked in at this site');
    }
    const feeDue = await this.feeDueOn(ticket);
    if (!feeDue.ok) {
      return feeDue;
    }
    if (!this.dependencies.inFlight.claim(ticketId, requestId)) {
      return fail('payment pending, try again shortly');
    }
    const now = this.now();
    const tick: StoredPayment = {
      paymentId: newPaymentId(),
      ticketId,
      siteId: ticket.siteId,
      driverRef: ticket.driverRef,
      amount: feeDue.value,
      method: 'cash',
      state: 'paid',
      attendantId: attendant.attendantId,
      shiftDay: cairoDay(this.dependencies.clock.now()),
      requestId,
      recordedAt: now,
      settledAt: now,
    };
    await this.store.add(tick);
    const marked = await this.dependencies.ticketDesk.changePaymentStatus(this.transaction, requestId, ticketId, 'paid');
    if (!marked.ok) {
      // Another payment landed first; the refusal rolls this unit of work back, so the tick row never commits.
      this.dependencies.inFlight.release(ticketId);
      return fail('nothing to pay');
    }
    // The claim is kept until a later call finds the committed row (whyRecordedAttemptsBlock): two ticks of one ticket
    // in two units of work cannot both pass, because the second cannot see the first's row before it commits.
    this.publishPaid(tick);
    return succeed(toRecord(tick));
  }

  async addCorrection(requestId: RequestId, paymentId: PaymentId, amount: number, reason: string): Promise<Result<PaymentRecord, CorrectionRefusal>> {
    if (reason.trim() === '') {
      return fail('reason required');
    }
    if (!Number.isInteger(amount) || amount === 0) {
      return fail('correction must be a whole number of pounds other than zero');
    }
    const alreadyRecorded = await this.store.byRequestId(requestId);
    if (alreadyRecorded !== undefined) {
      return alreadyRecorded.correctsPaymentId === paymentId ? succeed(toRecord(alreadyRecorded)) : fail('request id reused for another payment');
    }
    const corrected = await this.store.byId(paymentId);
    if (corrected === undefined) {
      return fail('unknown payment');
    }
    if (corrected.method === 'correction' || corrected.state !== 'paid') {
      return fail('only a paid payment can be corrected');
    }
    const now = this.now();
    const correction: StoredPayment = {
      paymentId: newPaymentId(),
      ticketId: corrected.ticketId,
      siteId: corrected.siteId,
      driverRef: corrected.driverRef,
      amount,
      method: 'correction',
      state: 'paid',
      reason,
      correctsPaymentId: paymentId,
      ...(corrected.attendantId === undefined ? {} : { attendantId: corrected.attendantId }),
      ...(corrected.shiftDay === undefined ? {} : { shiftDay: corrected.shiftDay }),
      requestId,
      recordedAt: now,
      settledAt: now,
    };
    await this.store.add(correction);
    return succeed(toRecord(correction));
  }

  /**
   * Reconciliation (P18, task C5): every pending attempt is asked about again and the provider's final answer, however
   * late, is recorded on the attempt; a late "paid" marks the ticket paid inside this unit of work. Returns how many
   * attempts reached a final state.
   */
  async settlePendingPayments(): Promise<number> {
    let settled = 0;
    for (const attempt of await this.store.pending()) {
      const final = await this.settle(attempt);
      settled += final ? 1 : 0;
    }
    return settled;
  }

  /**
   * The module's own repeat guard (P19): the request id is keyed by payer and ticket, so an id reused for another
   * ticket or by another payer is refused instead of being answered with the earlier payment.
   */
  private repeatOfPay(recorded: StoredPayment, ticketId: TicketId, payer: PersonId): Result<PaymentRecord, PayRefusal> {
    if (recorded.method !== 'app' || recorded.ticketId !== ticketId || recorded.driverRef !== payer) {
      return fail('request id reused for another ticket or payer');
    }
    return succeed(toRecord(recorded));
  }

  /** The fee due on the ticket now, or why nothing may be taken: the ticket's own state first, then the attempts already recorded against it (P18). */
  private async feeDueOn(ticket: Ticket): Promise<Result<number, TicketStateRefusal>> {
    if (ticket.state !== 'closed' || ticket.fee === undefined) {
      return fail('ticket not closed');
    }
    if (ticket.paymentStatus !== 'unpaid') {
      return fail('nothing to pay');
    }
    const recordedRefusal = await this.whyRecordedAttemptsBlock(ticket.ticketId);
    return recordedRefusal === undefined ? succeed(ticket.fee) : fail(recordedRefusal);
  }

  /** A committed attempt guards the ticket from here on, so the in-process claim is released as redundant. */
  private async whyRecordedAttemptsBlock(ticketId: TicketId): Promise<TicketStateRefusal | undefined> {
    const attempts = await this.store.forTicket(ticketId);
    if (attempts.some((attempt) => attempt.state === 'pending')) {
      this.dependencies.inFlight.release(ticketId);
      return 'payment pending, try again shortly';
    }
    if (attempts.some((attempt) => attempt.state === 'paid' && attempt.method !== 'correction')) {
      this.dependencies.inFlight.release(ticketId);
      return 'nothing to pay';
    }
    return undefined;
  }

  /** Written before the provider is asked, so the row exists whatever the provider does with the next eight seconds. */
  private async recordPendingAttempt(requestId: RequestId, ticket: Ticket, fee: number): Promise<StoredPayment> {
    const attempt: StoredPayment = {
      paymentId: newPaymentId(),
      ticketId: ticket.ticketId,
      siteId: ticket.siteId,
      driverRef: ticket.driverRef,
      amount: fee,
      method: 'app',
      state: 'pending',
      requestId,
      recordedAt: this.now(),
    };
    await this.store.add(attempt);
    return attempt;
  }

  /** True when the attempt left the pending state. A charge the provider never acknowledged is asked again by its key. */
  private async settle(attempt: StoredPayment): Promise<boolean> {
    const answer = await this.askAgain(attempt);
    this.dependencies.inFlight.release(attempt.ticketId);
    switch (answer.kind) {
      case 'paid':
        await this.recordPaid(attempt, answer.providerReference);
        return true;
      case 'declined':
        await this.replaceAttempt({ ...attempt, state: 'failed', providerReference: answer.providerReference, settledAt: this.now() });
        return true;
      case 'pending':
        await this.replaceAttempt({ ...attempt, providerReference: answer.providerReference });
        return false;
      case 'no answer':
        await this.replaceAttempt({ ...attempt, rawProviderOutcome: answer.rawOutcome });
        return false;
    }
  }

  /** By reference when the provider gave one; otherwise by the idempotency key, which the provider answers from its record (ADR-08). */
  private askAgain(attempt: StoredPayment): Promise<ProviderAnswer> {
    const { gateway } = this.dependencies;
    const reference = attempt.providerReference;
    if (reference === undefined) {
      return askProvider(() => gateway.charge(attempt.amount, attempt.requestId), PROVIDER_TIMEOUT_MILLISECONDS);
    }
    return askProviderStatus(() => gateway.status(reference), reference, PROVIDER_TIMEOUT_MILLISECONDS);
  }

  private async recordAnswer(attempt: StoredPayment, answer: ProviderAnswer): Promise<Result<PaymentRecord, PayRefusal>> {
    switch (answer.kind) {
      case 'declined':
        this.dependencies.inFlight.release(attempt.ticketId);
        return fail('declined');
      case 'paid':
        return succeed(toRecord(await this.recordPaid(attempt, answer.providerReference)));
      case 'pending':
        return succeed(toRecord(await this.replaceAttempt({ ...attempt, providerReference: answer.providerReference })));
      case 'no answer':
        return succeed(toRecord(await this.replaceAttempt({ ...attempt, rawProviderOutcome: answer.rawOutcome })));
    }
  }

  private async recordPaid(attempt: StoredPayment, providerReference: string): Promise<StoredPayment> {
    const paid = await this.replaceAttempt({ ...attempt, state: 'paid', providerReference, settledAt: this.now() });
    await this.markTicketPaid(paid.requestId, paid.ticketId);
    this.publishPaid(paid);
    return paid;
  }

  private publishPaid(payment: StoredPayment): void {
    const payload: TicketPaidPayload = {
      ticketId: payment.ticketId,
      paymentId: payment.paymentId,
      amount: payment.amount,
      method: payment.method === 'cash' ? 'cash' : 'app',
      ...(payment.providerReference === undefined ? {} : { providerReference: payment.providerReference }),
      ...(payment.attendantId === undefined ? {} : { attendantId: payment.attendantId }),
    };
    this.events.publish({ topic: TICKET_PAID_TOPIC, payload });
  }

  private async replaceAttempt(attempt: StoredPayment): Promise<StoredPayment> {
    await this.store.replace(attempt);
    return attempt;
  }

  /**
   * The provider has taken the money, so a ticket that cannot be marked paid is an error, not a refusal: the whole
   * write rolls back, and the driver's retry with the same request id reaches the provider's stored answer, never
   * a second charge (ADR-08).
   */
  private async markTicketPaid(requestId: RequestId, ticketId: TicketId): Promise<void> {
    const marked = await this.dependencies.ticketDesk.changePaymentStatus(this.transaction, requestId, ticketId, 'paid');
    if (!marked.ok) {
      throw new Error(`Ticket ${ticketId} was charged but could not be marked paid: ${marked.error}`);
    }
  }

  private now(): string {
    return this.dependencies.clock.now().toISOString();
  }
}

function newPaymentId(): PaymentId {
  return `payment-${randomUUID()}`;
}

/** The public record: the stored row without the module's own bookkeeping columns. */
export function toRecord(payment: StoredPayment): PaymentRecord {
  const { requestId: _requestId, recordedAt: _recordedAt, settledAt: _settledAt, rawProviderOutcome: _raw, ...record } = payment;
  return record;
}
