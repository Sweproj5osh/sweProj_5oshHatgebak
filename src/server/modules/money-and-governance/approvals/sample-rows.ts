import type { Clock } from '../../../shared/clock';
import type { PersonId, Role } from '../../../shared/identifiers';
import type { TableAccess } from '../../../shared/unit-of-work';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../../identity-and-registry/sites-and-areas/index';
import { APPROVAL_REQUESTS_TABLE } from './approval-desk';
import type { ApprovalRequest } from './index';

/**
 * What the sample bodies of this module's writes name (`examples.valid`), so the audit-coverage harness (F5, P26 Q10)
 * can run them: `site-1` in `zone-1` of `district-1`, the Chair `chair-1`, the member `member-1` of that district (the
 * harness signs its tokens as `<role>-1`), and one pending price request filed by the member. Seeded through the owning
 * modules' own stores, as cash custody seeds its samples.
 */
export const SAMPLE_SITE = 'site-1';
export const SAMPLE_ZONE = 'zone-1';
export const SAMPLE_DISTRICT = 'district-1';
export const SAMPLE_CHAIR = 'chair-1';
export const SAMPLE_MEMBER = 'member-1';
export const SAMPLE_APPROVAL_REQUEST = 'approval-sample';

type SampleSeeder = (database: TableAccess) => Promise<void>;

/** District 1 with zone 1 and site 1, the Chair, and member 1 of district 1, unless they exist already. */
export async function seedCommitteeAndSite(database: TableAccess): Promise<void> {
  const { places } = createSitesStores();
  if ((await places.district(database, SAMPLE_DISTRICT)) === undefined) {
    await places.addDistrict(database, { districtId: SAMPLE_DISTRICT, label: 'Zamalek' });
  }
  if ((await places.zone(database, SAMPLE_ZONE)) === undefined) {
    await places.addZone(database, { zoneId: SAMPLE_ZONE, districtId: SAMPLE_DISTRICT, label: 'Zamalek zone 1' });
  }
  if ((await places.site(database, SAMPLE_SITE)) === undefined) {
    await places.addSite(database, { siteId: SAMPLE_SITE, zoneId: SAMPLE_ZONE, label: '26 July Street', outline: [] });
  }
  await addPersonOnce(database, SAMPLE_CHAIR, 'chair');
  await addPersonOnce(database, SAMPLE_MEMBER, 'member');
  await createAccountsStores().accessFacts.update(database, SAMPLE_MEMBER, (facts) => ({ ...facts, memberDistrictId: SAMPLE_DISTRICT }));
}

/** The committee and the site, and one pending price request by member 1, for the sample approval and rejection. */
export function seedPendingSampleRequest(clock: Clock): SampleSeeder {
  return async (database) => {
    await seedCommitteeAndSite(database);
    if ((await database.read(APPROVAL_REQUESTS_TABLE, SAMPLE_APPROVAL_REQUEST)) !== undefined) {
      return;
    }
    const request: ApprovalRequest = {
      kind: 'price change',
      change: { siteId: SAMPLE_SITE, firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50 },
      approvalRequestId: SAMPLE_APPROVAL_REQUEST,
      requestId: 'approvals-sample-request',
      requesterId: SAMPLE_MEMBER,
      reason: 'Fuel costs went up',
      state: 'pending',
      filedAt: clock.now().toISOString(),
    };
    await database.insert(APPROVAL_REQUESTS_TABLE, request.approvalRequestId, request);
  };
}

async function addPersonOnce(database: TableAccess, personId: PersonId, role: Role): Promise<void> {
  const accounts = createAccountsStores();
  if ((await accounts.people.find(database, personId)) === undefined) {
    await accounts.people.add(database, { personId, role, status: 'active', erased: false });
  }
}
