import type { ScheduledJob } from '../modules/foundation/scheduler';
import type { Payments } from '../modules/money-and-governance/payments/index';
import { refuse, respond } from '../shared/operation-contract';
import { runAudited } from '../http/audited-execution';
import type { UnitOfWorkResourcesFactory } from '../http/unit-of-work-resources';

/** The one write no person triggers: the system asks the provider about every pending attempt (P18, task C5). */
export const SETTLE_PENDING_PAYMENTS_OPERATION = 'payments.settlePendingPayments';

/** How often the job is due; a pending attempt is settled within a minute of the provider's final answer. */
export const SETTLE_PENDING_PAYMENTS_EVERY_MILLISECONDS = 60_000;

export interface PendingPaymentsJob extends ScheduledJob {
  /** One run, for the scheduler and for tests: how many attempts reached a final state. */
  settle(dueAt: Date): Promise<number>;
}

/**
 * Reconciliation as a scheduled job (task C5, Z11): each run is one audited action of the system actor, in one unit of
 * work, so every attempt it settles, every ticket it marks paid, the "ticket paid" events and the one audit entry
 * commit together (Rule E). A run that settles nothing is refused inside the pipeline, so it leaves no entry and no
 * change. The request id names the due moment, so a run can be told apart in the log. The composition root registers
 * the job with the scheduler (ADR-28), which runs it once per due time across every server copy.
 */
export function createPendingPaymentsJob(payments: Payments, resources: UnitOfWorkResourcesFactory): PendingPaymentsJob {
  async function settle(dueAt: Date): Promise<number> {
    let settled = 0;
    const response = await runAudited(
      {
        operationName: SETTLE_PENDING_PAYMENTS_OPERATION,
        actor: { kind: 'system' },
        requestId: `system-settle-pending-payments-${dueAt.getTime()}`,
        input: {},
        redaction: undefined,
        async run({ transaction, events }) {
          settled = await payments.ledgerBoundTo(transaction, events).settlePendingPayments();
          return settled === 0 ? { response: refuse(409, 'nothing to settle') } : { response: respond(200, { settled }) };
        },
      },
      resources,
    );
    if (response.status >= 500) {
      throw new Error(`settling pending payments failed: ${JSON.stringify(response.body)}`);
    }
    return settled;
  }

  return {
    name: SETTLE_PENDING_PAYMENTS_OPERATION,
    nextDueAfter: (after) => new Date(after.getTime() + SETTLE_PENDING_PAYMENTS_EVERY_MILLISECONDS),
    async run(dueAt) {
      await settle(dueAt);
    },
    settle,
  };
}
