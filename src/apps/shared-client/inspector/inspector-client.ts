/**
 * The inspector's data layer for the priority list and the plate look-up (task D7, Zeyad's slice of the team work
 * plan). The list is the three kinds of flag the server raises for a zone, merged and newest first; the plate look-up
 * is the server's logged join (Rule F), so it carries a request id and leaves one audit entry naming the inspector.
 * The app holds no business rule (Rule A): every flag and every plate comes from the server.
 */
import { RequestIdKeeper } from '../request-id';
import { asRecord, optionalString, requiredList, requiredNumber, requiredString, type ServerAnswer } from '../server-answer';
import { ServerCall, ServerRefusedError, ServerTransportError, type EntryPointHandle } from '../server-call';
import { INSPECTOR_FAR_AWAY_SCAN_FLAGS_PATH, INSPECTOR_LICENCE_EXPIRY_FLAGS_PATH, INSPECTOR_OFF_SITE_FLAGS_PATH, INSPECTOR_PLATE_PATH } from './inspector-routes';

export type FlagKind = 'off site' | 'far-away scan' | 'licence expiring';

/** One line of the priority list: what was flagged, where, and when the server raised it. */
export interface PriorityFlag {
  readonly kind: FlagKind;
  readonly raisedAt: string;
  readonly siteId?: string;
  readonly attendantId?: string;
  readonly ticketId?: string;
  readonly licenceId?: string;
  readonly distanceMeters?: number;
  readonly expiresAt?: string;
}

export function createInspectorClient(handle: EntryPointHandle, token: string, createRequestId: () => string) {
  const server = new ServerCall({ handle, token: () => token });
  const plateRequests = new RequestIdKeeper(createRequestId);

  async function flagsOf(path: string, zoneId: string): Promise<readonly ServerAnswer[]> {
    return requiredList(await server.read(path, { zoneId }), 'flags').map(asRecord);
  }

  return {
    /** The zone's flags of every kind, newest first. A kind the server cannot list yet is left out, the others still show. */
    async priorityList(zoneId: string): Promise<readonly PriorityFlag[]> {
      const [offSite, farAway, expiring] = await Promise.all([
        flagsOf(INSPECTOR_OFF_SITE_FLAGS_PATH, zoneId).then((flags) => flags.map(readOffSiteFlag)),
        flagsOf(INSPECTOR_FAR_AWAY_SCAN_FLAGS_PATH, zoneId).then((flags) => flags.map(readFarAwayFlag)),
        flagsOf(INSPECTOR_LICENCE_EXPIRY_FLAGS_PATH, zoneId).then((flags) => flags.map(readExpiryFlag)),
      ]);
      return [...offSite, ...farAway, ...expiring].sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));
    },
    /** The plate of a car seen at a site: a logged read, one request id per look-up until the server answers. */
    async lookUpPlate(carRef: string, siteId: string): Promise<string> {
      const requestId = plateRequests.idFor(JSON.stringify([carRef, siteId]));
      try {
        const answer = await server.loggedRead(INSPECTOR_PLATE_PATH, { carRef, siteId }, requestId);
        plateRequests.settle();
        return requiredString(answer, 'plate');
      } catch (error) {
        if (error instanceof ServerRefusedError && error.status < 500) plateRequests.settle();
        throw error;
      }
    },
  };
}

export type InspectorClient = ReturnType<typeof createInspectorClient>;

/** What the screen shows for a failure: a lost connection says so plainly and nothing is kept on the phone (ADR-09). */
export function inspectorError(error: unknown): string {
  if (error instanceof ServerTransportError) return 'No connection. Nothing was sent; check the signal and try again.';
  if (error instanceof ServerRefusedError && error.refusal.startsWith('no operation at')) return 'This action is unavailable on the server.';
  if (error instanceof ServerRefusedError) return error.refusal;
  return 'The request could not be completed.';
}

function readOffSiteFlag(flag: ServerAnswer): PriorityFlag {
  return { kind: 'off site', raisedAt: requiredString(flag, 'raisedAt'), siteId: requiredString(flag, 'siteId'), attendantId: requiredString(flag, 'attendantId') };
}

function readFarAwayFlag(flag: ServerAnswer): PriorityFlag {
  return {
    kind: 'far-away scan',
    raisedAt: requiredString(flag, 'raisedAt'),
    siteId: requiredString(flag, 'siteId'),
    ticketId: requiredString(flag, 'ticketId'),
    distanceMeters: requiredNumber(flag, 'distanceMeters'),
  };
}

function readExpiryFlag(flag: ServerAnswer): PriorityFlag {
  const place = flag['place'];
  const siteId = typeof place === 'object' && place !== null ? optionalString(asRecord(place), 'siteId') : undefined;
  return {
    kind: 'licence expiring',
    raisedAt: requiredString(flag, 'raisedAt'),
    licenceId: requiredString(flag, 'licenceId'),
    attendantId: requiredString(flag, 'attendantId'),
    expiresAt: requiredString(flag, 'expiresAt'),
    ...(siteId === undefined ? {} : { siteId }),
  };
}
