import { afterAll, describe, expect, it } from 'vitest';
import { SETTLE_PENDING_PAYMENTS_EVERY_MILLISECONDS, SETTLE_PENDING_PAYMENTS_OPERATION, type PendingPaymentsJob } from '../../../composition/pending-payments-job';
import { TICKET_PAID_TOPIC } from './index';
import { closedTicket, paymentIn, setUpPayments } from './testing/payments-test-world';

/**
 * Task C5: pending behaviour. A pending attempt is recorded (C2) and settled later by polling the provider: the job the
 * composition root builds runs the reconciliation as one audited action of the system, so the settled attempts, the
 * tickets marked paid, the events and the one audit entry commit together.
 */
let pendingSettledPerRun = Number.NaN;

function theJob(application: { jobs: readonly unknown[] }): PendingPaymentsJob {
  const job = application.jobs.find((candidate) => (candidate as PendingPaymentsJob).name === SETTLE_PENDING_PAYMENTS_OPERATION);
  if (job === undefined) {
    throw new Error('the composed application has no pending-payments job');
  }
  return job as PendingPaymentsJob;
}

describe('C5 pending payments settled by the scheduled job', () => {
  it('amount 13 → pending; the fake switches to paid; the job runs → ticket paid, attempt paid, one system audit entry, one event', async () => {
    const { tickets, gateway, application, pay, paymentRows, auditRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 13));
    await tickets.seed(closedTicket('ticket-2', 23, { carRef: 'car-2' }));
    const first = paymentIn(await pay('request-pending-0001', 'ticket-1'));
    const second = paymentIn(await pay('request-pending-0002', 'ticket-2'));
    expect([first.state, second.state]).toEqual(['pending', 'pending']);
    gateway.settle(first.providerReference ?? '', 'paid');
    gateway.settle(second.providerReference ?? '', 'paid');

    const settled = await theJob(application).settle(new Date('2026-11-06T10:06:00Z'));

    expect(settled).toBe(2);
    pendingSettledPerRun = settled;
    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('paid');
    expect((await tickets.statusOf('ticket-2')).paymentStatus).toBe('paid');
    expect((await paymentRows()).map((row) => row.state)).toEqual(['paid', 'paid']);

    const audit = await auditRows();
    expect(audit).toHaveLength(3);
    expect(audit[2]).toMatchObject({
      operation: SETTLE_PENDING_PAYMENTS_OPERATION,
      actorKind: 'system',
      requestId: `system-settle-pending-payments-${Date.parse('2026-11-06T10:06:00Z')}`,
    });
    expect((await application.outbox.allEvents()).map((event) => event.topic)).toEqual([TICKET_PAID_TOPIC, TICKET_PAID_TOPIC]);
  });

  it('a run with nothing to settle changes nothing and leaves no audit entry', async () => {
    const { tickets, application, pay, auditRows } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 13));
    await pay('request-pending-0003', 'ticket-1');

    const settled = await theJob(application).settle(new Date('2026-11-06T10:06:00Z'));

    expect(settled).toBe(0);
    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('unpaid');
    expect(await auditRows()).toHaveLength(1);
  });

  it('is due again one minute after each run, and run() settles the same way as settle()', async () => {
    const { tickets, gateway, application, pay } = setUpPayments();
    await tickets.seed(closedTicket('ticket-1', 13));
    const pending = paymentIn(await pay('request-pending-0004', 'ticket-1'));
    gateway.settle(pending.providerReference ?? '', 'declined');
    const job = theJob(application);

    expect(job.nextDueAfter(new Date('2026-11-06T10:05:00Z'))).toEqual(new Date(Date.parse('2026-11-06T10:05:00Z') + SETTLE_PENDING_PAYMENTS_EVERY_MILLISECONDS));
    await job.run(new Date('2026-11-06T10:06:00Z'));

    expect((await tickets.statusOf('ticket-1')).paymentStatus).toBe('unpaid');
    expect((await application.database.list<{ state: string }>('payments.payments'))[0]?.state).toBe('failed');
  });
});

afterAll(() => {
  console.log(`C5 report: pending settled per run ${pendingSettledPerRun}`);
});
