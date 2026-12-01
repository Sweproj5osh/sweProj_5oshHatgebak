import { randomUUID } from 'node:crypto';
import type { Clock } from '../../shared/clock';
import type { PersonId, PhotoId, SiteId, TicketId } from '../../shared/identifiers';
import { fail, succeed, type Result } from '../../shared/result';
import type { TableAccess } from '../../shared/unit-of-work';
import type { Authorization, CarRef, PersonalData, SiteLocator } from '../identity-and-registry/accounts-and-access-control/index';
import type { TicketStore } from '../parking-and-prices/ticketing/index';
import { MAXIMUM_REPORT_TEXT_LENGTH } from './misconduct-reports';
import type { PhotoEvidence } from './photos';
import { knownFields, liesIn, locate, type Place } from './places';
import { MISMATCH_REPORTS_TABLE } from './tables';

/**
 * Mismatch reports (team work plan; ADR-32). An inspector walking a site of their zone compares the street with the
 * server's open tickets: a car parked with no open ticket (money taken off the books, or a driver who never scanned),
 * or an open ticket whose car is gone (a ticket left open). The inspector names what they see, the plate or the ticket,
 * and the server decides from its own tickets whether it is a mismatch; nothing is counted on the phone (Rule I). The
 * plate becomes a car reference in the personal-data store (Rule F); a plate nobody registered becomes a walk-in car, as
 * at an assisted ticket. The district's member reads the reports per site.
 */
export type MismatchKind = 'car without ticket' | 'ticket without car';

export interface MismatchReport extends Place {
  readonly reportId: string;
  readonly siteId: SiteId;
  readonly kind: MismatchKind;
  readonly carRef: CarRef;
  /** The open ticket the inspector found without its car; absent for a car without a ticket. */
  readonly ticketId?: TicketId;
  readonly inspectorRef: PersonId;
  readonly text?: string;
  readonly photoId?: PhotoId;
  readonly reportedAt: string;
}

export interface ReportMismatch {
  readonly inspectorRef: PersonId;
  readonly siteId: SiteId;
  readonly kind: string;
  readonly plate?: string;
  readonly ticketId?: TicketId;
  readonly text?: string;
  readonly photoId?: PhotoId;
}

export type MismatchRefusal =
  | 'kind must be car without ticket or ticket without car'
  | 'plate required'
  | 'ticket required'
  | 'text too long'
  | 'not allowed here'
  | 'unknown photo'
  | 'invalid plate'
  | 'the car has an open ticket here'
  | 'not an open ticket at this site';

export interface MismatchDeskDependencies {
  readonly authorization: Pick<Authorization, 'may'>;
  readonly places: Pick<SiteLocator, 'locateSite' | 'locateZone'>;
  readonly cars: Pick<PersonalData, 'findOrCreateCarByPlate'>;
  readonly tickets: Pick<TicketStore, 'findById' | 'listOpenAt'>;
  readonly photos: Pick<PhotoEvidence, 'exists'>;
  readonly clock: Clock;
}

export const REPORT_MISMATCH_OPERATION = 'mismatches.report';
export const MISMATCH_REPORTS_OPERATION = 'mismatches.reports';

const KINDS: readonly MismatchKind[] = ['car without ticket', 'ticket without car'];

export class MismatchDesk {
  constructor(private readonly dependencies: MismatchDeskDependencies) {}

  async report(tables: TableAccess, request: ReportMismatch): Promise<Result<MismatchReport, MismatchRefusal>> {
    const kind = KINDS.find((known) => known === request.kind);
    if (kind === undefined) {
      return fail('kind must be car without ticket or ticket without car');
    }
    const text = request.text?.trim();
    if (text !== undefined && text.length > MAXIMUM_REPORT_TEXT_LENGTH) {
      return fail('text too long');
    }
    if (!(await this.dependencies.authorization.may(request.inspectorRef, REPORT_MISMATCH_OPERATION, { siteId: request.siteId }))) {
      return fail('not allowed here');
    }
    if (request.photoId !== undefined && !(await this.dependencies.photos.exists(tables, request.photoId))) {
      return fail('unknown photo');
    }
    const seen = kind === 'car without ticket' ? await this.carWithoutTicket(tables, request) : await this.ticketWithoutCar(tables, request);
    if (!seen.ok) {
      return seen;
    }
    const place = await locate(this.dependencies.places, { siteId: request.siteId });
    const report: MismatchReport = {
      reportId: randomUUID(),
      siteId: request.siteId,
      ...knownFields({ zoneId: place.zoneId, districtId: place.districtId }),
      kind,
      ...seen.value,
      inspectorRef: request.inspectorRef,
      ...knownFields({ text: text === '' ? undefined : text, photoId: request.photoId }),
      reportedAt: this.dependencies.clock.now().toISOString(),
    };
    await tables.insert(MISMATCH_REPORTS_TABLE, report.reportId, report);
    return succeed(report);
  }

  /** The reports inside a place, newest first. */
  async reportsIn(tables: TableAccess, place: Place): Promise<readonly MismatchReport[]> {
    return (await tables.list<MismatchReport>(MISMATCH_REPORTS_TABLE))
      .filter((report) => liesIn(report, place))
      .sort((left, right) => right.reportedAt.localeCompare(left.reportedAt));
  }

  private async carWithoutTicket(tables: TableAccess, request: ReportMismatch): Promise<Result<{ readonly carRef: CarRef }, MismatchRefusal>> {
    if (request.plate === undefined || request.plate.trim() === '') {
      return fail('plate required');
    }
    const car = await this.dependencies.cars.findOrCreateCarByPlate(tables, request.plate);
    if (!car.ok) {
      return car;
    }
    const openHere = await this.dependencies.tickets.listOpenAt(tables, request.siteId);
    if (openHere.some((ticket) => ticket.carRef === car.value.carRef)) {
      return fail('the car has an open ticket here');
    }
    return succeed({ carRef: car.value.carRef });
  }

  private async ticketWithoutCar(tables: TableAccess, request: ReportMismatch): Promise<Result<{ readonly carRef: CarRef; readonly ticketId: TicketId }, MismatchRefusal>> {
    if (request.ticketId === undefined || request.ticketId.trim() === '') {
      return fail('ticket required');
    }
    const ticket = await this.dependencies.tickets.findById(tables, request.ticketId);
    if (ticket === undefined || ticket.state !== 'open' || ticket.siteId !== request.siteId) {
      return fail('not an open ticket at this site');
    }
    return succeed({ carRef: ticket.carRef, ticketId: ticket.ticketId });
  }
}
