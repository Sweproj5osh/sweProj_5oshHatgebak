import { randomUUID } from 'node:crypto';
import type { Clock } from '../../../shared/clock';
import type { DistrictId, PersonId, SiteId, ZoneId } from '../../../shared/identifiers';
import { fail, succeed, type Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { Authorization, Scope } from '../accounts-and-access-control/index';
import type {
  CapacityChange,
  GeoPoint,
  FreeSpaceSource,
  LocalDateTime,
  NearbyRefusal,
  NearbySite,
  OpeningPeriod,
  PlaceRefusal,
  PriceSource,
  RoadBlock,
  SiteCodeRefusal,
  SiteDetails,
  SiteRegistry,
  SiteStatus,
  SpecialEventKind,
  SiteSummary,
} from './index';
import { distanceInMeters, isRealPoint, MAXIMUM_RADIUS_METERS } from './domain/nearby';
import { centreOf, validCapacity, validLabel, validOutline, validReason } from './domain/places';
import { ROAD_BLOCKED, statusAt, validEventPeriod, validWeeklyHours } from './domain/site-calendar';
import { bandFor } from './free-space-bands';
import { PlacesLocator } from './places-locator';
import type { CapacityStore, PlacesStore, RoadBlockStore, SiteCalendarStore } from './ports';
import type { SiteCodesService } from './site-codes-service';

export interface SiteRegistryDependencies {
  /** The committed tables, for every call that does not arrive with a unit of work (see docs/team/QUESTIONS.md item 23). */
  readonly database: TableAccess;
  readonly places: PlacesStore;
  readonly capacity: CapacityStore;
  readonly calendar: SiteCalendarStore;
  readonly roadBlocks: RoadBlockStore;
  readonly authorization: Authorization;
  readonly codes: SiteCodesService;
  readonly freeSpaces: FreeSpaceSource;
  readonly prices: PriceSource;
  readonly clock: Clock;
}

const INITIAL_CAPACITY_REASON = 'capacity when the site was created';

/**
 * Districts, zones and sites (task A6). Only the Chair creates a district; only a member of that district, or the
 * Chair, creates or edits anything inside it. The permission is checked before anything else is looked up, so a
 * place that does not exist and a place outside the actor's scope get the same answer, "not allowed here" (P23 #7).
 * The audit entry for each change is written by the entry point's pipeline when the change arrives as a request.
 */
export class SiteRegistryService implements SiteRegistry {
  private readonly locator: PlacesLocator;

  constructor(private readonly dependencies: SiteRegistryDependencies) {
    this.locator = new PlacesLocator(dependencies.database, dependencies.places);
  }

  async createDistrict(actor: PersonId, label: string): Promise<Result<DistrictId, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.createDistrict', {}))) {
      return fail('not allowed here');
    }
    const checkedLabel = validLabel(label);
    if (!checkedLabel.ok) {
      return checkedLabel;
    }
    const districtId = `district-${randomUUID()}`;
    await this.dependencies.places.addDistrict(this.database, { districtId, label: checkedLabel.value });
    return succeed(districtId);
  }

  async relabelDistrict(actor: PersonId, districtId: DistrictId, label: string): Promise<Result<void, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.relabelDistrict', { districtId }))) {
      return fail('not allowed here');
    }
    if ((await this.dependencies.places.district(this.database, districtId)) === undefined) {
      return fail('unknown district');
    }
    const checkedLabel = validLabel(label);
    if (!checkedLabel.ok) {
      return checkedLabel;
    }
    await this.dependencies.places.relabelDistrict(this.database, districtId, checkedLabel.value);
    return succeed(undefined);
  }

  async createZone(actor: PersonId, districtId: DistrictId, label: string): Promise<Result<ZoneId, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.createZone', { districtId }))) {
      return fail('not allowed here');
    }
    if ((await this.dependencies.places.district(this.database, districtId)) === undefined) {
      return fail('unknown district');
    }
    const checkedLabel = validLabel(label);
    if (!checkedLabel.ok) {
      return checkedLabel;
    }
    const zoneId = `zone-${randomUUID()}`;
    await this.dependencies.places.addZone(this.database, { zoneId, districtId, label: checkedLabel.value });
    return succeed(zoneId);
  }

  /** The scope check resolves the zone through the locator, so an unknown zone is "not allowed here" for everyone. */
  async relabelZone(actor: PersonId, zoneId: ZoneId, label: string): Promise<Result<void, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.relabelZone', { zoneId }))) {
      return fail('not allowed here');
    }
    const checkedLabel = validLabel(label);
    if (!checkedLabel.ok) {
      return checkedLabel;
    }
    await this.dependencies.places.relabelZone(this.database, zoneId, checkedLabel.value);
    return succeed(undefined);
  }

  async createSite(
    actor: PersonId,
    zoneId: ZoneId,
    label: string,
    outline: readonly GeoPoint[],
    capacity: number,
  ): Promise<Result<SiteId, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.createSite', { zoneId }))) {
      return fail('not allowed here');
    }
    const checked = validSiteFields(label, outline, capacity);
    if (!checked.ok) {
      return checked;
    }
    const siteId = `site-${randomUUID()}`;
    await this.dependencies.places.addSite(this.database, { siteId, zoneId, label: checked.value.label, outline: checked.value.outline });
    await this.dependencies.capacity.append(this.database, {
      siteId,
      capacity: checked.value.capacity,
      reason: INITIAL_CAPACITY_REASON,
      changedBy: actor,
      changedAt: this.now(),
    });
    return succeed(siteId);
  }

  async replaceSiteOutline(actor: PersonId, siteId: SiteId, outline: readonly GeoPoint[]): Promise<Result<void, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.replaceOutline', { siteId }))) {
      return fail('not allowed here');
    }
    const checkedOutline = validOutline(outline);
    if (!checkedOutline.ok) {
      return checkedOutline;
    }
    await this.dependencies.places.replaceOutline(this.database, siteId, checkedOutline.value);
    return succeed(undefined);
  }

  async changeCapacity(actor: PersonId, siteId: SiteId, capacity: number, reason: string): Promise<Result<void, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.changeCapacity', { siteId }))) {
      return fail('not allowed here');
    }
    const checkedReason = validReason(reason);
    if (!checkedReason.ok) {
      return checkedReason;
    }
    const checkedCapacity = validCapacity(capacity);
    if (!checkedCapacity.ok) {
      return checkedCapacity;
    }
    await this.dependencies.capacity.append(this.database, {
      siteId,
      capacity: checkedCapacity.value,
      reason: checkedReason.value,
      changedBy: actor,
      changedAt: this.now(),
    });
    return succeed(undefined);
  }

  async capacityHistory(siteId: SiteId): Promise<readonly CapacityChange[]> {
    const history = await this.dependencies.capacity.historyOf(this.database, siteId);
    return history.map(({ capacity, reason, changedBy, changedAt }) => ({ capacity, reason, changedBy, changedAt }));
  }

  async setWeeklyHours(actor: PersonId, siteId: SiteId, periods: readonly OpeningPeriod[]): Promise<Result<void, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.setWeeklyHours', { siteId }))) {
      return fail('not allowed here');
    }
    const checkedHours = validWeeklyHours(periods);
    if (!checkedHours.ok) {
      return checkedHours;
    }
    await this.dependencies.calendar.replaceWeeklyHours(this.database, siteId, checkedHours.value);
    return succeed(undefined);
  }

  async declareSpecialEvent(
    actor: PersonId,
    siteId: SiteId,
    kind: SpecialEventKind,
    from: LocalDateTime,
    until: LocalDateTime,
    reason: string,
  ): Promise<Result<string, PlaceRefusal>> {
    if (!(await this.permitted(actor, 'sites.declareSpecialEvent', { siteId }))) {
      return fail('not allowed here');
    }
    const checkedReason = validReason(reason);
    if (!checkedReason.ok) {
      return checkedReason;
    }
    const checkedPeriod = validEventPeriod(from, until);
    if (!checkedPeriod.ok) {
      return checkedPeriod;
    }
    const eventId = `event-${randomUUID()}`;
    await this.dependencies.calendar.addEvent(this.database, {
      eventId,
      siteId,
      kind,
      from,
      until,
      reason: checkedReason.value,
      declaredBy: actor,
      declaredAt: this.now(),
    });
    return succeed(eventId);
  }

  async isOpenAt(siteId: SiteId, moment: Date): Promise<boolean> {
    return (await this.statusAt(siteId, moment))?.open ?? false;
  }

  async isFreeAt(siteId: SiteId, moment: Date): Promise<boolean> {
    return (await this.statusAt(siteId, moment))?.free ?? false;
  }

  async statusAt(siteId: SiteId, moment: Date): Promise<SiteStatus | undefined> {
    if ((await this.dependencies.places.site(this.database, siteId)) === undefined) {
      return undefined;
    }
    const [weeklyHours, events, block] = await Promise.all([
      this.dependencies.calendar.weeklyHours(this.database, siteId),
      this.dependencies.calendar.eventsOf(this.database, siteId),
      this.dependencies.roadBlocks.blockOf(this.database, siteId),
    ]);
    const status = statusAt(moment, weeklyHours, events);
    // A road block stops new tickets; it never takes a declared free period away from a car already parked (ADR-32).
    return block === undefined ? status : { ...status, open: false, reason: ROAD_BLOCKED };
  }

  async markRoadBlocked(transaction: TableAccess, siteId: SiteId, reportId: string): Promise<Result<RoadBlock, 'site already blocked'>> {
    if ((await this.dependencies.roadBlocks.blockOf(transaction, siteId)) !== undefined) {
      return fail('site already blocked');
    }
    const block: RoadBlock = { siteId, reportId, blockedSince: this.now() };
    await this.dependencies.roadBlocks.add(transaction, block);
    return succeed(block);
  }

  async clearRoadBlock(transaction: TableAccess, siteId: SiteId, reportId: string): Promise<void> {
    if ((await this.dependencies.roadBlocks.blockOf(transaction, siteId))?.reportId === reportId) {
      await this.dependencies.roadBlocks.remove(transaction, siteId);
    }
  }

  roadBlockOf(tables: TableAccess, siteId: SiteId): Promise<RoadBlock | undefined> {
    return this.dependencies.roadBlocks.blockOf(tables, siteId);
  }

  async distanceFromSite(siteId: SiteId, point: GeoPoint): Promise<number | undefined> {
    const site = await this.dependencies.places.site(this.database, siteId);
    return site === undefined || !isRealPoint(point) ? undefined : distanceInMeters(centreOf(site.outline), point);
  }

  async nearbySites(from: GeoPoint, radiusMeters: number): Promise<Result<readonly NearbySite[], NearbyRefusal>> {
    if (!isRealPoint(from)) {
      return fail('invalid point');
    }
    if (!Number.isFinite(radiusMeters) || radiusMeters <= 0 || radiusMeters > MAXIMUM_RADIUS_METERS) {
      return fail('invalid radius');
    }
    const moment = this.dependencies.clock.now();
    const withinRadius = (await this.dependencies.places.allSites(this.database))
      .map((site) => ({ site, centre: centreOf(site.outline) }))
      .map((candidate) => ({ ...candidate, distanceMeters: Math.round(distanceInMeters(from, candidate.centre)) }))
      .filter((candidate) => candidate.distanceMeters <= radiusMeters)
      .sort((first, second) => first.distanceMeters - second.distanceMeters);
    const described = await Promise.all(
      withinRadius.map(async ({ site, centre, distanceMeters }) => ({
        siteId: site.siteId,
        label: site.label,
        centre,
        distanceMeters,
        open: await this.isOpenAt(site.siteId, moment),
        firstHourFee: (await answerOrUndefined(() => this.dependencies.prices.firstHourFee(site.siteId, moment))) ?? null,
        band: bandFor(await answerOrUndefined(() => this.dependencies.freeSpaces.freeSpaces(site.siteId)), (await this.capacityOf(site.siteId)) ?? 0),
      })),
    );
    return succeed(described);
  }

  async districtExists(districtId: DistrictId): Promise<boolean> {
    return (await this.dependencies.places.district(this.database, districtId)) !== undefined;
  }

  async siteDetails(siteId: SiteId): Promise<SiteDetails | undefined> {
    const site = await this.dependencies.places.site(this.database, siteId);
    const zone = site === undefined ? undefined : await this.dependencies.places.zone(this.database, site.zoneId);
    const capacity = await this.capacityOf(siteId);
    if (site === undefined || zone === undefined || capacity === undefined) {
      return undefined;
    }
    return { ...site, districtId: zone.districtId, capacity };
  }

  async allSites(): Promise<readonly SiteSummary[]> {
    const sites = await this.dependencies.places.allSites(this.database);
    const summaries = await Promise.all(
      sites.map(async (site) => {
        const zone = await this.dependencies.places.zone(this.database, site.zoneId);
        return zone === undefined ? undefined : { siteId: site.siteId, zoneId: site.zoneId, districtId: zone.districtId, label: site.label };
      }),
    );
    return summaries.filter((summary): summary is SiteSummary => summary !== undefined);
  }

  async capacityOf(siteId: SiteId): Promise<number | undefined> {
    const history = await this.dependencies.capacity.historyOf(this.database, siteId);
    return history[history.length - 1]?.capacity;
  }

  locateSite(siteId: SiteId): Promise<{ readonly zoneId: ZoneId; readonly districtId: DistrictId } | undefined> {
    return this.locator.locateSite(siteId);
  }

  locateZone(zoneId: ZoneId): Promise<{ readonly districtId: DistrictId } | undefined> {
    return this.locator.locateZone(zoneId);
  }

  async issueEntryAndExitCodes(siteId: SiteId): Promise<{ entryCode: string; exitCode: string }> {
    if ((await this.dependencies.places.site(this.database, siteId)) === undefined) {
      throw new Error(`Cannot issue codes for the unknown site ${siteId}`);
    }
    return this.dependencies.codes.issueEntryAndExitCodes(siteId);
  }

  verifyEntryCode(code: string, siteId: SiteId): Promise<Result<SiteId, SiteCodeRefusal>> {
    return this.dependencies.codes.verifyEntryCode(code, siteId);
  }

  verifyExitCode(code: string, siteId: SiteId): Promise<Result<SiteId, SiteCodeRefusal>> {
    return this.dependencies.codes.verifyExitCode(code, siteId);
  }

  private get database(): TableAccess {
    return this.dependencies.database;
  }

  private now(): string {
    return this.dependencies.clock.now().toISOString();
  }

  private permitted(actor: PersonId, operation: string, scope: Scope): Promise<boolean> {
    return this.dependencies.authorization.may(actor, operation, scope);
  }
}

function validSiteFields(
  label: string,
  outline: readonly GeoPoint[],
  capacity: number,
): Result<{ label: string; outline: readonly GeoPoint[]; capacity: number }, PlaceRefusal> {
  const checkedLabel = validLabel(label);
  if (!checkedLabel.ok) {
    return checkedLabel;
  }
  const checkedOutline = validOutline(outline);
  if (!checkedOutline.ok) {
    return checkedOutline;
  }
  const checkedCapacity = validCapacity(capacity);
  if (!checkedCapacity.ok) {
    return checkedCapacity;
  }
  return succeed({ label: checkedLabel.value, outline: checkedOutline.value, capacity: checkedCapacity.value });
}

/**
 * The fee and the free-space count come from other modules; when one of them fails, the map shows that site with an
 * unknown fee or band instead of failing the whole answer (ADR-09: a failure stays where it happened).
 */
async function answerOrUndefined<Value>(ask: () => Promise<Value>): Promise<Value | undefined> {
  try {
    return await ask();
  } catch (error) {
    console.warn(`nearby sites: a source did not answer: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}
