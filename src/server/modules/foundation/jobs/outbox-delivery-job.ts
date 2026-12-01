import type { OutboxDeliveryJob } from '../../../shared/events/outbox-delivery-job';
import type { ScheduledJob } from '../scheduler/index';

export const DELIVER_OUTBOX_JOB = 'outbox.deliver';

/** Undelivered events reach their subscribers within this long of their commit. */
export const DELIVER_OUTBOX_EVERY_MILLISECONDS = 60_000;

/**
 * The outbox delivery as a scheduled job (ADR-07, task Z7): every minute, each undelivered event is handed to every
 * subscriber. A subscriber that throws leaves its event for the next run and never fails the action that published
 * it, because that action committed long before (task Z14). Delivery leaves no audit entry: it is not an action.
 */
export function createOutboxDeliveryJob(delivery: OutboxDeliveryJob): ScheduledJob {
  return {
    name: DELIVER_OUTBOX_JOB,
    nextDueAfter: (after) => new Date(after.getTime() + DELIVER_OUTBOX_EVERY_MILLISECONDS),
    async run() {
      await delivery.run();
    },
  };
}
