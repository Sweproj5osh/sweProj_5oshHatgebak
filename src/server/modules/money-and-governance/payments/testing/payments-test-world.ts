import { FixedClock } from '../../../../shared/clock';
import type { PersonId, SiteId, TicketId } from '../../../../shared/identifiers';
import type { TableAccess } from '../../../../shared/unit-of-work';
import { composeTestApplication, type ComposedApplication } from '../../../../test-support/compose-test-application';
import { TEST_TOKEN_SECRET, writeRequest } from '../../../../test-support/test-helpers';
import { TableTicketStore, type CarReference, type Ticket } from '../../../parking-and-prices/ticketing/index';
import { createFakePaymentGateway, PAYMENTS_TABLE, type FakePaymentGateway, type PaymentGateway } from '../index';
import type { StoredPayment } from '../ports';

/**
 * The one set-up every payments test builds on: a fixed clock, the fake provider handed to the composed application
 * through `moduleDependencies`, and tickets seeded through Ticketing's own store into the application's database. This
 * file is imported by tests alone; it holds no business rule, only the seeding and the request shapes.
 */
export const PAY_PATH = '/payments';
export const CASH_TICK_PATH = '/cash-ticks';
export const CASH_DUE_PATH = '/cash-due';
export const CASH_LIST_PATH = '/sites/:siteId/cash-list';
export const CORRECTIONS_PATH = '/payments/:paymentId/corrections';

export const DRIVER: PersonId = 'driver-1';
export const ATTENDANT: PersonId = 'attendant-1';
export const CAR: CarReference = 'car-1';
/** The site the test application binds every attendant's session to (compose-test-application.ts). */
export const SITE: SiteId = 'site-1';
export const OTHER_SITE: SiteId = 'site-2';
export const TEST_START = new Date('2026-11-06T10:05:00Z');
/** TEST_START in Cairo (UTC+2) is 12:05 on 6 November. */
export const TEST_START_SHIFT_DAY = '2026-11-06';

/** A closed, unpaid ticket of the test driver with the given fee; the fee's last digit scripts the fake provider. */
export function closedTicket(ticketId: TicketId, fee: number, overrides: Partial<Ticket> = {}): Ticket {
  return {
    ticketId,
    siteId: SITE,
    driverRef: DRIVER,
    carRef: CAR,
    state: 'closed',
    paymentStatus: 'unpaid',
    openedAt: '2026-11-06T08:00:00.000Z',
    closedAt: '2026-11-06T10:00:00.000Z',
    fee,
    assisted: false,
    ...overrides,
  };
}

export function openTicket(ticketId: TicketId, overrides: Partial<Ticket> = {}): Ticket {
  return {
    ticketId,
    siteId: SITE,
    driverRef: DRIVER,
    carRef: CAR,
    state: 'open',
    paymentStatus: 'unpaid',
    openedAt: '2026-11-06T08:00:00.000Z',
    assisted: false,
    ...overrides,
  };
}

/** Seeds tickets into the application's database through Ticketing's store, and reads them back for a test's own assertions. */
export class TicketSeeder {
  private readonly store = new TableTicketStore();
  private seeded = 0;

  constructor(private readonly database: TableAccess) {}

  async seed(ticket: Ticket): Promise<void> {
    this.seeded += 1;
    const opened = await this.store.openIfPossible(this.database, { requestKey: `seed-${ticket.ticketId}-${this.seeded}`, ticket, capacity: 1_000 });
    if (!opened.ok) {
      throw new Error(`could not seed ${ticket.ticketId}: ${opened.error}`);
    }
  }

  async statusOf(ticketId: TicketId): Promise<Ticket> {
    const ticket = await this.store.findById(this.database, ticketId);
    if (ticket === undefined) {
      throw new Error(`No ticket ${ticketId}`);
    }
    return ticket;
  }
}

export interface PaymentsTestWorld {
  readonly application: ComposedApplication;
  readonly clock: FixedClock;
  readonly tickets: TicketSeeder;
  /** The fake provider; when a test hands in its own gateway, the fake stays here unused. */
  readonly gateway: FakePaymentGateway;
  pay(requestId: string, ticketId: TicketId): ReturnType<ComposedApplication['handle']>;
  tickCash(requestId: string, ticketId: TicketId): ReturnType<ComposedApplication['handle']>;
  paymentRows(): Promise<readonly StoredPayment[]>;
  auditRows(): ReturnType<ComposedApplication['audit']['readByScope']>;
}

export function setUpPayments(overrides: { readonly gateway?: PaymentGateway } = {}): PaymentsTestWorld {
  const clock = new FixedClock(TEST_START);
  const gateway = createFakePaymentGateway();
  const application = composeTestApplication({
    tokenSecret: TEST_TOKEN_SECRET,
    clock,
    moduleDependencies: { paymentGateway: overrides.gateway ?? gateway },
  });
  return {
    application,
    clock,
    tickets: new TicketSeeder(application.database),
    gateway,
    pay: (requestId, ticketId) => application.handle(writeRequest(PAY_PATH, 'driver', requestId, { ticketId })),
    tickCash: (requestId, ticketId) => application.handle(writeRequest(CASH_TICK_PATH, 'attendant', requestId, { ticketId })),
    paymentRows: () => application.database.list<StoredPayment>(PAYMENTS_TABLE),
    auditRows: () => application.audit.readByScope({ personId: 'chair-1', role: 'chair' }),
  };
}

export function paymentIn(response: { body: unknown }): StoredPayment {
  return (response.body as { payment: StoredPayment }).payment;
}

export function errorIn(response: { body: unknown }): string {
  return (response.body as { error: string }).error;
}

export function messageIn(response: { body: unknown }): string {
  return (response.body as { message: string }).message;
}
