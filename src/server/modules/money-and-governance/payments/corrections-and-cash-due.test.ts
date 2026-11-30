import { afterAll, describe, expect, it } from 'vitest';
import { readRequest, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import type { CashDue } from './index';
import { ATTENDANT, CASH_DUE_PATH, closedTicket, CORRECTIONS_PATH, DRIVER, errorIn, paymentIn, setUpPayments, SITE, TEST_START_SHIFT_DAY } from './testing/payments-test-world';

/**
 * Task C7: corrections. A correction is a new row with a mandatory reason; a payment row is never edited, and the sum
 * reflects both rows. Task C8: cash due per shift. The cash one attendant ticked at one site on one Cairo day, corrections
 * included, derived from the rows on every read. Task C16's inputs: the sums the money check reads per site and period.
 */
const results: Record<'correction' | 'cash due', 'PASS' | 'FAIL'> = { correction: 'FAIL', 'cash due': 'FAIL' };

describe('C7 corrections', () => {
  it('a member adds -5 with a reason: two rows, the sum reflects both, the reason is on the audit entry, the payment row is unchanged', async () => {
    const { tickets, application, tickCash, paymentRows, auditRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));
    const tick = paymentIn(await tickCash('request-correct-0001', 'ticket-1'));

    const response = await application.handle(
      writeRequest(CORRECTIONS_PATH, 'member', 'request-correct-0002', { paymentId: tick.paymentId, amount: -5, reason: 'The attendant ticked 5 pounds too much' }),
    );

    expect(response.status).toBe(201);
    const correction = paymentIn(response);
    expect(correction).toMatchObject({
      ticketId: 'ticket-1',
      siteId: SITE,
      driverRef: DRIVER,
      amount: -5,
      method: 'correction',
      state: 'paid',
      reason: 'The attendant ticked 5 pounds too much',
      correctsPaymentId: tick.paymentId,
      attendantId: ATTENDANT,
      shiftDay: TEST_START_SHIFT_DAY,
    });

    const rows = await paymentRows();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.paymentId === tick.paymentId)).toMatchObject({ amount: 25, method: 'cash' });
    expect(rows.reduce((total, row) => total + row.amount, 0)).toBe(20);

    const audit = await auditRows();
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({ operation: 'payments.addCorrection', personId: 'member-1', reason: 'The attendant ticked 5 pounds too much', subjectPersonIds: [DRIVER] });
    results.correction = 'PASS';
  });

  it('refuses a correction without a reason, with a zero or fractional amount, of an unknown payment, and of a correction', async () => {
    const { tickets, application, tickCash, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));
    const tick = paymentIn(await tickCash('request-correct-0003', 'ticket-1'));
    const correct = (requestId: string, body: Record<string, unknown>) => application.handle(writeRequest(CORRECTIONS_PATH, 'chair', requestId, body));

    const noReason = await correct('request-correct-0004', { paymentId: tick.paymentId, amount: -5, reason: '   ' });
    const zero = await correct('request-correct-0005', { paymentId: tick.paymentId, amount: 0, reason: 'Nothing changes' });
    const fractional = await correct('request-correct-0006', { paymentId: tick.paymentId, amount: 2.5, reason: 'Half pounds do not exist' });
    const unknown = await correct('request-correct-0007', { paymentId: 'payment-nobody', amount: -5, reason: 'No such payment' });
    const first = paymentIn(await correct('request-correct-0008', { paymentId: tick.paymentId, amount: -5, reason: 'Overcharged' }));
    const ofCorrection = await correct('request-correct-0009', { paymentId: first.paymentId, amount: 1, reason: 'Correcting a correction' });

    expect([noReason.status, errorIn(noReason)]).toEqual([400, 'reason required']);
    expect([zero.status, errorIn(zero)]).toEqual([400, 'correction must be a whole number of pounds other than zero']);
    expect([fractional.status, errorIn(fractional)]).toEqual([400, 'correction must be a whole number of pounds other than zero']);
    expect([unknown.status, errorIn(unknown)]).toEqual([404, 'unknown payment']);
    expect([ofCorrection.status, errorIn(ofCorrection)]).toEqual([409, 'only a paid payment can be corrected']);
    expect(await paymentRows()).toHaveLength(2);
  });

  it('refuses a correction of a pending attempt, is repeatable under one request id, and is closed to drivers and attendants', async () => {
    const { tickets, application, pay, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 13));
    await tickets.seed(closedTicket('ticket-2', 11, { carRef: 'car-2' }));
    const pending = paymentIn(await pay('request-correct-0010', 'ticket-1'));
    const paid = paymentIn(await pay('request-correct-0011', 'ticket-2'));

    const ofPending = await application.handle(writeRequest(CORRECTIONS_PATH, 'chair', 'request-correct-0012', { paymentId: pending.paymentId, amount: -1, reason: 'Not yet paid' }));
    const first = await application.handle(writeRequest(CORRECTIONS_PATH, 'chair', 'request-correct-0013', { paymentId: paid.paymentId, amount: -1, reason: 'Rounding' }));
    const repeat = await application.handle(writeRequest(CORRECTIONS_PATH, 'chair', 'request-correct-0013', { paymentId: paid.paymentId, amount: -1, reason: 'Rounding' }));
    const byDriver = await application.handle({
      ...writeRequest(CORRECTIONS_PATH, 'driver', 'request-correct-0014', { paymentId: paid.paymentId, amount: -1, reason: 'Please' }),
      headers: { authorization: `Bearer ${tokenFor('driver')}`, 'x-request-id': 'request-correct-0014' },
    });

    expect([ofPending.status, errorIn(ofPending)]).toEqual([409, 'only a paid payment can be corrected']);
    expect(first.status).toBe(201);
    expect(repeat).toEqual(first);
    expect(byDriver.status).toBe(403);
    expect(await paymentRows()).toHaveLength(3);
  });
});

