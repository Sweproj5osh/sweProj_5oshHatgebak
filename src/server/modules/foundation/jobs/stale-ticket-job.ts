import type { Clock } from '../../../shared/clock';
import type { SiteId } from '../../../shared/identifiers';
import { refuse, respond } from '../../../shared/operation-contract';
import type { SystemActions } from '../../../shared/system-action';
import type { TableAccess } from '../../../shared/unit-of-work';
import { ticketClosedEvent, type Ticket, type TicketDesk, type TicketStore } from '../../parking-and-prices/ticketing/index';
import type { ScheduledJob } from '../scheduler/index';

export const CLOSE_STALE_TICKETS_OPERATION = 'ticketing.closeStaleTickets';

/** A ticket open this long with nobody scanning out is closed by the system (task Z12). Engineering default until the committee rules. */
export const MAXIMUM_STAY_HOURS = 24;

/** The sweep is due once an hour; a stale ticket is closed within the hour it becomes stale. */
export const CLOSE_STALE_TICKETS_EVERY_MILLISECONDS = 60 * 60 * 1000;

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;

export interface StaleTicketJobDependencies {
  /** The committed tables, to find the sites with a stale ticket before any unit of work opens. */
  readonly database: TableAccess;
  readonly tickets: Pick<TicketStore, 'listOpen' | 'findById'>;
  readonly closing: Pick<TicketDesk, 'closeStaleTickets'>;
  readonly systemActions: SystemActions;
  readonly clock: Clock;
}

export interface StaleTicketJob extends ScheduledJob {
  /** One sweep, for the scheduler and for tests: the tickets closed and the ones left open with their reason. */
  sweep(dueAt: Date): Promise<StaleSweepReport>;
}

export interface StaleSweepReport {
  readonly closed: number;
  readonly leftOpen: number;
}

/**
 * Closes every ticket open for MAXIMUM_STAY_HOURS or longer (task Z12, B14) as one audited action of the system actor:
 * ticketing settles each stale ticket at the server's now with the normal capped fee, the "ticket closed" events go to
 * the outbox, and the one audit entry names the sites swept. A run that finds nothing stale leaves no entry.
 */
export function createStaleTicketJob(dependencies: StaleTicketJobDependencies): StaleTicketJob {
  const { database, tickets, closing, systemActions, clock } = dependencies;

  async function sweep(dueAt: Date): Promise<StaleSweepReport> {
    const sites = await sitesWithAStaleTicket();
    if (sites.length === 0) {
      return { closed: 0, leftOpen: 0 };
    }
    let report: StaleSweepReport = { closed: 0, leftOpen: 0 };
    const response = await systemActions.run({
      operationName: CLOSE_STALE_TICKETS_OPERATION,
      requestId: `system-close-stale-tickets-${dueAt.getTime()}`,
      input: { maximumStayHours: MAXIMUM_STAY_HOURS, sites },
      async run(transaction, events) {
        const closedTickets: Ticket[] = [];
        let leftOpen = 0;
        for (const siteId of sites) {
          const swept = await closing.closeStaleTickets(transaction, siteId, MAXIMUM_STAY_HOURS);
          leftOpen += swept.leftOpen.length;
          for (const ticketId of swept.closed) {
            const closed = await tickets.findById(transaction, ticketId);
            if (closed !== undefined) {
              closedTickets.push(closed);
            }
          }
        }
        report = { closed: closedTickets.length, leftOpen };
        if (closedTickets.length === 0) {
          return { response: refuse(409, 'nothing closed') };
        }
        closedTickets.forEach((ticket) => events.publish(ticketClosedEvent(ticket)));
        return { response: respond(200, report), audit: { reason: `${report.closed} stale tickets closed after ${MAXIMUM_STAY_HOURS} hours` } };
      },
    });
    if (response.status >= 500) {
      throw new Error(`closing stale tickets failed: ${JSON.stringify(response.body)}`);
    }
    return report;
  }

  async function sitesWithAStaleTicket(): Promise<readonly SiteId[]> {
    const staleBefore = clock.now().getTime() - MAXIMUM_STAY_HOURS * MILLISECONDS_PER_HOUR;
    const open = await tickets.listOpen(database);
    return [...new Set(open.filter((ticket) => Date.parse(ticket.openedAt) <= staleBefore).map((ticket) => ticket.siteId))];
  }

  return {
    name: CLOSE_STALE_TICKETS_OPERATION,
    nextDueAfter: (after) => new Date(after.getTime() + CLOSE_STALE_TICKETS_EVERY_MILLISECONDS),
    async run(dueAt) {
      await sweep(dueAt);
    },
    sweep,
  };
}
