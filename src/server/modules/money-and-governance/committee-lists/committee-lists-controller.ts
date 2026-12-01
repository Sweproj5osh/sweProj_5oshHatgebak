import type { DistrictId, LicenceId, PersonId, SiteId, ZoneId } from '../../../shared/identifiers';
import { respond, type ReadOperation, type ReadOutcome } from '../../../shared/operation-contract';
import type { LicenceState } from '../../identity-and-registry/licensing-assignment-attendance/index';
import type { CommitteeListsDependencies } from './index';

export const COMMITTEE_SITES_OPERATION = 'committeeLists.sites';
export const COMMITTEE_ATTENDANTS_OPERATION = 'committeeLists.attendants';

/** One zone with its sites, for the committee's site screen. */
export interface ZoneWithSites {
  readonly zoneId: ZoneId;
  readonly districtId: DistrictId;
  readonly sites: readonly { readonly siteId: SiteId; readonly label: string }[];
}

/** One attendant as the committee sees them: the name (a logged join), the site, and the latest licence's state. */
export interface AttendantWithLicence {
  readonly attendantId: PersonId;
  /** Null when the name cannot be shown (the person was erased). */
  readonly name: string | null;
  readonly siteId: SiteId | null;
  readonly licenceId: LicenceId;
  readonly licenceState: LicenceState;
}

/**
 * GET /committee/sites: every site grouped by zone, for the Chair; only the sites of their own district for a member.
 * Zones and sites in the registry's order.
 */
export function committeeSitesOperation(dependencies: CommitteeListsDependencies): ReadOperation {
  return {
    kind: 'read',
    name: COMMITTEE_SITES_OPERATION,
    method: 'GET',
    path: '/committee/sites',
    allowedRoles: ['member', 'chair'],
    scope: 'own',
    async handle({ actor }): Promise<ReadOutcome> {
      const district = actor.role === 'chair' ? undefined : await dependencies.authorization.memberDistrictOf(actor.personId);
      const sites = (await dependencies.sites.allSites()).filter((site) => actor.role === 'chair' || (district !== undefined && site.districtId === district));
      const zones = new Map<ZoneId, { zoneId: ZoneId; districtId: DistrictId; sites: { siteId: SiteId; label: string }[] }>();
      for (const site of sites) {
        const zone = zones.get(site.zoneId) ?? { zoneId: site.zoneId, districtId: site.districtId, sites: [] };
        zone.sites.push({ siteId: site.siteId, label: site.label });
        zones.set(site.zoneId, zone);
      }
      const answer: readonly ZoneWithSites[] = [...zones.values()];
      return { response: respond(200, { zones: answer }) };
    },
  };
}

/**
 * GET /committee/attendants: every licensed attendant the reader has scope over (the Chair all; a member those working
 * at a site in their district), with their name, site and latest licence's state. Showing a name is a logged join
 * (Rule F): the pipeline writes one audit entry naming the attendants listed. Attendants never licensed are not listed.
 */
export function committeeAttendantsOperation(dependencies: CommitteeListsDependencies): ReadOperation {
  return {
    kind: 'read',
    name: COMMITTEE_ATTENDANTS_OPERATION,
    method: 'GET',
    path: '/committee/attendants',
    allowedRoles: ['member', 'chair'],
    scope: 'own',
    logged: true,
    audit: { touchesPersonalData: true },
    async handle({ actor }): Promise<ReadOutcome> {
      const latestLicenceOf = new Map<PersonId, { licenceId: LicenceId; state: LicenceState }>();
      for (const licence of await dependencies.licensing.licences.allLicences()) {
        latestLicenceOf.set(licence.attendantId, { licenceId: licence.licenceId, state: licence.state });
      }
      const attendants: AttendantWithLicence[] = [];
      for (const [attendantId, licence] of latestLicenceOf) {
        const siteId = await dependencies.licensing.assignments.siteOf(attendantId);
        const place = siteId === undefined ? {} : { siteId };
        if (!(await dependencies.authorization.may(actor.personId, COMMITTEE_ATTENDANTS_OPERATION, place))) {
          continue;
        }
        const name = await dependencies.personalData.readName({ reader: actor.personId, personId: attendantId, ...place });
        attendants.push({ attendantId, name: name.ok ? name.value : null, siteId: siteId ?? null, licenceId: licence.licenceId, licenceState: licence.state });
      }
      return { response: respond(200, { attendants }), audit: { subjectPersonIds: attendants.map((attendant) => attendant.attendantId) } };
    },
  };
}
