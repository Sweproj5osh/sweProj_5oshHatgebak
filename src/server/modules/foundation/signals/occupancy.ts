import type { Clock } from '../../../shared/clock';
import type { SiteId } from '../../../shared/identifiers';
import { respond, type ReadOperation } from '../../../shared/operation-contract';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { TicketingSites, TicketStore } from '../../parking-and-prices/ticketing/index';
import type { ScheduledJob } from '../scheduler/index';

export const OCCUPANCY_SNAPSHOT_JOB = 'occupancy.snapshot';
export const OCCUPANCY_SNAPSHOTS_TABLE = 'foundation_occupancy_snapshots';

/** One snapshot per site per hour, on the hour. */
export const OCCUPANCY_SNAPSHOT_EVERY_MILLISECONDS = 60 * 60 * 1000;

/** How many hourly snapshots the read answers when the query names no count. */
export const DEFAULT_OCCUPANCY_HOURS = 24;
const MAXIMUM_OCCUPANCY_HOURS = 24 * 31;

/**
 * Derived data for the dashboard (Rule G: never the truth, the tickets are): how many tickets were open at a site at
 * the top of an hour, against its capacity then. A site with no open ticket at that hour has no row; the read answers
 * zero for it. A measurement, not an action: it carries no audit entry (P7).
 */
export interface OccupancySnapshot {
  readonly siteId: SiteId;
  /** The hour the snapshot describes, as an ISO instant on the hour. */
  readonly hour: string;
  readonly openTickets: number;
  readonly capacity: number;
}

export interface OccupancyJobDependencies {
  /** The committed tables: snapshots are read and written outside any unit of work. */
  readonly database: TableAccess;
  readonly tickets: Pick<TicketStore, 'listOpen'>;
  readonly sites: Pick<TicketingSites, 'capacityOf'>;
  readonly clock: Clock;
}

export interface OccupancySnapshotJob extends ScheduledJob {
  /** One run, for the scheduler and for tests: the snapshots written for the hour of `dueAt`. */
  snapshot(dueAt: Date): Promise<readonly OccupancySnapshot[]>;
}

export function createOccupancySnapshotJob(dependencies: OccupancyJobDependencies): OccupancySnapshotJob {
  const { database, tickets, sites } = dependencies;

  async function snapshot(dueAt: Date): Promise<readonly OccupancySnapshot[]> {
    const hour = startOfHour(dueAt).toISOString();
    const openBySite = countBySite(await tickets.listOpen(database));
    const written: OccupancySnapshot[] = [];
    for (const [siteId, openTickets] of openBySite) {
      const row: OccupancySnapshot = { siteId, hour, openTickets, capacity: (await sites.capacityOf(siteId)) ?? 0 };
      if (await writeOnce(database, row)) {
        written.push(row);
      }
    }
    return written;
  }

  return {
    name: OCCUPANCY_SNAPSHOT_JOB,
    nextDueAfter: (after) => new Date(startOfHour(after).getTime() + OCCUPANCY_SNAPSHOT_EVERY_MILLISECONDS),
    async run(dueAt) {
      await snapshot(dueAt);
    },
    snapshot,
  };
}

/** The read: the last hours of one site, newest first. GET /sites/:siteId/occupancy?hours=24, for someone with scope over the site. */
export function readOccupancy(): ReadOperation {
  return {
    kind: 'read',
    name: 'signals.occupancy',
    method: 'GET',
    path: '/sites/:siteId/occupancy',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const siteId = query['siteId'] ?? '';
      const hours = hoursAsked(query['hours']);
      const snapshots = (await database.list<OccupancySnapshot>(OCCUPANCY_SNAPSHOTS_TABLE))
        .filter((row) => row.siteId === siteId)
        .sort((a, b) => b.hour.localeCompare(a.hour))
        .slice(0, hours);
      return { response: respond(200, { siteId, hours, snapshots }) };
    },
  };
}

function hoursAsked(raw: string | undefined): number {
  const asked = raw === undefined ? DEFAULT_OCCUPANCY_HOURS : Number(raw);
  if (!Number.isInteger(asked) || asked < 1) {
    return DEFAULT_OCCUPANCY_HOURS;
  }
  return Math.min(asked, MAXIMUM_OCCUPANCY_HOURS);
}

function countBySite(openTickets: readonly { readonly siteId: SiteId }[]): Map<SiteId, number> {
  const counts = new Map<SiteId, number>();
  for (const ticket of openTickets) {
    counts.set(ticket.siteId, (counts.get(ticket.siteId) ?? 0) + 1);
  }
  return counts;
}

/** True when this run wrote the row; false when another copy wrote the same hour first. */
async function writeOnce(database: TableAccess, row: OccupancySnapshot): Promise<boolean> {
  try {
    await database.insert(OCCUPANCY_SNAPSHOTS_TABLE, `${row.siteId}@${row.hour}`, row);
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already holds a row with the key')) {
      return false;
    }
    throw error;
  }
}

export function startOfHour(moment: Date): Date {
  const onTheHour = new Date(moment.getTime());
  onTheHour.setUTCMinutes(0, 0, 0);
  return onTheHour;
}
