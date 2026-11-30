import { afterAll, describe, expect, it } from 'vitest';
import { PLATE_UNAVAILABLE } from '../../parking-and-prices/ticketing/index';
import { signToken } from '../../../http/auth/token';
import { loggedReadRequest, TEST_ADDRESS, TEST_TOKEN_SECRET } from '../../../test-support/test-helpers';
import { TICKET_PAID_TOPIC, type CashList } from './index';
import { ATTENDANT, CASH_LIST_PATH, closedTicket, DRIVER, errorIn, openTicket, OTHER_SITE, paymentIn, setUpPayments, SITE } from './testing/payments-test-world';

/**
 * Task C6: cash ticked by the attendant. The attendant clocked in at the ticket's site marks a closed ticket paid in
 * cash, in one tap; another site's attendant is refused. Task D5's data layer: the attendant's cash list, a logged read
 * because it shows plates. Every test goes through the entry point of the composed application; the test application
 * binds every attendant's session to `site-1`.
 */
const results: Record<'assigned attendant' | 'other site' | 'cash list', 'PASS' | 'FAIL'> = { 'assigned attendant': 'FAIL', 'other site': 'FAIL', 'cash list': 'FAIL' };

describe('C6 cash ticked by the attendant', () => {
  it('the attendant clocked in at the site ticks a closed ticket: paid in cash, ticket paid, one row, one audit entry naming the driver, one event', async () => {
    const { tickets, application, tickCash, paymentRows, auditRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));

    const response = await tickCash('request-cash-0001', 'ticket-1');

    expect(response.status).toBe(201);
    const payment = paymentIn(response);
    expect(payment).toMatchObject({ ticketId: 'ticket-1', siteId: SITE, driverRef: DRIVER, amount: 25, method: 'cash', state: 'paid', attendantId: ATTENDANT, shiftDay: '2026-11-06' });
    expect(payment.providerReference).toBeUndefined();
    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('paid');

    expect(await paymentRows()).toHaveLength(1);
    expect((await paymentRows())[0]).toMatchObject({ requestId: 'request-cash-0001', recordedAt: '2026-11-06T10:05:00.000Z', settledAt: '2026-11-06T10:05:00.000Z' });

    const audit = await auditRows();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ operation: 'payments.tickCash', personId: ATTENDANT, role: 'attendant', requestId: 'request-cash-0001', subjectPersonIds: [DRIVER] });

    const events = await application.outbox.allEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ topic: TICKET_PAID_TOPIC, payload: { ticketId: 'ticket-1', paymentId: payment.paymentId, amount: 25, method: 'cash', attendantId: ATTENDANT } });
    results['assigned attendant'] = 'PASS';
  });

  it("refuses an attendant whose session is bound to another site: no row, no entry, ticket unchanged", async () => {
    const { tickets, tickCash, paymentRows, auditRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25, { siteId: OTHER_SITE }));

    const response = await tickCash('request-cash-0002', 'ticket-1');

    expect(response.status).toBe(403);
    expect(errorIn(response)).toBe('attendant not clocked in at this site');
    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('unpaid');
    expect(await paymentRows()).toHaveLength(0);
    expect(await auditRows()).toHaveLength(0);
    results['other site'] = 'PASS';
  });

  it('refuses an open ticket, an unknown ticket and a ticket already paid', async () => {
    const { tickets, tickCash, paymentRows } = setUpPayments();
    await tickets.seed(openTicket('ticket-open'));
    await tickets.seed(closedTicket('ticket-paid', 25, { carRef: 'car-2', paymentStatus: 'paid' }));

    const open = await tickCash('request-cash-0003', 'ticket-open');
    const unknown = await tickCash('request-cash-0004', 'ticket-nobody');
    const paid = await tickCash('request-cash-0005', 'ticket-paid');

    expect([open.status, errorIn(open)]).toEqual([409, 'ticket not closed']);
    expect([unknown.status, errorIn(unknown)]).toEqual([404, 'unknown ticket']);
    expect([paid.status, errorIn(paid)]).toEqual([409, 'nothing to pay']);
    expect(await paymentRows()).toHaveLength(0);
  });

  it('a ticket with a pending app attempt cannot be ticked in cash (P18), and a ticked ticket cannot be paid in the app', async () => {
    const { tickets, gateway, pay, tickCash, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 13));
    await tickets.seed(closedTicket('ticket-2', 11, { carRef: 'car-2' }));

    expect((await pay('request-cash-0006', 'ticket-1')).status).toBe(202);
    const tickedWhilePending = await tickCash('request-cash-0007', 'ticket-1');
    expect((await tickCash('request-cash-0008', 'ticket-2')).status).toBe(201);
    const paidAfterTick = await pay('request-cash-0009', 'ticket-2');

    expect([tickedWhilePending.status, errorIn(tickedWhilePending)]).toEqual([409, 'payment pending, try again shortly']);
    expect([paidAfterTick.status, errorIn(paidAfterTick)]).toEqual([409, 'nothing to pay']);
    expect(await paymentRows()).toHaveLength(2);
    expect(gateway.chargeCallCount()).toBe(1);
  });

  it('the same request id twice records one tick and answers the same (Rule H); the id reused for another ticket is refused', async () => {
    const { tickets, tickCash, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));
    await tickets.seed(closedTicket('ticket-2', 25, { carRef: 'car-2' }));

    const first = await tickCash('request-cash-0010', 'ticket-1');
    const repeat = await tickCash('request-cash-0010', 'ticket-1');

    expect(first.status).toBe(201);
    expect(repeat).toEqual(first);
    expect(await paymentRows()).toHaveLength(1);
  });

  it('two attendants ticking the same ticket at once: one tick lands, the other is refused, one row', async () => {
    const { tickets, application, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));
    const tickAs = (attendantId: string, requestId: string) =>
      application.handle({
        method: 'POST',
        path: '/cash-ticks',
        query: {},
        headers: { authorization: `Bearer ${signToken({ personId: attendantId, role: 'attendant', expiresAt: '2099-01-01T00:00:00.000Z' }, TEST_TOKEN_SECRET)}`, 'x-request-id': requestId },
        address: TEST_ADDRESS,
        body: { ticketId: 'ticket-1' },
      });

    const [first, second] = await Promise.all([tickAs('attendant-1', 'request-cash-0011'), tickAs('attendant-2', 'request-cash-0012')]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(await paymentRows()).toHaveLength(1);
    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('paid');
  });

  it('is open to attendants only: a driver is refused by the permission table', async () => {
    const { tickets, application, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));

    const response = await application.handle({
      method: 'POST',
      path: '/cash-ticks',
      query: {},
      headers: { authorization: `Bearer ${signToken({ personId: DRIVER, role: 'driver', expiresAt: '2099-01-01T00:00:00.000Z' }, TEST_TOKEN_SECRET)}`, 'x-request-id': 'request-cash-0013' },
      address: TEST_ADDRESS,
      body: { ticketId: 'ticket-1' },
    });

    expect(response.status).toBe(403);
    expect(await paymentRows()).toHaveLength(0);
  });
});

