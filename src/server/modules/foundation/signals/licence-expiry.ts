import type { Clock } from '../../../shared/clock';
import type { DistrictId, LicenceId, PersonId, SiteId, ZoneId } from '../../../shared/identifiers';
import { refuse, respond, type ReadOperation } from '../../../shared/operation-contract';
import type { SystemActions } from '../../../shared/system-action';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { IssuedLicence } from '../../identity-and-registry/licensing-assignment-attendance/index';
import type { ScheduledJob } from '../scheduler/index';

export const FLAG_EXPIRING_LICENCES_OPERATION = 'licences.flagExpiring';
export const LICENCE_EXPIRY_FLAGS_TABLE = 'foundation_licence_expiry_flags';

/** A licence is valid this long from its issue. Engineering default until the committee rules (the licence row holds no expiry yet). */
export const LICENCE_VALID_MONTHS = 12;

/** The flag is raised this many days before the licence expires, so the committee can renew in time. */
export const LICENCE_EXPIRY_WARNING_DAYS = 30;

/** Expiry is checked once a day. */
export const FLAG_EXPIRING_LICENCES_EVERY_MILLISECONDS = 24 * 60 * 60 * 1000;

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Where an attendant works, as far as it is known: the site, its zone and its district. */
export interface AttendantPlace {
  readonly siteId: SiteId;
  readonly zoneId: ZoneId;
  readonly districtId: DistrictId;
}

/** A flag on the committee's and the inspector's lists: a valid licence that expires within the warning period. */
export interface LicenceExpiryFlag {
  readonly licenceId: LicenceId;
  readonly attendantId: PersonId;
  readonly expiresAt: string;
  readonly raisedAt: string;
  readonly place?: AttendantPlace;
}

export interface LicenceExpiryJobDependencies {
  /** The committed tables, to see which licences are already flagged before the unit of work opens. */
  readonly database: TableAccess;
  readonly licences: { allLicences(): Promise<readonly IssuedLicence[]> };
  /** The attendant's site, zone and district, or undefined for an attendant assigned nowhere. */
  readonly placeOfAttendant: (attendantId: PersonId) => Promise<AttendantPlace | undefined>;
  readonly systemActions: SystemActions;
  readonly clock: Clock;
}

export interface LicenceExpiryJob extends ScheduledJob {
  /** One run, for the scheduler and for tests: the flags raised. */
  flagExpiring(dueAt: Date): Promise<readonly LicenceExpiryFlag[]>;
}

/**
 * Raises a flag for every valid licence that expires within LICENCE_EXPIRY_WARNING_DAYS, once per licence, as one
 * audited action of the system actor naming the attendants concerned. A suspended or revoked licence is never flagged;
 * a licence already flagged is left alone. A run that raises nothing leaves no entry.
 */
export function createLicenceExpiryJob(dependencies: LicenceExpiryJobDependencies): LicenceExpiryJob {
  const { database, licences, placeOfAttendant, systemActions, clock } = dependencies;

  async function flagExpiring(dueAt: Date): Promise<readonly LicenceExpiryFlag[]> {
    const now = clock.now();
    const alreadyFlagged = new Set((await database.list<LicenceExpiryFlag>(LICENCE_EXPIRY_FLAGS_TABLE)).map((flag) => flag.licenceId));
    const expiring = (await licences.allLicences()).filter((licence) => licence.state === 'valid' && !alreadyFlagged.has(licence.licenceId) && expiresSoon(licence, now));
    if (expiring.length === 0) {
      return [];
    }
    const flags = await Promise.all(expiring.map((licence) => flagFor(licence, now)));
    const response = await systemActions.run({
      operationName: FLAG_EXPIRING_LICENCES_OPERATION,
      requestId: `system-flag-expiring-licences-${dueAt.getTime()}`,
      input: { validMonths: LICENCE_VALID_MONTHS, warningDays: LICENCE_EXPIRY_WARNING_DAYS, licences: flags.map((flag) => flag.licenceId) },
      async run(transaction) {
        for (const flag of flags) {
          await transaction.insert(LICENCE_EXPIRY_FLAGS_TABLE, flag.licenceId, flag);
        }
        return { response: respond(200, { flagged: flags.length }), audit: { subjectPersonIds: flags.map((flag) => flag.attendantId) } };
      },
    });
    if (response.status >= 500) {
      throw new Error(`flagging expiring licences failed: ${JSON.stringify(response.body)}`);
    }
    return response.status === 200 ? flags : [];
  }

  async function flagFor(licence: IssuedLicence, now: Date): Promise<LicenceExpiryFlag> {
    const place = await placeOfAttendant(licence.attendantId);
    const flag: LicenceExpiryFlag = { licenceId: licence.licenceId, attendantId: licence.attendantId, expiresAt: expiryOf(licence).toISOString(), raisedAt: now.toISOString() };
    return place === undefined ? flag : { ...flag, place };
  }

  return {
    name: FLAG_EXPIRING_LICENCES_OPERATION,
    nextDueAfter: (after) => new Date(after.getTime() + FLAG_EXPIRING_LICENCES_EVERY_MILLISECONDS),
    async run(dueAt) {
      await flagExpiring(dueAt);
    },
    flagExpiring,
  };
}

/** The read: GET /licence-expiry-flags?siteId|zoneId|districtId, the flags inside the place the query names, soonest expiry first. */
export function readLicenceExpiryFlags(): ReadOperation {
  return {
    kind: 'read',
    name: 'signals.licenceExpiryFlags',
    method: 'GET',
    path: '/licence-expiry-flags',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const inside = placeFilter(query);
      if (inside === undefined) {
        return { response: refuse(400, 'name the siteId, zoneId or districtId to list') };
      }
      const flags = (await database.list<LicenceExpiryFlag>(LICENCE_EXPIRY_FLAGS_TABLE))
        .filter(inside)
        .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
      return { response: respond(200, { flags }) };
    },
  };
}

function placeFilter(query: Readonly<Record<string, string>>): ((flag: LicenceExpiryFlag) => boolean) | undefined {
  const { siteId, zoneId, districtId } = query;
  if (siteId !== undefined) return (flag) => flag.place?.siteId === siteId;
  if (zoneId !== undefined) return (flag) => flag.place?.zoneId === zoneId;
  if (districtId !== undefined) return (flag) => flag.place?.districtId === districtId;
  return undefined;
}

export function expiryOf(licence: Pick<IssuedLicence, 'issuedAt'>): Date {
  const expiry = new Date(licence.issuedAt);
  expiry.setUTCMonth(expiry.getUTCMonth() + LICENCE_VALID_MONTHS);
  return expiry;
}

function expiresSoon(licence: IssuedLicence, now: Date): boolean {
  return expiryOf(licence).getTime() - now.getTime() <= LICENCE_EXPIRY_WARNING_DAYS * MILLISECONDS_PER_DAY;
}
