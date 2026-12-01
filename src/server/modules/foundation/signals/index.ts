/**
 * Signals — owner: the team (Area 1, Zeyad's slice of the work plan). May-fail set.
 * Derived facts for the dashboard and the inspector's list, computed by jobs and served by reads: hourly occupancy
 * snapshots per site (Rule G: never the truth), licence-expiry flags, the far-away scan flags ticketing raises
 * (task B15), the refused-scan counter (SR9) and the chosen-site rank (SR11, ADR-32). Needs ticketing's tickets and
 * capacity port, and licensing's licence list, through narrow ports the composition root fills. Provides ticketing the
 * places to raise its flags and count its refused scans; nothing else to other modules.
 */
import type { Operation } from '../../../shared/operation-contract';
import type { ScheduledJob } from '../scheduler/index';
import { createFarAwayScanFlags, readFarAwayScanFlags, type FarAwayScanReadDependencies } from './far-away-scans';
import { createLicenceExpiryJob, readLicenceExpiryFlags, type LicenceExpiryJobDependencies } from './licence-expiry';
import { createOccupancySnapshotJob, readOccupancy, type OccupancyJobDependencies } from './occupancy';
import { readRefusedScans, type RefusedScanReadDependencies } from './refused-scans';
import { readSiteRanking, type SiteRankingDependencies } from './site-ranking';

export {
  DEFAULT_OCCUPANCY_HOURS,
  OCCUPANCY_SNAPSHOT_JOB,
  OCCUPANCY_SNAPSHOTS_TABLE,
  createOccupancySnapshotJob,
  startOfHour,
  type OccupancyJobDependencies,
  type OccupancySnapshot,
  type OccupancySnapshotJob,
} from './occupancy';
export {
  FLAG_EXPIRING_LICENCES_OPERATION,
  LICENCE_EXPIRY_FLAGS_TABLE,
  LICENCE_EXPIRY_WARNING_DAYS,
  LICENCE_VALID_MONTHS,
  createLicenceExpiryJob,
  expiryOf,
  type AttendantPlace,
  type LicenceExpiryFlag,
  type LicenceExpiryJob,
  type LicenceExpiryJobDependencies,
} from './licence-expiry';

export { FAR_AWAY_SCAN_FLAGS_TABLE, createFarAwayScanFlags, type FarAwayScanReadDependencies } from './far-away-scans';
export {
  REFUSED_SCANS_OPERATION,
  REFUSED_SCANS_TABLE,
  createRefusedScanCounter,
  type RefusedScanDependencies,
  type RefusedScanRow,
  type SiteRefusals,
} from './refused-scans';
export { SITE_RANKING_OPERATION, type RankedSite } from './site-ranking';

export type SignalsDependencies = OccupancyJobDependencies & LicenceExpiryJobDependencies;

/** The jobs that compute the signals; the composition root registers them with the scheduler (ADR-28). */
export function signalJobs(dependencies: SignalsDependencies): readonly ScheduledJob[] {
  return [createOccupancySnapshotJob(dependencies), createLicenceExpiryJob(dependencies)];
}

/** The reads this module answers; the composition root calls this once and registers the result (P4). */
export function operations(dependencies: FarAwayScanReadDependencies & RefusedScanReadDependencies & SiteRankingDependencies): readonly Operation[] {
  return [readOccupancy(), readLicenceExpiryFlags(), readFarAwayScanFlags(dependencies), readRefusedScans(dependencies), readSiteRanking(dependencies)];
}
