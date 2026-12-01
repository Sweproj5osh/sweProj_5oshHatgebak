import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import type { Role } from '../../../shared/identifiers';
import type { TableAccess } from '../../../shared/unit-of-work';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { readRequest, TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import { TableTicketStore, type PaymentStatus, type Ticket } from '../../parking-and-prices/ticketing/index';
import { seedCommitteeAndSite } from '../approvals/index';
import { WAIVERS_TABLE, type WaiverRecord } from '../waivers/index';
import type { DisputeRecord } from './index';

/**
 * Disputes (team work plan step 6, the owner's decisions in ADR-30): the driver disputes their own closed unpaid ticket
 * once, with a reason; a member of the ticket's district (or the Chair) waives it or upholds it, with a reason. A waived
 * dispute keeps a waiver record for the monthly review; an upheld one is unpaid again and cannot be disputed again.
 */
const NOW = new Date('2026-12-01T10:00:00Z');
const DRIVER_REASON = 'I stayed twenty minutes, not three hours';

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  const { database } = application;
  await seedCommitteeAndSite(database);
  await createAccountsStores().people.add(database, { personId: 'member-2', role: 'member', status: 'active', erased: false });
  await createAccountsStores().accessFacts.update(database, 'member-2', (facts) => ({ ...facts, memberDistrictId: 'district-2' }));
  await addTicket(database, 'ticket-1');
  const send = (path: string, role: Role, requestId: string, body: Record<string, unknown>, personId = `${role}-1`) => {
    const request = writeRequest(path, role, requestId, body);
    return application.handle({ ...request, headers: { ...request.headers, authorization: `Bearer ${tokenFor(role, { personId })}` } });
  };
  const dispute = (requestId: string, body: Record<string, unknown>, personId?: string) => send('POST /tickets/:ticketId/dispute', 'driver', requestId, body, personId);
  const decide = (requestId: string, body: Record<string, unknown>, role: Role = 'member', personId?: string) =>
    send('POST /tickets/:ticketId/dispute-decision', role, requestId, body, personId);
  const paymentStatusOf = async (ticketId: string) => (await application.moduleDependencies.tickets.findById(database, ticketId))?.paymentStatus;
  const list = async (role: Role, state?: string) =>
    ((await application.handle(readRequest('/committee/disputes', tokenFor(role), state === undefined ? {} : { state }))).body as { disputes: DisputeRecord[] }).disputes;
  return { application, database, dispute, decide, paymentStatusOf, list };
}

/** A closed ticket of driver-1 at site-1 (district 1), unpaid unless told otherwise. */
async function addTicket(database: TableAccess, ticketId: string, paymentStatus: PaymentStatus = 'unpaid'): Promise<void> {
  const ticket: Ticket = {
    ticketId,
    siteId: 'site-1',
    driverRef: 'driver-1',
    carRef: `car-${ticketId}`,
    state: 'closed',
    paymentStatus,
    openedAt: '2026-12-01T06:00:00.000Z',
    closedAt: '2026-12-01T09:00:00.000Z',
    fee: 20,
    assisted: false,
  };
  const added = await new TableTicketStore().openIfPossible(database, { requestKey: `disputes-test-${ticketId}`, ticket, capacity: 10 });
  if (!added.ok) {
    throw new Error(`could not add the test ticket ${ticketId}: ${added.error}`);
  }
}

