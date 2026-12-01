import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/clock';
import type { DistrictId, PersonId, PhotoId, SiteId, TicketId } from '../../shared/identifiers';
import { fail, succeed, type Result } from '../../shared/result';
import type { TableAccess } from '../../shared/unit-of-work';
import type { TicketStore } from '../parking-and-prices/ticketing/index';
import type { CaseHandling } from './case-handling';
import type { PhotoEvidence } from './photos';
import { MISCONDUCT_REPORTS_TABLE } from './tables';

/**
 * A driver's misconduct report (FR2.11, SR21): filed from the ticket screen in one action, about the attendant on duty
 * at the ticket's site, with a photo. The report is routed to the district the site lies in, where the committee member
 * sees reports per site (FR2.12). The complaints desk handles it like a staff complaint: assigned, escalated and decided
 * on the report itself (task D13, `complaints.ts`).
 */
export interface MisconductReport extends CaseHandling {
  readonly reportId: string;
  readonly ticketId: TicketId;
  readonly siteId: SiteId;
  readonly districtId?: DistrictId;
  readonly filerRef: PersonId;
  readonly text: string;
  readonly photoId?: PhotoId;
  readonly filedAt: string;
}

export type MisconductReportRefusal = 'unknown ticket' | 'text required' | 'unknown photo';

export interface FileMisconductReport {
  readonly driverRef: PersonId;
  readonly ticketId: TicketId;
  readonly text: string;
  readonly photoId?: PhotoId;
}

export interface MisconductReportDependencies {
  readonly tickets: Pick<TicketStore, 'findById'>;
  readonly photos: Pick<PhotoEvidence, 'exists'>;
  readonly districtOfSite: (siteId: SiteId) => Promise<DistrictId | undefined>;
  readonly clock: Clock;
}

export const MAXIMUM_REPORT_TEXT_LENGTH = 2_000;

export class MisconductReportDesk {
  constructor(private readonly dependencies: MisconductReportDependencies) {}

  /** A ticket that is not the filer's own answers "unknown ticket", so a report never reveals another driver's ticket. */
  async file(tables: TableAccess, request: FileMisconductReport): Promise<Result<MisconductReport, MisconductReportRefusal>> {
    const text = request.text.trim();
    if (text === '' || text.length > MAXIMUM_REPORT_TEXT_LENGTH) {
      return fail('text required');
    }
    const ticket = await this.dependencies.tickets.findById(tables, request.ticketId);
    if (ticket === undefined || ticket.driverRef !== request.driverRef) {
      return fail('unknown ticket');
    }
    if (request.photoId !== undefined && !(await this.dependencies.photos.exists(tables, request.photoId))) {
      return fail('unknown photo');
    }
    const report: MisconductReport = {
      reportId: randomUUID(),
      ticketId: ticket.ticketId,
      siteId: ticket.siteId,
      ...optionalField('districtId', await this.dependencies.districtOfSite(ticket.siteId)),
      filerRef: request.driverRef,
      text,
      ...optionalField('photoId', request.photoId),
      filedAt: this.dependencies.clock.now().toISOString(),
      state: 'filed',
    };
    await tables.insert(MISCONDUCT_REPORTS_TABLE, report.reportId, report);
    return succeed(report);
  }

  /** The reports of a district's sites, newest first: what the district's committee member works through (FR2.12). */
  async reportsOfDistrict(tables: TableAccess, districtId: DistrictId): Promise<readonly MisconductReport[]> {
    return (await tables.list<MisconductReport>(MISCONDUCT_REPORTS_TABLE))
      .filter((report) => report.districtId === districtId)
      .sort((left, right) => right.filedAt.localeCompare(left.filedAt));
  }
}

function optionalField<Name extends string, Value>(name: Name, value: Value | undefined): Partial<Record<Name, Value>> {
  return value === undefined ? {} : ({ [name]: value } as Record<Name, Value>);
}
