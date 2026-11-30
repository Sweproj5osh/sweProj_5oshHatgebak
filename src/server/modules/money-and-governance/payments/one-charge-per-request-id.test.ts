import { afterAll, describe, expect, it } from 'vitest';
import { TEST_ADDRESS, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import type { RequestId } from '../../../shared/request-id';
import { closedTicket, DRIVER, PAY_PATH, setUpPayments } from './testing/payments-test-world';

/**
 * Task C3: one charge per request id. Two pays with one id give one payment row and one call to the provider.
 * Checked at both levels: through the entry point (its stored response answers the repeat) and straight at the
 * ledger (the row the id already created answers the repeat).
 */
const ONE_ID: RequestId = 'request-repeat-0001';

const results: Record<'entry point' | 'ledger', 'PASS' | 'FAIL'> = { 'entry point': 'FAIL', ledger: 'FAIL' };

describe('C3 one charge per request id', () => {
  it('through the entry point: two pays with one id give identical answers, one row and one charge', async () => {
    const { tickets, gateway, application, pay, paymentRows, auditRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));

    const first = await pay(ONE_ID, 'ticket-1');
    const second = await pay(ONE_ID, 'ticket-1');

    expect(first.status).toBe(201);
    expect(second).toEqual(first);
    expect(await paymentRows()).toHaveLength(1);
    expect(gateway.chargeCallCount(ONE_ID)).toBe(1);
    expect(gateway.chargeCallCount()).toBe(1);
    expect(await auditRows()).toHaveLength(1);
    expect(await application.outbox.allEvents()).toHaveLength(1);
    results['entry point'] = 'PASS';
  });

  it('at the ledger itself: a repeat of a committed pay returns the recorded payment without a second charge', async () => {
    const { tickets, gateway, application, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));
    const { database, outbox, payments } = application;

    const firstTransaction = database.begin();
    const first = await payments.ledgerBoundTo(firstTransaction, outbox.publisherBoundTo(firstTransaction)).payInApp(ONE_ID, 'ticket-1', DRIVER);
    await firstTransaction.commit();

    const secondTransaction = database.begin();
    const second = await payments.ledgerBoundTo(secondTransaction, outbox.publisherBoundTo(secondTransaction)).payInApp(ONE_ID, 'ticket-1', DRIVER);
    await secondTransaction.commit();

    expect(first.ok).toBe(true);
    expect(second).toEqual(first);
    expect(await paymentRows()).toHaveLength(1);
    expect(gateway.chargeCallCount(ONE_ID)).toBe(1);
    expect(await outbox.allEvents()).toHaveLength(1);
    results.ledger = 'PASS';
  });

  it("stages the payment row inside the write's unit of work: nothing is committed until the unit of work commits (ADR-13)", async () => {
    const { tickets, application, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));
    const { database, outbox, payments } = application;

    const transaction = database.begin();
    const paid = await payments.ledgerBoundTo(transaction, outbox.publisherBoundTo(transaction)).payInApp(ONE_ID, 'ticket-1', DRIVER);

    expect(paid.ok).toBe(true);
    expect(await paymentRows()).toHaveLength(0);
    await transaction.commit();
    expect(await paymentRows()).toHaveLength(1);
  });

  it('a pay that was rolled back leaves no row, so the same id on retry charges once and lands once', async () => {
    const { tickets, gateway, application, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));
    const { database, outbox, payments } = application;

    const abandoned = database.begin();
    await payments.ledgerBoundTo(abandoned, outbox.publisherBoundTo(abandoned)).payInApp(ONE_ID, 'ticket-1', DRIVER);
    await abandoned.rollback();

    const retry = database.begin();
    const retried = await payments.ledgerBoundTo(retry, outbox.publisherBoundTo(retry)).payInApp(ONE_ID, 'ticket-1', DRIVER);
    await retry.commit();

    expect(retried.ok).toBe(true);
    expect(await paymentRows()).toHaveLength(1);
    expect(gateway.chargeCallCount(ONE_ID)).toBe(2);
    expect(retried.ok && retried.value.providerReference).toBeTruthy();
  });

  it('P19 at the ledger: the same id for another ticket of the same payer is refused, not answered with the earlier payment', async () => {
    const { tickets, gateway, application } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));
    await tickets.seed(closedTicket('ticket-2', 11));
    const { database, outbox, payments } = application;

    const first = database.begin();
    await payments.ledgerBoundTo(first, outbox.publisherBoundTo(first)).payInApp(ONE_ID, 'ticket-1', DRIVER);
    await first.commit();
    const reused = database.begin();
    const refused = await payments.ledgerBoundTo(reused, outbox.publisherBoundTo(reused)).payInApp(ONE_ID, 'ticket-2', DRIVER);
    await reused.rollback();

    expect(refused).toEqual({ ok: false, error: 'request id reused for another ticket or payer' });
    expect(gateway.chargeCallCount()).toBe(1);
  });

  it('P19 through the entry point: another payer reusing the id reaches the ledger (another response key) and is refused with 409', async () => {
    const { tickets, gateway, application, pay, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));
    await tickets.seed({ ...closedTicket('ticket-2', 11), driverRef: 'driver-2' });

    expect((await pay(ONE_ID, 'ticket-1')).status).toBe(201);
    const otherPayer = await application.handle({
      method: 'POST',
      path: PAY_PATH,
      query: {},
      headers: { authorization: `Bearer ${tokenFor('driver', { personId: 'driver-2' })}`, 'x-request-id': ONE_ID },
      address: TEST_ADDRESS,
      body: { ticketId: 'ticket-2' },
    });

    expect(otherPayer.status).toBe(409);
    expect(otherPayer.body).toEqual({ error: 'request id reused for another ticket or payer' });
    expect(await paymentRows()).toHaveLength(1);
    expect(gateway.chargeCallCount()).toBe(1);
  });

  it('two concurrent pays of one ticket under two request ids give one row and one charge: the ticket is locked per attempt', async () => {
    const { tickets, gateway, pay, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 11));

    const [first, second] = await Promise.all([pay('request-race-0001', 'ticket-1'), pay('request-race-0002', 'ticket-1')]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(await paymentRows()).toHaveLength(1);
    expect(gateway.chargeCallCount()).toBe(1);
    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('paid');
  });

  it('a declined attempt releases the ticket, so the driver may try again under a new request id', async () => {
    const { tickets, gateway, pay } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 12));

    expect((await pay('request-declined-0001', 'ticket-1')).status).toBe(402);
    const retried = await pay('request-declined-0002', 'ticket-1');

    expect(retried.status).toBe(402);
    expect(gateway.chargeCallCount()).toBe(2);
  });

  afterAll(() => {
    console.log(`C3 report: entry point ${results['entry point']}; ledger ${results.ledger}`);
  });
});
