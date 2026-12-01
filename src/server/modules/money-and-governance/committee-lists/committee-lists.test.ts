import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import type { PersonId, SiteId } from '../../../shared/identifiers';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { loggedReadRequest, readRequest, TEST_TOKEN_SECRET, tokenFor } from '../../../test-support/test-helpers';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../../identity-and-registry/sites-and-areas/index';
import { seedCommitteeAndSite } from '../approvals/index';
import type { AttendantWithLicence, ZoneWithSites } from './index';

/**
 * The committee lists (team work plan, step 7): sites by zone and attendants with name, site and licence state. The
 * Chair sees every district, a member only their own; showing names is a logged read with one audit entry.
 * District 1 holds zone-1 and site-1; district 2 holds zone-2 and site-2.
 */
const NOW = new Date('2026-12-01T10:00:00Z');

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  const { database, moduleDependencies } = application;
  await seedCommitteeAndSite(database);
  const { places } = createSitesStores();
  await places.addDistrict(database, { districtId: 'district-2', label: 'Dokki' });
  await places.addZone(database, { zoneId: 'zone-2', districtId: 'district-2', label: 'Dokki zone 1' });
  await places.addSite(database, { siteId: 'site-2', zoneId: 'zone-2', label: 'Tahrir Street', outline: [] });
  const licensedAttendant = async (phone: string, name: string, siteId: SiteId): Promise<PersonId> => {
    const created = await moduleDependencies.accounts.personalData.createPerson('chair-1', 'attendant', phone, name);
    if (!created.ok) {
      throw new Error(`could not create the attendant ${name}: ${created.error}`);
    }
    const assigned = await moduleDependencies.licensing.assignments.assignAttendantToSite('chair-1', created.value, siteId, 'morning');
    const issued = await moduleDependencies.licensing.licences.issueLicence('chair-1', created.value);
    if (!assigned.ok || !issued.ok) {
      throw new Error(`could not assign and license ${name}`);
    }
    return created.value;
  };
  const sayed = await licensedAttendant('01012345671', 'Sayed Ali', 'site-1');
  const hoda = await licensedAttendant('01012345672', 'Hoda Hassan', 'site-2');
  return { application, sayed, hoda };
}

const zonesIn = (response: { body: unknown }) => (response.body as { zones: ZoneWithSites[] }).zones;
const attendantsIn = (response: { body: unknown }) => (response.body as { attendants: AttendantWithLicence[] }).attendants;

describe('committee lists through the entry point', () => {
  it('sites by zone: the Chair sees every district, a member only their own', async () => {
    const { application } = await setUp();

    const asChair = await application.handle(readRequest('/committee/sites', tokenFor('chair')));
    const asMember = await application.handle(readRequest('/committee/sites', tokenFor('member')));

    expect(asChair.status).toBe(200);
    expect(zonesIn(asChair).map((zone) => zone.zoneId).sort()).toEqual(['zone-1', 'zone-2']);
    expect(zonesIn(asMember)).toEqual([{ zoneId: 'zone-1', districtId: 'district-1', sites: [{ siteId: 'site-1', label: '26 July Street' }] }]);
  });

  it('attendants with name, site and licence state; a member sees only their district; one logged entry names them', async () => {
    const { application, sayed, hoda } = await setUp();

    const asChair = await application.handle(loggedReadRequest('/committee/attendants', 'chair', 'request-list-0001'));
    const asMember = await application.handle(loggedReadRequest('/committee/attendants', 'member', 'request-list-0002'));

    expect(asChair.status).toBe(200);
    expect(attendantsIn(asChair).map((attendant) => [attendant.name, attendant.siteId, attendant.licenceState])).toEqual([
      ['Sayed Ali', 'site-1', 'valid'],
      ['Hoda Hassan', 'site-2', 'valid'],
    ]);
    expect(attendantsIn(asMember).map((attendant) => attendant.attendantId)).toEqual([sayed]);
    const entries = (await application.audit.readByScope({ personId: 'chair-1', role: 'chair' })).filter((row) => row.operation === 'committeeLists.attendants');
    expect(entries).toHaveLength(2);
    expect(entries[0]?.subjectPersonIds).toEqual([sayed, hoda]);
  });

  it('an erased attendant is listed without a name', async () => {
    const { application, sayed } = await setUp();
    await createAccountsStores().people.markErased(application.database, sayed);

    const asChair = await application.handle(loggedReadRequest('/committee/attendants', 'chair', 'request-list-0003'));

    expect(attendantsIn(asChair).find((attendant) => attendant.attendantId === sayed)?.name).toBeNull();
  });

  it('refuses a driver, an attendant and an inspector', async () => {
    const { application } = await setUp();

    for (const role of ['driver', 'attendant', 'inspector'] as const) {
      expect((await application.handle(readRequest('/committee/sites', tokenFor(role)))).status).toBe(403);
      expect((await application.handle(loggedReadRequest('/committee/attendants', role, `request-list-${role}`))).status).toBe(403);
    }
  });
});
