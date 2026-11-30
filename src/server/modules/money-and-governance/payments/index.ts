/**
 * Payments — owner: Amina (Area 4, Teammate C). Must-stay-on set.
 * Payment records (app and cash), corrections as new rows, one charge per request id, the attendant's cash list and
 * cash due per shift. Needs Ticketing's store and payment-status change, PersonalData's logged plate join (for the cash
 * list only) and the PaymentGateway port. The audit entry of every write is appended by the entry point.
 */
import type { Operation } from '../../../shared/operation-contract';
import type { Clock } from '../../../shared/clock';
import type { EventPublisher } from '../../../shared/events/event';
import type { PaymentId, PersonId, SiteId, TicketId } from '../../../shared/identifiers';
import type { RequestId } from '../../../shared/request-id';
import type { Result } from '../../../shared/result';
import type { TableAccess, Transaction } from '../../../shared/unit-of-work';
import type { PersonalData } from '../../identity-and-registry/accounts-and-access-control/index';
import { createTicketPaymentStatus, type ClockedInAttendant, type TicketStore } from '../../parking-and-prices/ticketing/index';
import { TableAccessPaymentStore } from './adapters/table-access-payment-store';
import { cashDueOperation, cashListOperation, tickCashOperation } from './cash-controller';
import { InFlightAttempts } from './in-flight-attempts';
import { PaymentLedgerService } from './payment-ledger';
import { PaymentReadsService } from './payment-reads';
import { addCorrectionOperation, payInAppOperation } from './payments-controller';
import { seedClosedUnpaidSampleTicket, seedPaidSampleCashPayment } from './sample-rows';

/** The provider's answer to a charge. Anything else an adapter lets through is an adapter error (Rule B). */
export type ChargeOutcome = 'paid' | 'declined' | 'pending';

export interface ChargeResult {
  readonly outcome: ChargeOutcome;
  readonly providerReference?: string;
}

/**
 * Port to the outside payment provider (ADR-11). The request id is the idempotency key (ADR-08): the same key asked
 * twice gives the provider's first answer. The adapter does not time itself; the ledger gives up after its own
 * 8-second timer (P18), so a slow provider simply answers late. `status` asks the provider about a charge it issued
 * earlier, for settling pending payments (C5). The real provider of task C18 was dropped by the team's work plan:
 * payment stays simulated, so the fake below is the server's provider too.
 */
export interface PaymentGateway {
  charge(amount: number, idempotencyKey: RequestId): Promise<ChargeResult>;
  status(providerReference: string): Promise<ChargeOutcome>;
}

/**
 * The state of one payment attempt (P18): `pending` until the provider's final answer, then `paid` or `failed`. It is
 * a state of the attempt, never of the ticket, whose payment status stays within unpaid/paid/disputed/waived. A cash
 * tick and a correction are `paid` from the start.
 */
export type AttemptState = 'pending' | 'paid' | 'failed';

export type PaymentMethod = 'app' | 'cash' | 'correction';

/** The fake provider for tests and the server (C1); the composition root builds it through this function. */
export { createFakePaymentGateway, type FakePaymentGateway } from './adapters/fake-payment-gateway';

export interface PaymentRecord {
  readonly paymentId: PaymentId;
  readonly ticketId: TicketId;
  readonly siteId: SiteId;
  /** The driver's reference (a pseudonym, ADR-06), never a name or a plate. */
  readonly driverRef: PersonId;
  /** Whole pounds; negative on a correction that gives money back. */
  readonly amount: number;
  readonly method: PaymentMethod;
  readonly state: AttemptState;
  /** Mandatory on a correction (task C7); absent otherwise. */
  readonly reason?: string;
  /** The provider's reference for an app payment; absent for cash and corrections. */
  readonly providerReference?: string;
  /** The attendant who ticked the cash; copied onto a correction of a cash row; absent for an app payment. */
  readonly attendantId?: PersonId;
  /** The Cairo calendar day the cash was ticked on, `YYYY-MM-DD`: the shift the cash belongs to (task C8). */
  readonly shiftDay?: string;
  /** The payment this correction row adjusts (task C7); absent on a payment. */
  readonly correctsPaymentId?: PaymentId;
}

/**
 * Why a pay in the app was refused. "declined" and "ticket not closed" come from the task sheet; "nothing to pay" (the
 * ticket is already paid or waived) and "not your ticket" keep one ticket from being charged twice or by a stranger;
 * "payment pending, try again shortly" is P18: a ticket with a pending attempt takes no second charge; "request id
 * reused for another ticket or payer" is P19: the module's own repeat guard beside the pipeline's. A timed-out or
 * pending provider answer is not a refusal: the attempt is recorded as pending and the driver reads "pay later or pay
 * cash" (section 9 of the rules).
 */
export type PayRefusal =
  | 'unknown ticket'
  | 'declined'
  | 'ticket not closed'
  | 'nothing to pay'
  | 'not your ticket'
  | 'payment pending, try again shortly'
  | 'request id reused for another ticket or payer';

/**
 * Why a cash tick was refused (task C6). The attendant is proven by the entry point: the token names them and the
 * session's bound site is the site their clock-in proved, so a ticket of another site is refused.
 */
export type CashTickRefusal =
  | 'unknown ticket'
  | 'attendant not clocked in at this site'
  | 'ticket not closed'
  | 'nothing to pay'
  | 'payment pending, try again shortly'
  | 'request id reused for another ticket or payer';

