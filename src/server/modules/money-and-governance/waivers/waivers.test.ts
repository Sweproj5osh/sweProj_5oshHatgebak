import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import type { Role } from '../../../shared/identifiers';
import type { TableAccess } from '../../../shared/unit-of-work';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { readRequest, TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import { TableTicketStore, type PaymentStatus, type Ticket } from '../../parking-and-prices/ticketing/index';
import { SAMPLE_WAIVER_TICKET, type WaiverReview } from './index';
import { seedClosedUnpaidTicketInDistrictOne } from './sample-rows';

/**
 * Waivers (task C15, team work plan step 5): a member of the ticket's district, or the Chair, waives a closed unpaid or
 * disputed ticket with a reason; the reason is on the one audit entry; paid, open and unknown tickets are refused, and
 * so is a member of another district, a driver and an attendant.
 */
const NOW = new Date('2026-12-01T10:00:00Z');
const REASON = 'Road blocked by works all afternoon';

async function setUp() {
  const clock = new FixedClock(NOW);
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock });
  await seedClosedUnpaidTicketInDistrictOne(clock)(application.database);
  await createAccountsStores().people.add(application.database, { personId: 'member-2', role: 'member', status: 'active', erased: false });
  await createAccountsStores().accessFacts.update(application.database, 'member-2', (facts) => ({ ...facts, memberDistrictId: 'district-2' }));
  const waive = (role: Role, requestId: string, body: Record<string, unknown>, personId?: string) => {
    const request = writeRequest('POST /tickets/:ticketId/waiver', role, requestId, body);
    return personId === undefined ? application.handle(request) : application.handle(withPerson(request, role, personId));
  };
  const ticket = async (ticketId: string) => application.moduleDependencies.tickets.findById(application.database, ticketId);
  const auditRows = () => application.audit.readByScope({ personId: 'chair-1', role: 'chair' });
  return { application, waive, ticket, auditRows };
}

function withPerson(request: ReturnType<typeof writeRequest>, role: Role, personId: string): ReturnType<typeof writeRequest> {
  return { ...request, headers: { ...request.headers, authorization: `Bearer ${tokenFor(role, { personId })}` } };
}

/** Adds a ticket at site-1 through Ticketing's own store: closed with a fee unless `open`, unpaid unless told otherwise. */
async function addTicket(database: TableAccess, ticketId: string, options: { readonly paymentStatus?: PaymentStatus; readonly open?: boolean } = {}): Promise<void> {
  const base = { ticketId, siteId: 'site-1', driverRef: 'driver-1', carRef: `car-${ticketId}`, openedAt: '2026-12-01T08:00:00.000Z', assisted: false };
  const paymentStatus = options.paymentStatus ?? 'unpaid';
  const ticket: Ticket =
    options.open === true
      ? { ...base, state: 'open', paymentStatus }
      : { ...base, state: 'closed', paymentStatus, closedAt: '2026-12-01T09:00:00.000Z', fee: 10 };
  const added = await new TableTicketStore().openIfPossible(database, { requestKey: `waivers-test-${ticketId}`, ticket, capacity: 10 });
  if (!added.ok) {
    throw new Error(`could not add the test ticket ${ticketId}: ${added.error}`);
  }
}

