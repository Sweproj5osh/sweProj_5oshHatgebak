import type { Clock } from '../../../shared/clock';
import type { TableAccess } from '../../../shared/unit-of-work';
import { TableTicketStore, type Ticket } from '../../parking-and-prices/ticketing/index';
import { seedCommitteeAndSite } from '../approvals/index';

/**
 * What the sample body of the waiver names (`examples.valid`), so the audit-coverage harness (F5, P26 Q10) can run
 * it: the Chair and member 1 of district 1 (the harness signs its tokens as `<role>-1`), `site-1` in that district, and
 * the closed, unpaid ticket `ticket-waiver-sample` there. Seeded through the owning modules' own stores.
 */
export const SAMPLE_WAIVER_TICKET = 'ticket-waiver-sample';

const ONE_HOUR_MILLISECONDS = 60 * 60 * 1000;

type SampleSeeder = (database: TableAccess) => Promise<void>;

export function seedClosedUnpaidTicketInDistrictOne(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedCommitteeAndSite(database);
    const now = clock.now();
    const ticket: Ticket = {
      ticketId: SAMPLE_WAIVER_TICKET,
      siteId: 'site-1',
      driverRef: 'driver-1',
      carRef: 'car-1',
      state: 'closed',
      paymentStatus: 'unpaid',
      openedAt: new Date(now.getTime() - ONE_HOUR_MILLISECONDS).toISOString(),
      closedAt: now.toISOString(),
      fee: 10,
      assisted: false,
    };
    const seeded = await new TableTicketStore().openIfPossible(database, { requestKey: `waivers-sample-${SAMPLE_WAIVER_TICKET}`, ticket, capacity: 1 });
    if (!seeded.ok) {
      throw new Error(`the sample ticket for the waiver could not be seeded: ${seeded.error}`);
    }
  };
}
