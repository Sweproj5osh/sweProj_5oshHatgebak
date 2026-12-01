import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../server/shared/clock';
import { seedInspectorOfZone, seedSamplePlaces } from '../../../server/modules/money-and-governance/cash-custody/sample-rows';
import { closedTicket, openTicket, TicketSeeder } from '../../../server/modules/money-and-governance/payments/testing/payments-test-world';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor } from '../../../server/test-support/test-helpers';
import { answerDroppingHandle } from '../../test-support/answer-dropping-handle';
import { ServerCall, ServerTransportError } from '../server-call';
import { createStaffClient, staffError } from './staff-client';

/**
 * The staff client over the composed application, in process (P12): the attendant's cash list, cash tick, cash due and
 * deposits, and the inspector's confirmation, as the Staff App calls them. The test application binds every attendant's
 * session to `site-1`, which these tests place in `zone-1` with `inspector-1` posted there.
 */
async function setUp() {
  const clock = new FixedClock(new Date('2026-11-06T10:05:00Z'));
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock });
  await seedSamplePlaces(application.database);
  await seedInspectorOfZone(application.database, 'inspector-1', 'zone-1');
  const tickets = new TicketSeeder(application.database);
  let serial = 1;
  const nextRequestId = () => `staff-req-${String(serial++).padStart(4, '0')}`;
  const attendant = createStaffClient(application.handle, tokenFor('attendant'), nextRequestId);
  const inspector = createStaffClient(application.handle, tokenFor('inspector', { personId: 'inspector-1' }), nextRequestId);
  return { application, tickets, attendant, inspector, nextRequestId };
}

describe('Staff App attendant mode through the client', () => {
  it('cash list, cash tick and cash due: the list names the car waiting to pay, one tap ticks it, the shift total follows', async () => {
    const { tickets, attendant } = await setUp();
    await tickets.seed(openTicket('ticket-open', { driverRef: 'driver-2', carRef: 'car-2' }));
    await tickets.seed(closedTicket('ticket-waiting', 25));

    const before = await attendant.cashList('site-1');
    const payment = await attendant.tickCash('ticket-waiting');
    const after = await attendant.cashList('site-1');
    const due = await attendant.cashDue();

    expect(before.openTickets.map((ticket) => ticket.ticketId)).toEqual(['ticket-open']);
    expect(before.awaitingCash.map((entry) => [entry.ticket.ticketId, entry.plate])).toEqual([['ticket-waiting', 'unavailable']]);
    expect(payment).toMatchObject({ ticketId: 'ticket-waiting', amount: 25, method: 'cash', state: 'paid' });
    expect(after.awaitingCash).toEqual([]);
    expect(due).toMatchObject({ siteId: 'site-1', shiftDay: '2026-11-06', total: 25 });
    expect(due.payments.map((entry) => entry.paymentId)).toEqual([payment.paymentId]);
  });

  it('a deposit comes back with its system-issued receipt and shows in the attendant\'s own list and the inspector\'s site list; the inspector confirms it', async () => {
    const { attendant, inspector } = await setUp();

    const deposit = await attendant.recordDeposit(45);
    const own = await attendant.ownDeposits();
    const atSite = await inspector.siteDeposits('site-1');
    const confirmed = await inspector.confirmDeposit(deposit.depositId);

    expect(deposit).toMatchObject({ siteId: 'site-1', shiftDay: '2026-11-06', amount: 45, state: 'recorded', receiptNumber: 'DEP-20261106-site-1-001' });
    expect(deposit.receiptText).toContain('Amount: 45 EGP');
    expect(own.map((entry) => entry.depositId)).toEqual([deposit.depositId]);
    expect(atSite.map((entry) => entry.depositId)).toEqual([deposit.depositId]);
    expect(confirmed).toMatchObject({ depositId: deposit.depositId, state: 'confirmed' });
  });

  it('a walk-in car by plate gives the two references an assisted ticket takes; the plate never comes back', async () => {
    const { attendant } = await setUp();

    const car = await attendant.walkInCar('ABC 123');
    const again = await attendant.walkInCar('ABC 123');

    expect(car.carRef).not.toBe('');
    expect(car.driverRef).not.toBe('');
    expect(again).toEqual(car);
    expect(JSON.stringify(car)).not.toContain('ABC');
  });

  it('a lost answer keeps the request id, so the retry ticks the same ticket once; a refusal is shown as the server said it', async () => {
    const { application, tickets, nextRequestId } = await setUp();
    await tickets.seed(closedTicket('ticket-waiting', 25));
    const seen: string[] = [];
    const dropping = answerDroppingHandle(async (request) => {
      const requestId = request.headers['x-request-id'];
      if (requestId !== undefined && request.path === '/cash-ticks') seen.push(requestId);
      return application.handle(request);
    }, { remaining: 1 });
    const attendant = createStaffClient(dropping, tokenFor('attendant'), nextRequestId);

    const lost = await attendant.tickCash('ticket-waiting').catch((error: unknown) => error);
    const retried = await attendant.tickCash('ticket-waiting');
    const refused = await attendant.tickCash('ticket-nobody').catch((error: unknown) => error);

    expect(lost).toBeInstanceOf(ServerTransportError);
    expect(staffError(lost)).toContain('Connection lost');
    expect(retried.ticketId).toBe('ticket-waiting');
    expect(seen).toHaveLength(3);
    expect(seen[1]).toBe(seen[0]);
    expect(seen[2]).not.toBe(seen[0]);
    expect(staffError(refused)).toBe('unknown ticket');
    expect(await application.database.list('payments.payments')).toHaveLength(1);
  });

  it('a route the server does not have yet reads as unavailable, not as a fault', async () => {
    const { application, nextRequestId } = await setUp();
    // The complaints route this test first called exists now (ADR-32), so a route no server has stands in for it.
    const missing = new ServerCall({ handle: application.handle, token: () => tokenFor('attendant') });

    const error = await missing.write('/no-such-route', nextRequestId(), {}).catch((thrown: unknown) => thrown);

    expect(staffError(error)).toBe('This action is unavailable on the server.');
  });

  it('a complaint the server refuses shows the server\'s own word: an attendant has nobody below them', async () => {
    const { attendant } = await setUp();

    const error = await attendant.fileComplaint('inspector-1', 'Rude at the gate').catch((thrown: unknown) => thrown);

    expect(staffError(error)).toBe('cannot complain upward');
  });
});
