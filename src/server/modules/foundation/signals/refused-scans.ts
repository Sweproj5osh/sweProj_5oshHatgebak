import { randomUUID } from 'node:crypto';
import type { Clock } from '../../../shared/clock';
import type { SiteId } from '../../../shared/identifiers';
import { refuse, respond, type ReadOperation } from '../../../shared/operation-contract';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import { cairoDay, isShiftDay } from '../../money-and-governance/payments/index';
import type { RefusedScan, RefusedScans } from '../../parking-and-prices/ticketing/index';

/**
 * The refused-scan counter (SR9, ADR-32): every driver entry or exit scan the server refuses, per site and Cairo day,
 * with the refusal. Many "forged code" refusals at one site point at a fake sign posted there; many "site full" ones at
 * demand. The server counts its own refusals; nothing comes from a phone (Rule I), and no driver is named.
 */
export const REFUSED_SCANS_TABLE = 'foundation_refused_scans';
export const REFUSED_SCANS_OPERATION = 'signals.refusedScans';

export interface RefusedScanRow extends RefusedScan {
  readonly refusalId: string;
  readonly day: string;
  readonly refusedAt: string;
}

export interface SiteRefusals {
  readonly siteId: SiteId;
  readonly entry: number;
  readonly exit: number;
  readonly total: number;
  readonly byRefusal: Readonly<Record<string, number>>;
}

export interface RefusedScanDependencies {
  /** The committed tables: a refusal rolls its own unit of work back, so the count is written beside it (as sign-in counts wrong codes). */
  readonly database: TableAccess;
  readonly siteRegistry: Pick<SiteRegistry, 'locateSite'>;
  readonly clock: Clock;
}

export function createRefusedScanCounter({ database, siteRegistry, clock }: RefusedScanDependencies): RefusedScans {
  return {
    async count(scan) {
      // Counting is a measurement: a failure is logged and never changes the refusal the driver is answered with.
      try {
        if ((await siteRegistry.locateSite(scan.siteId)) === undefined) {
          return;
        }
        const now = clock.now();
        const row: RefusedScanRow = { refusalId: randomUUID(), ...scan, day: cairoDay(now), refusedAt: now.toISOString() };
        await database.insert(REFUSED_SCANS_TABLE, row.refusalId, row);
      } catch (error) {
        console.error(`[refused scans] the refused ${scan.scan} scan at ${scan.siteId} was not counted: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
  };
}

export interface RefusedScanReadDependencies {
  readonly siteRegistry: Pick<SiteRegistry, 'locateSite'>;
  readonly clock: Clock;
}

/** GET /refused-scans?siteId|zoneId|districtId&day=YYYY-MM-DD: one Cairo day (today by default), the sites with the most refusals first. */
export function readRefusedScans({ siteRegistry, clock }: RefusedScanReadDependencies): ReadOperation {
  return {
    kind: 'read',
    name: REFUSED_SCANS_OPERATION,
    method: 'GET',
    path: '/refused-scans',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const { siteId, zoneId, districtId } = query;
      if (siteId === undefined && zoneId === undefined && districtId === undefined) {
        return { response: refuse(400, 'name the siteId, zoneId or districtId to list') };
      }
      const day = query['day'] ?? cairoDay(clock.now());
      if (!isShiftDay(day)) {
        return { response: refuse(400, 'day must be YYYY-MM-DD') };
      }
      const bySite = new Map<SiteId, RefusedScanRow[]>();
      for (const row of await database.list<RefusedScanRow>(REFUSED_SCANS_TABLE)) {
        if (row.day === day) {
          bySite.set(row.siteId, [...(bySite.get(row.siteId) ?? []), row]);
        }
      }
      const sites: SiteRefusals[] = [];
      for (const [site, rows] of bySite) {
        const located = await siteRegistry.locateSite(site);
        const inside = siteId !== undefined ? site === siteId : zoneId !== undefined ? located?.zoneId === zoneId : located?.districtId === districtId;
        if (inside) {
          sites.push(summaryOf(site, rows));
        }
      }
      sites.sort((left, right) => right.total - left.total || left.siteId.localeCompare(right.siteId));
      return { response: respond(200, { day, sites }) };
    },
  };
}

function summaryOf(siteId: SiteId, rows: readonly RefusedScanRow[]): SiteRefusals {
  const byRefusal: Record<string, number> = {};
  for (const row of rows) {
    byRefusal[row.refusal] = (byRefusal[row.refusal] ?? 0) + 1;
  }
  const entry = rows.filter((row) => row.scan === 'entry').length;
  return { siteId, entry, exit: rows.length - entry, total: rows.length, byRefusal };
}
