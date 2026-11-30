/**
 * Exports — owner: the team (Area 1, Zeyad's slice of the work plan). May-fail set.
 * The committee's downloads as comma-separated values: the audit log a person may read, and a site's hourly occupancy.
 * Each export is the same read as its JSON twin, answered as text; nothing is computed here that the twin does not
 * compute. Needs the audit trail; reads the occupancy snapshots the signals component writes.
 */
import type { AuditTrail } from '../audit-log/index';
import { toCsv } from '../../../shared/csv';
import { refuse, respondText, type Operation, type ReadOperation } from '../../../shared/operation-contract';
import { monthPeriodFrom, type MoneyCheck } from '../../money-and-governance/money-check-dashboard/index';
import { OCCUPANCY_SNAPSHOTS_TABLE, type OccupancySnapshot } from '../signals/index';

export const CSV_CONTENT_TYPE = 'text/csv; charset=utf-8';

/** The columns of the audit-log export, the stored record's fields in a fixed order. */
export const AUDIT_LOG_COLUMNS: readonly string[] = [
  'id',
  'recordedAt',
  'operation',
  'actorKind',
  'personId',
  'role',
  'address',
  'requestId',
  'reason',
  'approverId',
  'districtId',
  'subjectPersonIds',
  'input',
  'prevHash',
  'hash',
];

export const OCCUPANCY_COLUMNS: readonly string[] = ['siteId', 'hour', 'openTickets', 'capacity'];

export const MONEY_CHECK_COLUMNS: readonly string[] = ['month', 'districtId', 'zoneId', 'siteId', 'label', 'due', 'paidInApp', 'cashTicked', 'depositsConfirmed', 'gap'];

export interface ExportsDependencies {
  /** The audit trail read outside any transaction, as the audit-log module's own read uses it. */
  readonly audit: AuditTrail;
  readonly moneyCheck: MoneyCheck;
  readonly clock: { now(): Date };
}

/** The reads this module answers; the composition root calls this once and registers the result (P4). */
export function operations({ audit, moneyCheck, clock }: ExportsDependencies): readonly Operation[] {
  return [exportAuditLog(audit), exportOccupancy(), exportMoneyCheck(moneyCheck, clock)];
}

/** GET /money-check/export.csv?month=YYYY-MM&districtId=…: one row per site the viewer may see, as the dashboard ranks them. */
function exportMoneyCheck(moneyCheck: MoneyCheck, clock: { now(): Date }): ReadOperation {
  return {
    kind: 'read',
    name: 'exports.moneyCheck',
    method: 'GET',
    path: '/money-check/export.csv',
    allowedRoles: ['member', 'chair'],
    scope: 'staff-scoped',
    async handle({ actor, query }) {
      const period = monthPeriodFrom(query['month'], clock.now());
      if (period === undefined) {
        return { response: refuse(400, 'month must be YYYY-MM') };
      }
      const districtId = query['districtId'] ?? actor.districtId;
      const view = await moneyCheck.dashboardFor(districtId === undefined ? { role: actor.role } : { role: actor.role, districtId }, period);
      if (!view.ok) {
        return { response: refuse(403, view.error) };
      }
      const rows = view.value.districts.flatMap((district) => district.sites.map((site) => ({ month: view.value.month, ...site, ...site.figures })));
      return { response: respondText(200, toCsv(MONEY_CHECK_COLUMNS, rows), CSV_CONTENT_TYPE) };
    },
  };
}

/** GET /audit-log/export.csv: exactly the entries `audit.readByScope` shows this person, as a file (a member's district, the Chair's everything). */
function exportAuditLog(audit: AuditTrail): ReadOperation {
  return {
    kind: 'read',
    name: 'exports.auditLog',
    method: 'GET',
    path: '/audit-log/export.csv',
    allowedRoles: ['member', 'chair'],
    scope: 'own',
    async handle({ actor }) {
      const entries = await audit.readByScope(actor);
      return { response: respondText(200, toCsv(AUDIT_LOG_COLUMNS, entries), CSV_CONTENT_TYPE) };
    },
  };
}

/** GET /sites/:siteId/occupancy/export.csv: every hourly snapshot of the site, oldest first, for someone with scope over the site. */
function exportOccupancy(): ReadOperation {
  return {
    kind: 'read',
    name: 'exports.occupancy',
    method: 'GET',
    path: '/sites/:siteId/occupancy/export.csv',
    allowedRoles: ['member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const siteId = query['siteId'] ?? '';
      const snapshots = (await database.list<OccupancySnapshot>(OCCUPANCY_SNAPSHOTS_TABLE))
        .filter((row) => row.siteId === siteId)
        .sort((a, b) => a.hour.localeCompare(b.hour));
      return { response: respondText(200, toCsv(OCCUPANCY_COLUMNS, snapshots), CSV_CONTENT_TYPE) };
    },
  };
}
