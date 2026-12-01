import type { Clock } from '../../../shared/clock';
import { refuse, respond } from '../../../shared/operation-contract';
import type { SystemActions } from '../../../shared/system-action';
import type { TicketStore } from '../../parking-and-prices/ticketing/index';
import type { ScheduledJob } from '../scheduler/index';

export const CUT_TICKET_LINKS_OPERATION = 'ticketing.cutDriverLinks';

/** A closed ticket keeps its link to the driver this long, then the link is cut (task Z13, Law 151 of 2020). */
export const TICKET_LINK_RETENTION_MONTHS = 12;

/** Retention runs once a day; a link is cut within a day of its twelfth month. */
export const RETENTION_EVERY_MILLISECONDS = 24 * 60 * 60 * 1000;

export interface RetentionJobDependencies {
  readonly tickets: Pick<TicketStore, 'cutDriverLinksClosedBefore'>;
  readonly systemActions: SystemActions;
  readonly clock: Clock;
}

export interface RetentionJob extends ScheduledJob {
  /** One run, for the scheduler and for tests: how many ticket links were cut. */
  cutLinks(dueAt: Date): Promise<number>;
}

/**
 * Cuts the ticket-to-person link of every ticket closed TICKET_LINK_RETENTION_MONTHS ago or earlier (task Z13), as one
 * audited action of the system actor; the ticket, its fee and its times stay whole, but nothing resolves to a person
 * any more. A run that finds nothing to cut leaves no entry. The assistant's conversation history has its own
 * 90-day purge in the assistant service's database (task D19), outside this system.
 */
export function createRetentionJob(dependencies: RetentionJobDependencies): RetentionJob {
  const { tickets, systemActions, clock } = dependencies;

  async function cutLinks(dueAt: Date): Promise<number> {
    const before = monthsBefore(clock.now(), TICKET_LINK_RETENTION_MONTHS);
    let cut = 0;
    const response = await systemActions.run({
      operationName: CUT_TICKET_LINKS_OPERATION,
      requestId: `system-cut-ticket-links-${dueAt.getTime()}`,
      input: { retentionMonths: TICKET_LINK_RETENTION_MONTHS, closedBefore: before.toISOString() },
      async run(transaction) {
        const changed = await tickets.cutDriverLinksClosedBefore(transaction, before);
        cut = changed.length;
        if (cut === 0) {
          return { response: refuse(409, 'nothing to cut') };
        }
        return { response: respond(200, { cut }), audit: { reason: `${cut} ticket links cut after ${TICKET_LINK_RETENTION_MONTHS} months` } };
      },
    });
    if (response.status >= 500) {
      throw new Error(`cutting ticket links failed: ${JSON.stringify(response.body)}`);
    }
    return cut;
  }

  return {
    name: CUT_TICKET_LINKS_OPERATION,
    nextDueAfter: (after) => new Date(after.getTime() + RETENTION_EVERY_MILLISECONDS),
    async run(dueAt) {
      await cutLinks(dueAt);
    },
    cutLinks,
  };
}

/** The same wall-clock moment the given number of months earlier, in UTC; a shorter month clamps to its last day. */
export function monthsBefore(moment: Date, months: number): Date {
  const earlier = new Date(moment.getTime());
  const dayOfMonth = earlier.getUTCDate();
  earlier.setUTCDate(1);
  earlier.setUTCMonth(earlier.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(earlier.getUTCFullYear(), earlier.getUTCMonth() + 1, 0)).getUTCDate();
  earlier.setUTCDate(Math.min(dayOfMonth, lastDay));
  return earlier;
}
