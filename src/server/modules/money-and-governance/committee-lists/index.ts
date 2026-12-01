/**
 * Committee lists — owner: Karim (Teammate B), following the team work plan (ADR-27). May-fail set.
 * The read-only lists the committee screens show: sites by zone, and attendants with their name, site and licence
 * state. A member sees their own district, the Chair everything. Licences about to expire are Zeyad's existing
 * `GET /licence-expiry-flags`; members who waive often are `GET /committee/waiver-reviews` in waivers (ADR-29).
 */
import type { Operation } from '../../../shared/operation-contract';
import type { Authorization, PersonalData } from '../../identity-and-registry/accounts-and-access-control/index';
import type { LicensingAssignmentAttendance } from '../../identity-and-registry/licensing-assignment-attendance/index';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import { committeeAttendantsOperation, committeeSitesOperation } from './committee-lists-controller';

export interface CommitteeListsDependencies {
  readonly authorization: Pick<Authorization, 'may' | 'memberDistrictOf'>;
  /** Lino's logged name join (Rule F). */
  readonly personalData: Pick<PersonalData, 'readName'>;
  readonly sites: Pick<SiteRegistry, 'allSites'>;
  readonly licensing: {
    readonly licences: Pick<LicensingAssignmentAttendance['licences'], 'allLicences'>;
    readonly assignments: Pick<LicensingAssignmentAttendance['assignments'], 'siteOf'>;
  };
}

/** The operations this module registers with the entry point (P4), from the composition root's module dependencies. */
export function operations(dependencies: {
  readonly accounts: { readonly authorization: CommitteeListsDependencies['authorization']; readonly personalData: CommitteeListsDependencies['personalData'] };
  readonly siteRegistry: CommitteeListsDependencies['sites'];
  readonly licensing: CommitteeListsDependencies['licensing'];
}): readonly Operation[] {
  const lists: CommitteeListsDependencies = {
    authorization: dependencies.accounts.authorization,
    personalData: dependencies.accounts.personalData,
    sites: dependencies.siteRegistry,
    licensing: dependencies.licensing,
  };
  return [committeeSitesOperation(lists), committeeAttendantsOperation(lists)];
}

export {
  COMMITTEE_ATTENDANTS_OPERATION,
  COMMITTEE_SITES_OPERATION,
  type AttendantWithLicence,
  type ZoneWithSites,
} from './committee-lists-controller';
