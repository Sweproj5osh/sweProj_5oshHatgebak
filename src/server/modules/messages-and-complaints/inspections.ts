import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/clock';
import type { PersonId, PhotoId, SiteId } from '../../shared/identifiers';
import { fail, succeed, type Result } from '../../shared/result';
import type { TableAccess } from '../../shared/unit-of-work';
import type { Authorization, SiteLocator } from '../identity-and-registry/accounts-and-access-control/index';
import type { SiteRegistry } from '../identity-and-registry/sites-and-areas/index';
import { MAXIMUM_REPORT_TEXT_LENGTH } from './misconduct-reports';
import type { PhotoEvidence } from './photos';
import { knownFields, liesIn, locate, type Place } from './places';
import { INSPECTION_REPORTS_TABLE, ROAD_BLOCK_REPORTS_TABLE } from './tables';

/**
 * Inspections and road blocks (task D14). An inspector files a report on a site of their zone, with a photo. An attendant
 * (at their own site) or an inspector reports that the road to a site is blocked; another inspector of the zone, a
 * member of the district or the Chair confirms or rejects it, never the person who reported it. A confirmed block closes
 * the site to new tickets in the same unit of work (Sites & Areas keeps the block) until someone with the same scope
 * clears it, with a reason (ADR-32).
 */
export interface InspectionReport extends Place {
  readonly reportId: string;
  readonly siteId: SiteId;
  readonly inspectorRef: PersonId;
  readonly text: string;
  readonly photoId?: PhotoId;
  readonly filedAt: string;
}

export type RoadBlockState = 'reported' | 'confirmed' | 'rejected' | 'cleared';

export interface RoadBlockReport extends Place {
  readonly reportId: string;
  readonly siteId: SiteId;
  readonly reporterRef: PersonId;
  readonly text: string;
  readonly photoId?: PhotoId;
  readonly reportedAt: string;
  readonly state: RoadBlockState;
  readonly decidedBy?: PersonId;
  readonly decidedAt?: string;
  readonly rejectionReason?: string;
  readonly clearedBy?: PersonId;
  readonly clearedAt?: string;
  readonly clearanceReason?: string;
}

export type InspectionRefusal = 'text required' | 'not allowed here' | 'unknown photo';

export type RoadBlockRefusal =
  | 'text required'
  | 'reason required'
  | 'not allowed here'
  | 'unknown photo'
  | 'unknown report'
  | 'site already blocked'
  | 'already decided'
  | 'not a confirmed block'
  | 'cannot decide your own report';

export interface InspectionDeskDependencies {
  readonly authorization: Pick<Authorization, 'may'>;
  readonly places: Pick<SiteLocator, 'locateSite' | 'locateZone'>;
  /** Where the block lives, so ticketing's own question "is the site open?" sees it (Rule D: ticketing never asks this module). */
  readonly roadBlocks: Pick<SiteRegistry, 'markRoadBlocked' | 'clearRoadBlock' | 'roadBlockOf'>;
  readonly photos: Pick<PhotoEvidence, 'exists'>;
  readonly clock: Clock;
}

export const FILE_INSPECTION_REPORT_OPERATION = 'inspections.fileReport';
export const INSPECTION_REPORTS_OPERATION = 'inspections.reports';
export const REPORT_ROAD_BLOCK_OPERATION = 'roadBlocks.report';
export const ROAD_BLOCK_REPORTS_OPERATION = 'roadBlocks.reports';
export const CONFIRM_ROAD_BLOCK_OPERATION = 'roadBlocks.confirm';
export const REJECT_ROAD_BLOCK_OPERATION = 'roadBlocks.reject';
export const CLEAR_ROAD_BLOCK_OPERATION = 'roadBlocks.clear';

interface SiteNote {
  readonly actor: PersonId;
  readonly siteId: SiteId;
  readonly text: string;
  readonly photoId?: PhotoId;
}

export class InspectionDesk {
  constructor(private readonly dependencies: InspectionDeskDependencies) {}

  async fileReport(tables: TableAccess, note: SiteNote): Promise<Result<InspectionReport, InspectionRefusal>> {
    const checked = await this.checkNote(tables, FILE_INSPECTION_REPORT_OPERATION, note);
    if (!checked.ok) {
      return checked;
    }
    const report: InspectionReport = {
      reportId: randomUUID(),
      ...checked.value,
      inspectorRef: note.actor,
      text: note.text.trim(),
      ...knownFields({ photoId: note.photoId }),
      filedAt: this.now(),
    };
    await tables.insert(INSPECTION_REPORTS_TABLE, report.reportId, report);
    return succeed(report);
  }

  async reportRoadBlock(tables: TableAccess, note: SiteNote): Promise<Result<RoadBlockReport, RoadBlockRefusal>> {
    const checked = await this.checkNote(tables, REPORT_ROAD_BLOCK_OPERATION, note);
    if (!checked.ok) {
      return checked;
    }
    if ((await this.dependencies.roadBlocks.roadBlockOf(tables, note.siteId)) !== undefined) {
      return fail('site already blocked');
    }
    const report: RoadBlockReport = {
      reportId: randomUUID(),
      ...checked.value,
      reporterRef: note.actor,
      text: note.text.trim(),
      ...knownFields({ photoId: note.photoId }),
      reportedAt: this.now(),
      state: 'reported',
    };
    await tables.insert(ROAD_BLOCK_REPORTS_TABLE, report.reportId, report);
    return succeed(report);
  }