describe('disputes through the entry point', () => {
  it('the driver disputes; the district member sees it and waives it; the waiver counts in the member\'s record', async () => {
    const world = await setUp();

    const disputed = await world.dispute('request-dispute-0001', { ticketId: 'ticket-1', reason: DRIVER_REASON });
    expect(disputed.status).toBe(201);
    expect(await world.paymentStatusOf('ticket-1')).toBe('disputed');
    expect((await world.list('member')).map((each) => [each.ticketId, each.reason])).toEqual([['ticket-1', DRIVER_REASON]]);

    const decided = await world.decide('request-dispute-0002', { ticketId: 'ticket-1', decision: 'waive', reason: 'The exit scan failed' });
    expect(decided.status).toBe(200);
    expect(await world.paymentStatusOf('ticket-1')).toBe('waived');
    expect(await world.list('member')).toEqual([]);
    expect(await world.database.read<WaiverRecord>(WAIVERS_TABLE, 'ticket-1')).toMatchObject({ waivedBy: 'member-1', reason: 'The exit scan failed', throughDispute: true });

    const seenByDriver = await world.application.handle(readRequest('/tickets/:ticketId/dispute', tokenFor('driver'), { ticketId: 'ticket-1' }));
    expect((seenByDriver.body as { dispute: DisputeRecord }).dispute).toMatchObject({ state: 'waived', decisionReason: 'The exit scan failed', decidedBy: 'member-1' });
  });

  it('upheld: the ticket is unpaid again, and it cannot be disputed a second time', async () => {
    const world = await setUp();
    await world.dispute('request-dispute-0003', { ticketId: 'ticket-1', reason: DRIVER_REASON });

    expect((await world.decide('request-dispute-0004', { ticketId: 'ticket-1', decision: 'uphold', reason: 'The attendant saw the car all afternoon' })).status).toBe(200);
    expect(await world.paymentStatusOf('ticket-1')).toBe('unpaid');
    expect((await world.application.moduleDependencies.tickets.findById(world.database, 'ticket-1'))?.unpaidSince).toBe(NOW.toISOString());
    expect(await world.database.read(WAIVERS_TABLE, 'ticket-1')).toBeUndefined();

    const again = await world.dispute('request-dispute-0005', { ticketId: 'ticket-1', reason: 'Please look again' });
    expect([again.status, (again.body as { error: string }).error]).toEqual([409, 'a ticket is disputed only once']);
  });

  it('refuses another driver\'s ticket, a paid ticket and a dispute without a reason', async () => {
    const world = await setUp();
    await addTicket(world.database, 'ticket-paid', 'paid');

    expect((await world.dispute('request-dispute-0006', { ticketId: 'ticket-1', reason: DRIVER_REASON }, 'driver-2')).status).toBe(403);
    expect((await world.dispute('request-dispute-0007', { ticketId: 'ticket-paid', reason: DRIVER_REASON })).status).toBe(409);
    expect((await world.dispute('request-dispute-0008', { ticketId: 'ticket-1', reason: ' ' })).status).toBe(400);
    expect(await world.paymentStatusOf('ticket-1')).toBe('unpaid');
  });

  it('refuses a member of another district, a decision without a reason or with an unknown answer, and deciding twice', async () => {
    const world = await setUp();
    await world.dispute('request-dispute-0009', { ticketId: 'ticket-1', reason: DRIVER_REASON });

    expect((await world.decide('request-dispute-0010', { ticketId: 'ticket-1', decision: 'waive', reason: 'Fine' }, 'member', 'member-2')).status).toBe(403);
    expect((await world.decide('request-dispute-0011', { ticketId: 'ticket-1', decision: 'waive', reason: '' })).status).toBe(400);
    expect((await world.decide('request-dispute-0012', { ticketId: 'ticket-1', decision: 'maybe', reason: 'Not sure' })).status).toBe(400);
    expect((await world.decide('request-dispute-0013', { ticketId: 'ticket-1', decision: 'uphold', reason: 'Seen all afternoon' }, 'chair')).status).toBe(200);
    expect((await world.decide('request-dispute-0014', { ticketId: 'ticket-1', decision: 'waive', reason: 'Changed my mind' })).status).toBe(409);
    expect((await world.decide('request-dispute-0015', { ticketId: 'ticket-1', decision: 'waive', reason: 'A driver cannot decide' }, 'driver')).status).toBe(403);
  });
});