describe('C8 cash due per shift', () => {
  it("three ticks give the sum, corrections included; another day's tick and another attendant's tick are left out", async () => {
    const { tickets, clock, application, tickCash, paymentRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));
    await tickets.seed(closedTicket('ticket-2', 10, { carRef: 'car-2' }));
    await tickets.seed(closedTicket('ticket-3', 15, { carRef: 'car-3' }));
    await tickets.seed(closedTicket('ticket-4', 40, { carRef: 'car-4' }));
    const first = paymentIn(await tickCash('request-due-0001', 'ticket-1'));
    await tickCash('request-due-0002', 'ticket-2');
    await tickCash('request-due-0003', 'ticket-3');
    await application.handle(writeRequest(CORRECTIONS_PATH, 'member', 'request-due-0004', { paymentId: first.paymentId, amount: -5, reason: 'Overcharged' }));
    clock.advanceByMilliseconds(24 * 60 * 60 * 1000);
    await tickCash('request-due-0005', 'ticket-4');

    const today = await application.handle(readRequest(CASH_DUE_PATH, tokenFor('attendant'), { shiftDay: TEST_START_SHIFT_DAY }));
    const nextDay = await application.handle(readRequest(CASH_DUE_PATH, tokenFor('attendant')));
    const anotherAttendant = await application.handle(readRequest(CASH_DUE_PATH, tokenFor('attendant', { personId: 'attendant-2' }), { shiftDay: TEST_START_SHIFT_DAY }));

    expect(today.status).toBe(200);
    const due = today.body as CashDue;
    expect(due).toMatchObject({ attendantId: ATTENDANT, siteId: SITE, shiftDay: TEST_START_SHIFT_DAY, total: 45 });
    expect(due.payments.map((payment) => payment.amount)).toEqual([25, 10, 15, -5]);
    expect((nextDay.body as CashDue).total).toBe(40);
    expect((anotherAttendant.body as CashDue).total).toBe(0);
    expect(await paymentRows()).toHaveLength(5);
    results['cash due'] = 'PASS';
  });

  it('refuses a malformed shift day', async () => {
    const { application } = setUpPayments();

    const response = await application.handle(readRequest(CASH_DUE_PATH, tokenFor('attendant'), { shiftDay: 'yesterday' }));

    expect(response.status).toBe(400);
  });

  it('C16 inputs: the sums per site and period the money check reads, corrections counted under the payment they correct', async () => {
    const { tickets, application, pay, tickCash } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 25));
    await tickets.seed(closedTicket('ticket-2', 11, { carRef: 'car-2' }));
    await tickets.seed(closedTicket('ticket-3', 31, { carRef: 'car-3', siteId: 'site-9', driverRef: 'driver-9' }));
    const tick = paymentIn(await tickCash('request-sum-0001', 'ticket-1'));
    const app = paymentIn(await pay('request-sum-0002', 'ticket-2'));
    await application.handle(writeRequest(CORRECTIONS_PATH, 'member', 'request-sum-0003', { paymentId: tick.paymentId, amount: -5, reason: 'Overcharged' }));
    await application.handle(writeRequest(CORRECTIONS_PATH, 'member', 'request-sum-0004', { paymentId: app.paymentId, amount: 2, reason: 'Undercharged' }));
    const reads = application.payments.readsOver(application.database);
    const from = new Date('2026-11-06T00:00:00Z');
    const to = new Date('2026-11-07T00:00:00Z');

    expect(await reads.cashTickedBetween(SITE, from, to)).toBe(20);
    expect(await reads.paidInAppBetween(SITE, from, to)).toBe(13);
    expect(await reads.cashTickedBetween(SITE, to, new Date('2026-11-08T00:00:00Z'))).toBe(0);
    expect(await reads.cashTickedBetween('site-9', from, to)).toBe(0);
    expect((await reads.paymentsForTicket('ticket-1')).map((payment) => payment.method)).toEqual(['cash', 'correction']);
  });
});

afterAll(() => {
  console.log(`C7 report: correction ${results.correction}`);
  console.log(`C8 report: cash due per shift ${results['cash due']}`);
});