describe('waivers through the entry point', () => {
  it('a member of the district waives an unpaid ticket; the reason and the district are on the one audit entry', async () => {
    const world = await setUp();

    const response = await world.waive('member', 'request-waive-0001', { ticketId: SAMPLE_WAIVER_TICKET, reason: REASON });

    expect(response.status).toBe(200);
    expect((await world.ticket(SAMPLE_WAIVER_TICKET))?.paymentStatus).toBe('waived');
    const rows = await world.auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ operation: 'waivers.waiveTicket', personId: 'member-1', reason: REASON, districtId: 'district-1' });
  });

  it('the Chair waives a disputed ticket', async () => {
    const world = await setUp();
    await addTicket(world.application.database, 'ticket-disputed', { paymentStatus: 'disputed' });

    expect((await world.waive('chair', 'request-waive-0002', { ticketId: 'ticket-disputed', reason: REASON })).status).toBe(200);
    expect((await world.ticket('ticket-disputed'))?.paymentStatus).toBe('waived');
  });

  it('refuses a waiver without a reason, and writes nothing', async () => {
    const world = await setUp();

    expect((await world.waive('member', 'request-waive-0003', { ticketId: SAMPLE_WAIVER_TICKET, reason: '  ' })).status).toBe(400);
    expect((await world.ticket(SAMPLE_WAIVER_TICKET))?.paymentStatus).toBe('unpaid');
    expect(await world.auditRows()).toEqual([]);
  });

  it('refuses a paid ticket, an open ticket and an unknown ticket', async () => {
    const world = await setUp();
    await addTicket(world.application.database, 'ticket-paid', { paymentStatus: 'paid' });
    await addTicket(world.application.database, 'ticket-open', { open: true });

    const paid = await world.waive('member', 'request-waive-0004', { ticketId: 'ticket-paid', reason: REASON });
    const open = await world.waive('member', 'request-waive-0005', { ticketId: 'ticket-open', reason: REASON });
    const unknown = await world.waive('member', 'request-waive-0006', { ticketId: 'ticket-nobody-opened', reason: REASON });

    expect([paid.status, (paid.body as { error: string }).error]).toEqual([409, 'status change not allowed']);
    expect([open.status, (open.body as { error: string }).error]).toEqual([409, 'ticket not closed']);
    expect(unknown.status).toBe(404);
    expect((await world.ticket('ticket-paid'))?.paymentStatus).toBe('paid');
    expect(await world.auditRows()).toEqual([]);
  });

  it('flags a member who waives more than 7 tickets in a month for the Chair, with each reason (ADR-30)', async () => {
    const world = await setUp();
    for (let number = 1; number <= 8; number += 1) {
      await addTicket(world.application.database, `ticket-review-${number}`);
    }
    for (let number = 1; number <= 7; number += 1) {
      expect((await world.waive('member', `request-review-000${number}`, { ticketId: `ticket-review-${number}`, reason: `Reason ${number}` })).status).toBe(200);
    }
    const reviews = async (role: Role, month?: string) =>
      world.application.handle(readRequest('/committee/waiver-reviews', tokenFor(role), month === undefined ? {} : { month }));

    expect(((await reviews('chair')).body as { reviews: WaiverReview[] }).reviews).toEqual([]);
    expect((await world.waive('member', 'request-review-0008', { ticketId: 'ticket-review-8', reason: 'Reason 8' })).status).toBe(200);

    const flagged = (await reviews('chair')).body as { month: string; threshold: number; reviews: WaiverReview[] };
    expect(flagged).toMatchObject({ month: '2026-12', threshold: 7 });
    expect(flagged.reviews).toHaveLength(1);
    expect(flagged.reviews[0]).toMatchObject({ memberId: 'member-1', waiverCount: 8 });
    expect(flagged.reviews[0]?.waivers.map((waiver) => waiver.reason)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((number) => `Reason ${number}`));
    expect(((await reviews('chair', '2026-11')).body as { reviews: WaiverReview[] }).reviews).toEqual([]);
    expect((await reviews('member')).status).toBe(403);
  });

  it('refuses a member of another district, a driver and an attendant', async () => {
    const world = await setUp();

    expect((await world.waive('member', 'request-waive-0007', { ticketId: SAMPLE_WAIVER_TICKET, reason: REASON }, 'member-2')).status).toBe(403);
    expect((await world.waive('driver', 'request-waive-0008', { ticketId: SAMPLE_WAIVER_TICKET, reason: REASON })).status).toBe(403);
    expect((await world.waive('attendant', 'request-waive-0009', { ticketId: SAMPLE_WAIVER_TICKET, reason: REASON })).status).toBe(403);
    expect((await world.ticket(SAMPLE_WAIVER_TICKET))?.paymentStatus).toBe('unpaid');
  });
});
