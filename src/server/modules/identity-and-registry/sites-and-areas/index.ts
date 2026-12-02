/**
 * Sites & Areas — owner: Teammate A (Area 2). Must-stay-on set.
 * Districts, zones, sites, capacity with history, hours, special events, signed entry and exit codes. Needs AuditTrail.
 */
import type { Clock } from '../../../shared/clock';
import type { DistrictId, PersonId, SiteId, ZoneId } from '../../../shared/identifiers';
import type { Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { Authorization, SiteLocator } from '../accounts-and-access-control/index';
import { TableCapacityStore, TablePlacesStore, TableRoadBlockStore, TableSiteCalendarStore } from './adapters/table-stores';
import { SiteCodeSigner } from './domain/site-code-signer';
import { PlacesLocator } from './places-locator';
import type { CapacityStore, PlacesStore, RoadBlockStore, SiteCalendarStore } from './ports';
import { SiteCodesService } from './site-codes-service';
import { SiteRegistryService } from './site-registry-service';
export { ROAD_BLOCKED } from './domain/site-calendar';

export interface GeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

export type FreeSpaceBand = 'free' | 'few' | 'full' | 'unknown';

/** One site on the driver's map (task A10). The fee is null and the band "unknown" when their source did not answer. */
export interface NearbySite {
  readonly siteId: SiteId;
  readonly label: string;
  readonly centre: GeoPoint;
  readonly distanceMeters: number;
  readonly open: boolean;
  readonly firstHourFee: number | null;
  readonly band: FreeSpaceBand;
}

export type NearbyRefusal = 'invalid point' | 'invalid radius';

/**
 * Port: free spaces at a site, which ticketing computes from its open tickets (Rule G). The composition root fills it
 * from TicketQuery, so this module never imports ticketing, which itself imports this one.
 */
export interface FreeSpaceSource {
  freeSpaces(siteId: SiteId): Promise<number>;
}

/** Port: the committee's first-hour fee at a site at a moment. The composition root fills it from PriceList. */
export interface PriceSource {
  /** Undefined when the committee has not priced the site yet: the map shows no fee, and nothing failed. */
  firstHourFee(siteId: SiteId, moment: Date): Promise<number | undefined>;
}

/** One value a site's capacity has had, from the moment set by the server clock, with who set it and why. */
export interface CapacityChange {
  readonly capacity: number;
  readonly reason: string;
  readonly changedBy: PersonId;
  readonly changedAt: string;
}

export type SiteCodeKind = 'entry' | 'exit';

/**
 * "forged": not signed by this system, or altered. "wrong site": genuine, but printed at another site.
 * "wrong kind": genuine, but an exit code presented at the entry or the other way round.
 */
export type SiteCodeRefusal = 'forged' | 'wrong site' | 'wrong kind';

/** The signed codes printed at each site (task A7). Ticketing verifies every scan through these two checks. */
export interface SiteCodes {
  issueEntryAndExitCodes(siteId: SiteId): Promise<{ entryCode: string; exitCode: string }>;
  verifyEntryCode(code: string, siteId: SiteId): Promise<Result<SiteId, SiteCodeRefusal>>;
  verifyExitCode(code: string, siteId: SiteId): Promise<Result<SiteId, SiteCodeRefusal>>;
}

/**
 * "not allowed here" answers both a place outside the actor's scope and a place that does not exist: the permission is
 * checked first, so a refusal never says whether the place exists (P23 #7). Only a district, which the scope check
 * does not resolve, has its own "unknown district".
 */
export type PlaceRefusal =
  | 'not allowed here'
  | 'unknown district'
  | 'invalid label'
  | 'invalid outline'
  | 'invalid capacity'
  | 'reason required'
  | 'invalid hours'
  | 'invalid period';

/** One opening period on one weekday (0 Sunday … 6 Saturday), in minutes after local midnight in Cairo. */
export interface OpeningPeriod {
  readonly weekday: number;
  readonly opensMinute: number;
  /** Exclusive; at most 1440, midnight at the end of the day. */
  readonly closesMinute: number;
}

/** A wall-clock date and time in Cairo, as the committee declares it; never a phone's clock reading. */
export interface LocalDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

export type SpecialEventKind = 'closure' | 'free period';

/** Open or closed at one moment, free of charge or not, and why. */
export interface SiteStatus {
  readonly open: boolean;
  readonly free: boolean;
  readonly reason: string;
}

/**
 * A road block an inspector confirmed (task D14): the site takes no new ticket until the block is cleared. A parked car
 * still leaves, and a declared free period stays free (ADR-32).
 */
export interface RoadBlock {
  readonly siteId: SiteId;
  /** The confirmed report that placed the block, kept by Messages & Complaints. */
  readonly reportId: string;
  readonly blockedSince: string;
}

/** One site and where it sits, for lists across the governorate (the money-check dashboard, ADR-27). */
export interface SiteSummary {
  readonly siteId: SiteId;
  readonly zoneId: ZoneId;
  readonly districtId: DistrictId;
  readonly label: string;
}

/** A site with where it sits and its current capacity (the latest row of its capacity history). */
export interface SiteDetails {
  readonly siteId: SiteId;
  readonly zoneId: ZoneId;
  readonly districtId: DistrictId;
  readonly label: string;
  readonly outline: readonly GeoPoint[];
  readonly capacity: number;
}

/**
 * The registry every ticket is written against. Writes take the acting person and are refused unless that person is
 * the Chair or a member of the district concerned (task A6); the Chair alone creates a district.
 */
export interface SiteRegistry extends SiteCodes, SiteLocator {
  createDistrict(actor: PersonId, label: string): Promise<Result<DistrictId, PlaceRefusal>>;
  relabelDistrict(actor: PersonId, districtId: DistrictId, label: string): Promise<Result<void, PlaceRefusal>>;
  createZone(actor: PersonId, districtId: DistrictId, label: string): Promise<Result<ZoneId, PlaceRefusal>>;
  relabelZone(actor: PersonId, zoneId: ZoneId, label: string): Promise<Result<void, PlaceRefusal>>;
  createSite(actor: PersonId, zoneId: ZoneId, label: string, outline: readonly GeoPoint[], capacity: number): Promise<Result<SiteId, PlaceRefusal>>;
  replaceSiteOutline(actor: PersonId, siteId: SiteId, outline: readonly GeoPoint[]): Promise<Result<void, PlaceRefusal>>;
  /** A new capacity with a mandatory reason (task A8); the old value stays in the history. */
  changeCapacity(actor: PersonId, siteId: SiteId, capacity: number, reason: string): Promise<Result<void, PlaceRefusal>>;
  /** Every capacity the site has had, oldest first. */
  capacityHistory(siteId: SiteId): Promise<readonly CapacityChange[]>;
  /**
   * Replaces the weekly opening hours (task A9). A site with none declared is never open; "always open" is an explicit
   * 00:00–24:00 period on every weekday (P23 #12).
   */
  setWeeklyHours(actor: PersonId, siteId: SiteId, periods: readonly OpeningPeriod[]): Promise<Result<void, PlaceRefusal>>;
  /** Declares a closure or a free period, from one local minute until another, with a mandatory reason. */
  declareSpecialEvent(
    actor: PersonId,
    siteId: SiteId,
    kind: SpecialEventKind,
    from: LocalDateTime,
    until: LocalDateTime,
    reason: string,
  ): Promise<Result<string, PlaceRefusal>>;
  /** Ticketing asks with the server clock's moment; an unknown site is closed. */
  isOpenAt(siteId: SiteId, moment: Date): Promise<boolean>;
  /** The fee calculator asks through the composition root (P28 #27): inside a declared free period, and open. */
  isFreeAt(siteId: SiteId, moment: Date): Promise<boolean>;
  /** undefined for an unknown site. */
  statusAt(siteId: SiteId, moment: Date): Promise<SiteStatus | undefined>;
  /** Metres from the site's centre to a point; undefined for an unknown site. */
  distanceFromSite(siteId: SiteId, point: GeoPoint): Promise<number | undefined>;
  /** Sites whose centre lies within the radius (up to 20 km), nearest first, with fee and band as of the server clock. */
  nearbySites(from: GeoPoint, radiusMeters: number): Promise<Result<readonly NearbySite[], NearbyRefusal>>;
  districtExists(districtId: DistrictId): Promise<boolean>;
  siteDetails(siteId: SiteId): Promise<SiteDetails | undefined>;
  /** Every site with its zone and district, in the order the sites were created (ADR-27: the money check lists them). */
  allSites(): Promise<readonly SiteSummary[]>;
  /** The current number of spaces; ticketing computes free spaces from this and its open tickets. */
  capacityOf(siteId: SiteId): Promise<number | undefined>;
  locateSite(siteId: SiteId): Promise<{ readonly zoneId: ZoneId; readonly districtId: DistrictId } | undefined>;
  /**
   * Blocks the site from the confirming request's unit of work (ADR-13), the time from the server clock. The caller has
   * checked the confirmer's scope; one block per site at a time.
   */
  markRoadBlocked(transaction: TableAccess, siteId: SiteId, reportId: string): Promise<Result<RoadBlock, 'site already blocked'>>;
  /** Lifts the block the report placed, in the clearing request's unit of work; a block placed by another report stays. */
  clearRoadBlock(transaction: TableAccess, siteId: SiteId, reportId: string): Promise<void>;
  roadBlockOf(tables: TableAccess, siteId: SiteId): Promise<RoadBlock | undefined>;
}

/** The environment variable holding the secret that signs site codes (a name only; the value never enters the code). */
export const SITE_CODE_SECRET_VARIABLE = 'SITE_CODE_SECRET';

/** The free-space band cut-offs (P11): "full" at none, "few" at most 2 spaces or a fifth of the capacity, "free" above. */
export { FREE_SPACE_BAND_POLICY } from './free-space-bands';

export function createSiteCodes(secret: string): SiteCodes {
  return new SiteCodesService(new SiteCodeSigner(secret));
}

/** The two codes printed at a site, signed without looking the site up: for the sample bodies of other modules' operations. */
export function signedSiteCodes(secret: string, siteId: SiteId): { readonly entryCode: string; readonly exitCode: string } {
  const signer = new SiteCodeSigner(secret);
  return { entryCode: signer.sign(siteId, 'entry'), exitCode: signer.sign(siteId, 'exit') };
}

/** The environment variable's value, checked the way the token secret is: set and long enough. */
export function readSiteCodeSecret(environment: NodeJS.ProcessEnv): string {
  const secret = environment[SITE_CODE_SECRET_VARIABLE];
  if (secret === undefined || secret.length < MINIMUM_SITE_CODE_SECRET_LENGTH) {
    throw new Error(`${SITE_CODE_SECRET_VARIABLE} must be set to at least ${MINIMUM_SITE_CODE_SECRET_LENGTH} characters`);
  }
  return secret;
}

const MINIMUM_SITE_CODE_SECRET_LENGTH = 16;

export interface SitesAndAreasStores {
  readonly places: PlacesStore;
  readonly capacity: CapacityStore;
  readonly calendar: SiteCalendarStore;
  readonly roadBlocks: RoadBlockStore;
}

export interface SitesAndAreasDependencies {
  /** The committed tables (ADR-13): reads outside a request, and the writes that do not arrive with a unit of work yet. */
  readonly database: TableAccess;
  readonly stores: SitesAndAreasStores;
  readonly authorization: Authorization;
  readonly siteCodeSecret: string;
  readonly freeSpaces: FreeSpaceSource;
  readonly prices: PriceSource;
  readonly clock: Clock;
  /** Prototype mode, development only (ADR-34): any typed entry or exit code counts as the expected site's. Absent, off. */
  readonly prototypeMode?: boolean;
}

/** The composition root builds the registry through this one function; nothing else constructs its internals. */
export function createSiteRegistry(dependencies: SitesAndAreasDependencies): SiteRegistry {
  const { database, stores, authorization, siteCodeSecret, freeSpaces, prices, clock, prototypeMode } = dependencies;
  return new SiteRegistryService({
    database,
    places: stores.places,
    capacity: stores.capacity,
    calendar: stores.calendar,
    roadBlocks: stores.roadBlocks,
    authorization,
    codes: new SiteCodesService(new SiteCodeSigner(siteCodeSecret), prototypeMode === true),
    freeSpaces,
    prices,
    clock,
  });
}

/**
 * The SiteLocator port access control needs, read straight from this module's tables (P27 Q3). It exists so access
 * control can be built first, then handed to the registry, without either module importing the other in a circle.
 */
export function createSiteLocator(database: TableAccess, stores: SitesAndAreasStores): SiteLocator {
  return new PlacesLocator(database, stores.places);
}

/** The stores over the shared TableAccess (ADR-13): served by the PostgreSQL adapter (ADR-21). */
export function createSitesStores(): SitesAndAreasStores {
  return { places: new TablePlacesStore(), capacity: new TableCapacityStore(), calendar: new TableSiteCalendarStore(), roadBlocks: new TableRoadBlockStore() };
}

/** The operations this module registers with the entry point; the composition root calls this once (P4). */
export { sitesOperations as operations, type SitesOperationsDependencies } from './operations';