  /** Confirming closes the site to new tickets in this unit of work; the block and the report commit together. */
  async confirmRoadBlock(tables: TableAccess, actor: PersonId, reportId: string): Promise<Result<RoadBlockReport, RoadBlockRefusal>> {
    const found = await this.pendingReport(tables, actor, reportId, CONFIRM_ROAD_BLOCK_OPERATION);
    if (!found.ok) {
      return found;
    }
    const blocked = await this.dependencies.roadBlocks.markRoadBlocked(tables, found.value.siteId, reportId);
    if (!blocked.ok) {
      return blocked;
    }
    return succeed(await this.save(tables, { ...found.value, state: 'confirmed', decidedBy: actor, decidedAt: blocked.value.blockedSince }));
  }

  async rejectRoadBlock(tables: TableAccess, actor: PersonId, reportId: string, reason: string): Promise<Result<RoadBlockReport, RoadBlockRefusal>> {
    const why = reason.trim();
    if (why === '') {
      return fail('reason required');
    }
    const found = await this.pendingReport(tables, actor, reportId, REJECT_ROAD_BLOCK_OPERATION);
    if (!found.ok) {
      return found;
    }
    return succeed(await this.save(tables, { ...found.value, state: 'rejected', decidedBy: actor, decidedAt: this.now(), rejectionReason: why }));
  }

  /** The road is open again: the site takes tickets from this commit on. */
  async clearRoadBlock(tables: TableAccess, actor: PersonId, reportId: string, reason: string): Promise<Result<RoadBlockReport, RoadBlockRefusal>> {
    const why = reason.trim();
    if (why === '') {
      return fail('reason required');
    }
    const report = await tables.read<RoadBlockReport>(ROAD_BLOCK_REPORTS_TABLE, reportId);
    if (report === undefined) {
      return fail('unknown report');
    }
    if (!(await this.dependencies.authorization.may(actor, CLEAR_ROAD_BLOCK_OPERATION, { siteId: report.siteId }))) {
      return fail('not allowed here');
    }
    if (report.state !== 'confirmed') {
      return fail('not a confirmed block');
    }
    await this.dependencies.roadBlocks.clearRoadBlock(tables, report.siteId, reportId);
    return succeed(await this.save(tables, { ...report, state: 'cleared', clearedBy: actor, clearedAt: this.now(), clearanceReason: why }));
  }

  /** The inspection reports inside a place, newest first. */
  async inspectionReportsIn(tables: TableAccess, place: Place): Promise<readonly InspectionReport[]> {
    return (await tables.list<InspectionReport>(INSPECTION_REPORTS_TABLE))
      .filter((report) => liesIn(report, place))
      .sort((left, right) => right.filedAt.localeCompare(left.filedAt));
  }

  /** The road-block reports inside a place, newest first, optionally in one state. */
  async roadBlockReportsIn(tables: TableAccess, place: Place, state?: RoadBlockState): Promise<readonly RoadBlockReport[]> {
    return (await tables.list<RoadBlockReport>(ROAD_BLOCK_REPORTS_TABLE))
      .filter((report) => liesIn(report, place) && (state === undefined || report.state === state))
      .sort((left, right) => right.reportedAt.localeCompare(left.reportedAt));
  }

  private async checkNote(tables: TableAccess, operation: string, note: SiteNote): Promise<Result<Place & { readonly siteId: SiteId }, 'text required' | 'not allowed here' | 'unknown photo'>> {
    const text = note.text.trim();
    if (text === '' || text.length > MAXIMUM_REPORT_TEXT_LENGTH) {
      return fail('text required');
    }
    if (!(await this.dependencies.authorization.may(note.actor, operation, { siteId: note.siteId }))) {
      return fail('not allowed here');
    }
    if (note.photoId !== undefined && !(await this.dependencies.photos.exists(tables, note.photoId))) {
      return fail('unknown photo');
    }
    const place = await locate(this.dependencies.places, { siteId: note.siteId });
    return succeed({ siteId: note.siteId, ...knownFields({ zoneId: place.zoneId, districtId: place.districtId }) });
  }

  private async pendingReport(tables: TableAccess, actor: PersonId, reportId: string, operation: string): Promise<Result<RoadBlockReport, RoadBlockRefusal>> {
    const report = await tables.read<RoadBlockReport>(ROAD_BLOCK_REPORTS_TABLE, reportId);
    if (report === undefined) {
      return fail('unknown report');
    }
    if (!(await this.dependencies.authorization.may(actor, operation, { siteId: report.siteId }))) {
      return fail('not allowed here');
    }
    if (report.state !== 'reported') {
      return fail('already decided');
    }
    if (report.reporterRef === actor) {
      return fail('cannot decide your own report');
    }
    return succeed(report);
  }

  private async save(tables: TableAccess, report: RoadBlockReport): Promise<RoadBlockReport> {
    await tables.replace(ROAD_BLOCK_REPORTS_TABLE, report.reportId, report);
    return report;
  }

  private now(): string {
    return this.dependencies.clock.now().toISOString();
  }
}

