import { TableTicketStore, type Ticket } from '../../parking-and-prices/ticketing/index';
import type { Clock } from '../../../shared/clock';
import type { TableAccess } from '../../../shared/unit-of-work';
import { PAYMENTS_TABLE } from './adapters/table-access-payment-store';
import { cairoDay } from './cairo-day';
import type { StoredPayment } from './ports';

/**
 * What the sample bodies of this module's write operations name (`examples.valid`), so the audit-coverage harness (F5,
 * P26 Q10) can run them: the closed, unpaid ticket `ticket-1` of `driver-1` with the car `car-1` at `site-1` (the site
 * the test application binds every attendant's session to), and a paid cash tick on it. The harness signs its tokens
 * as `<role>-1`.
 */
export const SAMPLE_SITE = 'site-1';
export const SAMPLE_TICKET = 'ticket-1';
export const SAMPLE_DRIVER = 'driver-1';
export const SAMPLE_CAR = 'car-1';
export const SAMPLE_ATTENDANT = 'attendant-1';
export const SAMPLE_PAYMENT = 'payment-sample-cash';
/** Ends in 1, so the fake provider answers "paid" when the sample pay in the app runs. */
export const SAMPLE_FEE = 11;

const ONE_HOUR_MILLISECONDS = 60 * 60 * 1000;

type SampleSeeder = (database: TableAccess) => Promise<void>;

/** Seeds the closed, unpaid sample ticket through Ticketing's own store, closed at the server's now with the sample fee. */
export function seedClosedUnpaidSampleTicket(clock: Clock): SampleSeeder {
  return async (database) => {
    const now = clock.now();
    const ticket: Ticket = {
      ticketId: SAMPLE_TICKET,
      siteId: SAMPLE_SITE,
      driverRef: SAMPLE_DRIVER,
      carRef: SAMPLE_CAR,
      state: 'closed',
      paymentStatus: 'unpaid',
      openedAt: new Date(now.getTime() - ONE_HOUR_MILLISECONDS).toISOString(),
      closedAt: now.toISOString(),
      fee: SAMPLE_FEE,
      assisted: false,
    };
    const seeded = await new TableTicketStore().openIfPossible(database, { requestKey: `payments-sample-${SAMPLE_TICKET}`, ticket, capacity: 1 });
    if (!seeded.ok) {
      throw new Error(`the sample ticket for the audit-coverage harness could not be seeded: ${seeded.error}`);
    }
  };
}

/** Seeds a paid cash tick on the sample ticket, for the sample correction. */
export function seedPaidSampleCashPayment(clock: Clock): SampleSeeder {
  return async (database) => {
    const now = clock.now();
    const tick: StoredPayment = {
      paymentId: SAMPLE_PAYMENT,
      ticketId: SAMPLE_TICKET,
      siteId: SAMPLE_SITE,
      driverRef: SAMPLE_DRIVER,
      amount: SAMPLE_FEE,
      method: 'cash',
      state: 'paid',
      attendantId: SAMPLE_ATTENDANT,
      shiftDay: cairoDay(now),
      requestId: 'payments-sample-cash-tick',
      recordedAt: now.toISOString(),
      settledAt: now.toISOString(),
    };
    await database.insert(PAYMENTS_TABLE, tick.paymentId, tick);
  };
}