/** Why a correction was refused (task C7): a correction needs a reason, a non-zero whole amount and a paid payment to correct. */
export type CorrectionRefusal =
  | 'unknown payment'
  | 'reason required'
  | 'correction must be a whole number of pounds other than zero'
  | 'only a paid payment can be corrected'
  | 'request id reused for another payment';

/** The cash one attendant owes for one shift: the ticks of that Cairo day at that site, corrections included (task C8). */
export interface CashDue {
  readonly attendantId: PersonId;
  readonly siteId: SiteId;
  readonly shiftDay: string;
  readonly total: number;
  readonly payments: readonly PaymentRecord[];
}

/** The writes, each bound to one unit of work so the row, the ticket's status, the audit entry and the event commit together (Rule E). */
export interface PaymentLedger {
  payInApp(requestId: RequestId, ticketId: TicketId, payer: PersonId): Promise<Result<PaymentRecord, PayRefusal>>;
  tickCash(requestId: RequestId, ticketId: TicketId, attendant: ClockedInAttendant): Promise<Result<PaymentRecord, CashTickRefusal>>;
  addCorrection(requestId: RequestId, paymentId: PaymentId, amount: number, reason: string): Promise<Result<PaymentRecord, CorrectionRefusal>>;
  /** Reconciliation (P18, task C5): asks the provider about every pending attempt; returns how many reached a final state. */
  settlePendingPayments(): Promise<number>;
}

/** The reads, over the committed tables or a unit of work; the money check (task C16) reads the sums through them. */
export interface PaymentReads {
  paymentsForTicket(ticketId: TicketId): Promise<readonly PaymentRecord[]>;
  cashDueForShift(attendantId: PersonId, siteId: SiteId, shiftDay: string): Promise<CashDue>;
  /** Cash ticked at the site from `from` (inclusive) to `to` (exclusive), corrections of cash rows included. */
  cashTickedBetween(siteId: SiteId, from: Date, to: Date): Promise<number>;
  /** Paid in the app at the site in the same window, by the moment the attempt was settled, corrections included. */
  paidInAppBetween(siteId: SiteId, from: Date, to: Date): Promise<number>;
}

/** What this module needs from the others; the composition root fills it from `ModuleDependencies` (P4). */
export interface PaymentsDependencies {
  readonly gateway: PaymentGateway;
  /** Ticketing's store over the shared tables: the ticket's state, the site's lists, and the one status change payments may make. */
  readonly tickets: TicketStore;
  /** The logged plate join for the attendant's cash list (Rule F, task A4); Lino's PersonalData answers it. */
  readonly plates: Pick<PersonalData, 'readPlate'>;
  readonly clock: Clock;
}

export interface Payments {
  /** The ledger joined to one write's unit of work, so its rows and events commit with the audit entry (Rule E, ADR-13). */
  ledgerBoundTo(transaction: Transaction, events: EventPublisher): PaymentLedger;
  /** The reads over the given tables: the committed tables for a plain read, the unit of work for a logged one. */
  readsOver(tables: TableAccess): PaymentReads;
  /** The operations this module registers with the entry point. */
  readonly operations: readonly Operation[];
}

/** The composition root builds this module through this one function; nothing else constructs its internals. */
export function createPayments(dependencies: PaymentsDependencies): Payments {
  const { gateway, tickets, plates, clock } = dependencies;
  const inFlight = new InFlightAttempts();
  const ticketDesk = createTicketPaymentStatus({ store: tickets });
  const ledgerBoundTo: Payments['ledgerBoundTo'] = (transaction, events) =>
    new PaymentLedgerService({ gateway, tickets, ticketDesk, clock, inFlight }, new TableAccessPaymentStore(transaction), events, transaction);
  const readsOver: Payments['readsOver'] = (tables) => new PaymentReadsService(new TableAccessPaymentStore(tables));
  const operations: readonly Operation[] = [
    payInAppOperation({ ledgerBoundTo }, seedClosedUnpaidSampleTicket(clock)),
    addCorrectionOperation({ ledgerBoundTo }, seedPaidSampleCashPayment(clock)),
    tickCashOperation({ ledgerBoundTo }, seedClosedUnpaidSampleTicket(clock)),
    cashDueOperation({ readsOver }, clock),
    cashListOperation({ tickets, plates, clock }),
  ];
  return { ledgerBoundTo, readsOver, operations };
}

/**
 * The operations this module registers with the entry point (P4). The composition root builds the module once with
 * `createPayments` and hands it in, so the entry point, the reconciliation job and the tests share one module.
 */
export function operations(dependencies: { readonly payments: Payments }): readonly Operation[] {
  return dependencies.payments.operations;
}

export type { ClockedInAttendant } from '../../parking-and-prices/ticketing/index';
export { PAYMENTS_TABLE } from './adapters/table-access-payment-store';
export { cairoDay, isShiftDay } from './cairo-day';
export { CASH_LIST_LOOKBACK_HOURS, type CashList, type TicketAwaitingCash } from './cash-controller';
export { PAY_LATER_OR_PAY_CASH, PROVIDER_TIMEOUT_MILLISECONDS, TICKET_PAID_TOPIC, type TicketPaidPayload } from './payment-ledger';
