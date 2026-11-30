/**
 * Exports — owner: the team (Area 1, Zeyad's slice of the work plan). May-fail set.
 * The committee's downloads as comma-separated values: the audit log a person may read, and a site's hourly occupancy.
 * Each export is the same read as its JSON twin, answered as text; nothing is computed here that the twin does not
 * compute. Needs the audit trail; reads the occupancy snapshots the signals component writes.
 */
import type { AuditTrail } from '../audit-log/index';
import { toCsv } from '../../../shared/csv';
import { respondText, type Operation, type ReadOperation } from '../../../shared/operation-contract';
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

export interface ExportsDependencies {
  /** The audit trail read outside any transaction, as the audit-log module's own read uses it. */
  readonly audit: AuditTrail;
}

/** The reads this module answers; the composition root calls this once and registers the result (P4). */
export function operations({ audit }: ExportsDependencies): readonly Operation[] {
  return [exportAuditLog(audit), exportOccupancy()];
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