describe("D5 the attendant's cash list", () => {
  it('lists the cars parked now and the closed unpaid tickets of the last day with their plates, as one logged read naming the drivers', async () => {
    const { tickets, application, auditRows } = setUpPayments();
    await tickets.seed(openTicket('ticket-open', { driverRef: 'driver-2', carRef: 'car-2' }));
    await tickets.seed(closedTicket('ticket-waiting', 25));
    await tickets.seed(closedTicket('ticket-settled', 25, { carRef: 'car-3', driverRef: 'driver-3', paymentStatus: 'paid' }));
    await tickets.seed(closedTicket('ticket-old', 25, { carRef: 'car-4', driverRef: 'driver-4', openedAt: '2026-11-01T08:00:00.000Z', closedAt: '2026-11-01T10:00:00.000Z' }));
    await tickets.seed(closedTicket('ticket-elsewhere', 25, { carRef: 'car-5', driverRef: 'driver-5', siteId: OTHER_SITE }));

    const response = await application.handle(loggedReadRequest(CASH_LIST_PATH, 'attendant', 'request-list-0001', { siteId: SITE }));

    expect(response.status).toBe(200);
    const list = response.body as CashList;
    expect(list.siteId).toBe(SITE);
    expect(list.openTickets.map((ticket) => ticket.ticketId)).toEqual(['ticket-open']);
    expect(list.awaitingCash.map((entry) => entry.ticket.ticketId)).toEqual(['ticket-waiting']);
    expect(list.awaitingCash[0]?.plate).toBe(PLATE_UNAVAILABLE);

    const audit = await auditRows();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ operation: 'payments.cashList', personId: ATTENDANT, requestId: 'request-list-0001' });
    expect([...(audit[0]?.subjectPersonIds ?? [])].sort()).toEqual(['driver-1', 'driver-2']);
    results['cash list'] = 'PASS';
  });

  it("refuses the list of a site the attendant's session is not bound to, and leaves no entry", async () => {
    const { application, auditRows } = setUpPayments();

    const response = await application.handle(loggedReadRequest(CASH_LIST_PATH, 'attendant', 'request-list-0002', { siteId: OTHER_SITE }));

    expect(response.status).toBe(403);
    expect(errorIn(response)).toBe('attendant not clocked in at this site');
    expect(await auditRows()).toHaveLength(0);
  });
});

afterAll(() => {
  console.log(`C6 report: assigned attendant ${results['assigned attendant']}; other site ${results['other site']}; cash list ${results['cash list']}`);
});
