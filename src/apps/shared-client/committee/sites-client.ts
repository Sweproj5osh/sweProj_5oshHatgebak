/**
 * The committee's site screen data layer (Karim's slice of the team work plan, screen 9): zones with their sites, and
 * the writes that create a district, a zone or a site, change a site's capacity and declare a special event. Every
 * rule (who may, which district, what is valid) is the server's (Rule A); this file only carries and reads.
 */
import type { RequestId } from '../../../server/shared/request-id';
import { asRecord, requiredList, requiredNumber, requiredString } from '../server-answer';
import { ServerCall, type EntryPointHandle } from '../server-call';
import {
  COMMITTEE_CAPACITY_CHANGE_PATH,
  COMMITTEE_CREATE_DISTRICT_PATH,
  COMMITTEE_CREATE_SITE_PATH,
  COMMITTEE_CREATE_ZONE_PATH,
  COMMITTEE_OPENING_HOURS_PATH,
  COMMITTEE_SITES_PATH,
  COMMITTEE_SPECIAL_EVENT_PATH,
} from './committee-routes';
import { KeptWrites } from './kept-writes';

export interface CommitteeZone {
  readonly zoneId: string;
  readonly districtId: string;
  readonly sites: readonly { readonly siteId: string; readonly label: string }[];
}

export interface MapPoint {
  readonly latitude: number;
  readonly longitude: number;
}

/** A Cairo wall-clock moment, the shape the server accepts for committee dates (F11: never an instant from a phone). */
export interface LocalDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

export type SpecialEventKind = 'closure' | 'free period';

export function createSitesClient(handle: EntryPointHandle, token: string, createRequestId?: () => RequestId) {
  const server = new ServerCall({ handle, token: () => token });
  const writes = new KeptWrites(server, createRequestId);

  return {
    async zones(): Promise<readonly CommitteeZone[]> {
      return requiredList(await server.read(COMMITTEE_SITES_PATH, {}), 'zones').map((value) => {
        const zone = asRecord(value);
        return {
          zoneId: requiredString(zone, 'zoneId'),
          districtId: requiredString(zone, 'districtId'),
          sites: requiredList(zone, 'sites').map((siteValue) => {
            const site = asRecord(siteValue);
            return { siteId: requiredString(site, 'siteId'), label: requiredString(site, 'label') };
          }),
        };
      });
    },
    async createDistrict(label: string): Promise<string> {
      return requiredString(await writes.send(COMMITTEE_CREATE_DISTRICT_PATH, { label }), 'districtId');
    },
    async createZone(districtId: string, label: string): Promise<string> {
      return requiredString(await writes.send(COMMITTEE_CREATE_ZONE_PATH, { districtId, label }), 'zoneId');
    },
    async createSite(zoneId: string, label: string, outline: readonly MapPoint[], capacity: number): Promise<string> {
      return requiredString(await writes.send(COMMITTEE_CREATE_SITE_PATH, { zoneId, label, outline, capacity }), 'siteId');
    },
    /** Answers the capacity the server now holds. */
    async changeCapacity(siteId: string, capacity: number, reason: string): Promise<number> {
      return requiredNumber(await writes.send(COMMITTEE_CAPACITY_CHANGE_PATH, { siteId, capacity, reason }), 'capacity');
    },
    /**
     * The site's weekly hours as the committee writes them, for example "sun-thu 08:00-22:00; fri 13:00-23:00";
     * "daily 00:00-24:00" is always open. A site with no hours declared is never open (task A9); the server parses them.
     */
    async setOpeningHours(siteId: string, hours: string): Promise<void> {
      await writes.send(COMMITTEE_OPENING_HOURS_PATH, { siteId, hours }, 'PUT');
    },
    /** Answers the new event's id. */
    async declareSpecialEvent(siteId: string, kind: SpecialEventKind, from: LocalDateTime, until: LocalDateTime, reason: string): Promise<string> {
      return requiredString(await writes.send(COMMITTEE_SPECIAL_EVENT_PATH, { siteId, kind, from, until, reason }), 'eventId');
    },
  };
}

export type SitesClient = ReturnType<typeof createSitesClient>;

/** "30.0624,31.2195; 30.0624,31.2199; …" as typed on the screen, or undefined when a pair is not two numbers. */
export function outlineFromText(text: string): readonly MapPoint[] | undefined {
  const pairs = text.split(';').map((pair) => pair.trim()).filter((pair) => pair !== '');
  const points = pairs.map((pair) => pair.split(',').map((part) => Number(part.trim())));
  if (points.some((point) => point.length !== 2 || point.some((number) => !Number.isFinite(number)))) {
    return undefined;
  }
  return points.map(([latitude, longitude]) => ({ latitude: latitude ?? Number.NaN, longitude: longitude ?? Number.NaN }));
}

/** "2026-12-20 18:00" as typed on the screen, or undefined when it is not that shape. The server checks the date itself. */
export function localDateTimeFromText(text: string): LocalDateTime | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text.trim());
  if (match === null) {
    return undefined;
  }
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (year === undefined || month === undefined || day === undefined || hour === undefined || minute === undefined) {
    return undefined;
  }
  return { year, month, day, hour, minute };
}
