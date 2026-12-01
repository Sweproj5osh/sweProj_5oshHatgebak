import type { Clock } from '../../../shared/clock';
import type { TableAccess } from '../../../shared/unit-of-work';
import { TableTicketStore, type PaymentStatus, type Ticket } from '../../parking-and-prices/ticketing/index';
import { seedCommitteeAndSite } from '../approvals/index';
import { DISPUTES_TABLE } from './disputes-controller';
import type { DisputeRecord } from './index';

/**
 * What the sample bodies of this module's writes name (`examples.valid`), so the audit-coverage harness (F5, P26 Q10)
 * can run them: the Chair and member 1 of district 1, `site-1` there, a closed unpaid ticket of `driver-1` to dispute
 * (the harness signs its tokens as `<role>-1`), and a disputed ticket with its open dispute to decide.
 */
export const SAMPLE_UNPAID_TICKET = 'ticket-dispute-unpaid-sample';
export const SAMPLE_DISPUTED_TICKET = 'ticket-dispute-open-sample';

const ONE_HOUR_MILLISECONDS = 60 * 60 * 1000;

type SampleSeeder = (database: TableAccess) => Promise<void>;

export function seedClosedUnpaidSampleTicket(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedCommitteeAndSite(database);
    await seedClosedTicket(database, clock, SAMPLE_UNPAID_TICKET, 'unpaid');
  };
}

export function seedOpenSampleDispute(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedCommitteeAndSite(database);
    await seedClosedTicket(database, clock, SAMPLE_DISPUTED_TICKET, 'disputed');
    if ((await database.read(DISPUTES_TABLE, SAMPLE_DISPUTED_TICKET)) === undefined) {
      const dispute: DisputeRecord = {
        ticketId: SAMPLE_DISPUTED_TICKET,
        siteId: 'site-1',
        districtId: 'district-1',
        driverRef: 'driver-1',
        reason: 'I stayed twenty minutes, not three hours',
        disputedAt: clock.now().toISOString(),
        state: 'open',
      };
      await database.insert(DISPUTES_TABLE, dispute.ticketId, dispute);
    }
  };
}

async function seedClosedTicket(database: TableAccess, clock: Clock, ticketId: string, paymentStatus: PaymentStatus): Promise<void> {
  const now = clock.now();
  const ticket: Ticket = {
    ticketId,
    siteId: 'site-1',
    driverRef: 'driver-1',
    carRef: `car-${ticketId}`,
    state: 'closed',
    paymentStatus,
    openedAt: new Date(now.getTime() - ONE_HOUR_MILLISECONDS).toISOString(),
    closedAt: now.toISOString(),
    fee: 10,
    assisted: false,
  };
  const seeded = await new TableTicketStore().openIfPossible(database, { requestKey: `disputes-sample-${ticketId}`, ticket, capacity: 10 });
  if (!seeded.ok) {
    throw new Error(`the sample ticket ${ticketId} could not be seeded: ${seeded.error}`);
  }
}
