import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { seedCommitteeAndSite } from '../../money-and-governance/approvals/index';
import { TableTicketStore, type PaymentStatus, type Ticket } from './index';

/**
 * ADR-30, the unpaid-ticket block: a closed ticket with a fee, still unpaid 48 hours (the base case) after it closed,
 * stops its driver and its car from opening a ticket in the app; paying or waiving it lifts the block at once. A
 * resident's ticket with no fee and a disputed ticket never block; an upheld dispute counts from its decision. The
 * attendant's assisted ticket still opens and says what the car owes. The Chair changes the hours by an approved request.
 */
const NOW = new Date('2026-12-10T12:00:00Z');
const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString();

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  await seedCommitteeAndSite(application.database);
  let serial = 0;
  const id = () => `unpaid-block-${String((serial += 1)).padStart(4, '0')}`;
  const store = new TableTicketStore();
  const earlierTicket = async (closedHoursAgo: number, options: { fee?: number; paymentStatus?: PaymentStatus; driverRef?: string; carRef?: string; unpaidSince?: string } = {}) => {
    const ticket: Ticket = {
      ticketId: `ticket-${id()}`,
      siteId: 'site-1',
      driverRef: options.driverRef ?? 'driver-1',
      carRef: options.carRef ?? 'car-a',
      state: 'closed',
      paymentStatus: options.paymentStatus ?? 'unpaid',
      openedAt: hoursAgo(closedHoursAgo + 2),
      closedAt: hoursAgo(closedHoursAgo),
      fee: options.fee ?? 20,
      assisted: false,
      ...(options.unpaidSince === undefined ? {} : { unpaidSince: options.unpaidSince }),
    };
    const added = await store.openIfPossible(application.database, { requestKey: `seed-${ticket.ticketId}`, ticket, capacity: 50 });
    if (!added.ok) throw new Error(`could not seed ${ticket.ticketId}: ${added.error}`);
    return ticket;
  };
  const openAsDriver = async (driver = 'driver-1', carRef = 'car-b') => {
    const request = writeRequest('/tickets', 'driver', id(), { siteId: 'site-1', carRef, entryCode: 'entry-site-1' });
    return application.handle({ ...request, headers: { ...request.headers, authorization: `Bearer ${tokenFor('driver', { personId: driver })}` } });
  };
  const errorOf = (response: { body: unknown }) => (response.body as { error?: string }).error;
  return { application, earlierTicket, openAsDriver, errorOf, id };
}

describe('ADR-30: a ticket unpaid past the block time blocks its driver and its car', () => {
  it('refuses the driver after 48 hours, and not before', async () => {
    const blocked = await setUp();
    await blocked.earlierTicket(49);
    const refused = await blocked.openAsDriver();
    expect([refused.status, blocked.errorOf(refused)]).toEqual([409, 'unpaid parking to pay first']);

    const notYet = await setUp();
    await notYet.earlierTicket(47);
    expect((await notYet.openAsDriver()).status).toBe(201);
  });

  it('blocks the car too: another driver may not open a ticket for a car that owes', async () => {
    const world = await setUp();
    await world.earlierTicket(49, { driverRef: 'driver-7', carRef: 'car-b' });

    expect(world.errorOf(await world.openAsDriver('driver-1', 'car-b'))).toBe('unpaid parking to pay first');
  });

  it('never blocks for a paid, waived, disputed or no-fee ticket', async () => {
    for (const options of [{ paymentStatus: 'paid' as const }, { paymentStatus: 'waived' as const }, { paymentStatus: 'disputed' as const }, { fee: 0 }]) {
      const world = await setUp();
      await world.earlierTicket(100, options);
      expect((await world.openAsDriver()).status).toBe(201);
    }
  });

  it('counts an upheld dispute from its decision, not from the close', async () => {
    const world = await setUp();
    await world.earlierTicket(100, { unpaidSince: hoursAgo(1) });

    expect((await world.openAsDriver()).status).toBe(201);
  });

  it('opens the attendant\'s assisted ticket anyway and says what the car owes', async () => {
    const world = await setUp();
    await world.earlierTicket(49, { carRef: 'car-c' });
    await world.earlierTicket(60, { carRef: 'car-c' });

    const opened = await world.application.handle(
      writeRequest('/assisted-tickets', 'attendant', world.id(), { siteId: 'site-1', carRef: 'car-c', driverRef: 'driver-9', entryCode: 'entry-site-1', photoId: '' }),
    );

    expect(opened.status).toBe(201);
    expect((opened.body as { owedByCar: number }).owedByCar).toBe(40);
  });

  it('the Chair changes the hours by an approved request; a member may not', async () => {
    const world = await setUp();
    await world.earlierTicket(30);
    expect((await world.openAsDriver()).status).toBe(201);

    const byMember = await world.application.handle(writeRequest('/approval-requests', 'member', world.id(), { kind: 'unpaid block hours', hours: 24, reason: 'Too lenient' }));
    expect([byMember.status, world.errorOf(byMember)]).toEqual([403, 'not allowed here']);
    const byChair = await world.application.handle(writeRequest('/approval-requests', 'chair', world.id(), { kind: 'unpaid block hours', hours: 24, reason: 'Committee decision' }));
    expect(byChair.status).toBe(201);
    expect((byChair.body as { approvalRequest: { state: string } }).approvalRequest.state).toBe('approved');

    await world.earlierTicket(30, { carRef: 'car-d', driverRef: 'driver-2' });
    expect(world.errorOf(await world.openAsDriver('driver-2', 'car-e'))).toBe('unpaid parking to pay first');
    const zero = await world.application.handle(writeRequest('/approval-requests', 'chair', world.id(), { kind: 'unpaid block hours', hours: 0, reason: 'No block' }));
    expect([zero.status, world.errorOf(zero)]).toEqual([400, 'hours must be a whole number above zero']);
  });
});
