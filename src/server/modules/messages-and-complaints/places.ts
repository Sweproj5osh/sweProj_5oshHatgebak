import type { DistrictId, SiteId, ZoneId } from '../../shared/identifiers';
import type { Scope, SiteLocator } from '../identity-and-registry/accounts-and-access-control/index';

/** Where a report or a complaint belongs, as far as it is known: a site lies in a zone, a zone in a district. */
export interface Place {
  readonly siteId?: SiteId;
  readonly zoneId?: ZoneId;
  readonly districtId?: DistrictId;
}

/** The place filled in from the site registry: a site's zone and district, a zone's district. */
export async function locate(places: Pick<SiteLocator, 'locateSite' | 'locateZone'>, scope: Scope): Promise<Place> {
  if (scope.siteId !== undefined) {
    const site = await places.locateSite(scope.siteId);
    return site === undefined ? { siteId: scope.siteId } : { siteId: scope.siteId, zoneId: site.zoneId, districtId: site.districtId };
  }
  if (scope.zoneId !== undefined) {
    const zone = await places.locateZone(scope.zoneId);
    return zone === undefined ? { zoneId: scope.zoneId } : { zoneId: scope.zoneId, districtId: zone.districtId };
  }
  return scope.districtId === undefined ? {} : { districtId: scope.districtId };
}

/** The narrowest scope a place names, for `Authorization.may`; a place that names nothing is system-wide (the Chair's). */
export function scopeOf(place: Place): Scope {
  if (place.siteId !== undefined) return { siteId: place.siteId };
  if (place.zoneId !== undefined) return { zoneId: place.zoneId };
  if (place.districtId !== undefined) return { districtId: place.districtId };
  return {};
}

/** The one place a staff-scoped list read names in its query (the pipeline has checked the reader's scope over it). */
export function placeAsked(query: Readonly<Record<string, string>>): Place | undefined {
  const { siteId, zoneId, districtId } = query;
  if (siteId !== undefined) return { siteId };
  if (zoneId !== undefined) return { zoneId };
  if (districtId !== undefined) return { districtId };
  return undefined;
}

/** Whether a located record lies inside the place a list read asked for. */
export function liesIn(record: Place, asked: Place): boolean {
  if (asked.siteId !== undefined) return record.siteId === asked.siteId;
  if (asked.zoneId !== undefined) return record.zoneId === asked.zoneId;
  return asked.districtId !== undefined && record.districtId === asked.districtId;
}

/** The fields whose value is known; a record never carries an explicit `undefined`. */
export function knownFields<Fields extends Record<string, unknown>>(fields: Fields): { [Name in keyof Fields]?: Exclude<Fields[Name], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as { [Name in keyof Fields]?: Exclude<Fields[Name], undefined> };
}
