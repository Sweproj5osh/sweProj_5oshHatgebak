import type { DistrictId, SiteId, ZoneId } from '../../../shared/identifiers';
import { refuse, respond, type ReadOperation } from '../../../shared/operation-contract';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { FarAwayScanFlag, FarAwayScanFlags } from '../../parking-and-prices/ticketing/index';

export const FAR_AWAY_SCAN_FLAGS_TABLE = 'foundation_far_away_scan_flags';

/** The flags ticketing raises for a scan far from its site (task B15), written in the opening's own unit of work. */
export function createFarAwayScanFlags(): FarAwayScanFlags {
  return {
    raise: (tables, flag) => tables.insert(FAR_AWAY_SCAN_FLAGS_TABLE, flag.ticketId, flag),
  };
}

export interface FarAwayScanReadDependencies {
  /** The zone and district a site belongs to, so an inspector or a member lists the flags of their place. */
  readonly siteRegistry: { locateSite(siteId: SiteId): Promise<{ readonly zoneId: ZoneId; readonly districtId: DistrictId } | undefined> };
}

/** The read: GET /far-away-scan-flags?siteId|zoneId|districtId, newest first, for someone with scope over the place named. */
export function readFarAwayScanFlags({ siteRegistry }: FarAwayScanReadDependencies): ReadOperation {
  return {
    kind: 'read',
    name: 'signals.farAwayScanFlags',
    method: 'GET',
    path: '/far-away-scan-flags',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const asked = placeAsked(query);
      if (asked === undefined) {
        return { response: refuse(400, 'name the siteId, zoneId or districtId to list') };
      }
      const flags = await database.list<FarAwayScanFlag>(FAR_AWAY_SCAN_FLAGS_TABLE);
      const inside = await Promise.all(flags.map((flag) => isInside(flag, asked, siteRegistry)));
      const listed = flags.filter((_, index) => inside[index]).sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));
      return { response: respond(200, { flags: listed }) };
    },
  };
}

type PlaceAsked = { readonly siteId: SiteId } | { readonly zoneId: ZoneId } | { readonly districtId: DistrictId };

function placeAsked(query: Readonly<Record<string, string>>): PlaceAsked | undefined {
  const { siteId, zoneId, districtId } = query;
  if (siteId !== undefined) return { siteId };
  if (zoneId !== undefined) return { zoneId };
  if (districtId !== undefined) return { districtId };
  return undefined;
}

async function isInside(flag: FarAwayScanFlag, asked: PlaceAsked, siteRegistry: FarAwayScanReadDependencies['siteRegistry']): Promise<boolean> {
  if ('siteId' in asked) {
    return flag.siteId === asked.siteId;
  }
  const located = await siteRegistry.locateSite(flag.siteId);
  if (located === undefined) {
    return false;
  }
  return 'zoneId' in asked ? located.zoneId === asked.zoneId : located.districtId === asked.districtId;
}
