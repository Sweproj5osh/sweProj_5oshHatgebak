import { describe, expect, it } from 'vitest';
import { seedCommitteeAndSite } from '../../../server/modules/money-and-governance/approvals/index';
import { FixedClock } from '../../../server/shared/clock';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor } from '../../../server/test-support/test-helpers';
import { ServerRefusedError } from '../server-call';
import { createSitesClient, localDateTimeFromText, outlineFromText } from './sites-client';

/**
 * The committee site screen's data layer over the composed application, in process (P12): the Chair builds a district,
 * a zone and a site; a member sees and changes only their own district. District 1, zone 1 and site 1 are seeded;
 * `chair-1` and `member-1` (district 1) are the people the test tokens name.
 */
const OUTLINE = '30.0630,31.2200; 30.0630,31.2204; 30.0634,31.2204; 30.0634,31.2200';

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(new Date('2026-12-01T10:00:00Z')) });
  await seedCommitteeAndSite(application.database);
  let serial = 0;
  const ids = () => `sites-client-${String((serial += 1)).padStart(4, '0')}`;
  const chair = createSitesClient(application.handle, tokenFor('chair'), ids);
  const member = createSitesClient(application.handle, tokenFor('member'), ids);
  return { chair, member };
}

describe('the committee site screen through its client', () => {
  it('the Chair creates a district, a zone and a site; the Chair sees every zone and the member only their own district', async () => {
    const { chair, member } = await setUp();

    const districtId = await chair.createDistrict('Dokki');
    const zoneId = await chair.createZone(districtId, 'Dokki zone 1');
    const siteId = await chair.createSite(zoneId, 'Tahrir Street', outlineFromText(OUTLINE) ?? [], 8);

    expect((await chair.zones()).map((zone) => zone.zoneId)).toEqual(['zone-1', zoneId]);
    expect((await chair.zones())[1]?.sites).toEqual([{ siteId, label: 'Tahrir Street' }]);
    expect((await member.zones()).map((zone) => zone.zoneId)).toEqual(['zone-1']);
  });

  it('changes a capacity with a reason, and shows the server\'s refusal without one', async () => {
    const { member } = await setUp();

    expect(await member.changeCapacity('site-1', 9, 'Two spaces repainted')).toBe(9);
    const refused = await member.changeCapacity('site-1', 7, ' ').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ServerRefusedError);
    expect(refused).toMatchObject({ status: 400, refusal: 'reason required' });
  });

  it('sets a site\'s weekly opening hours as typed, and shows the server\'s refusal of text that is not hours', async () => {
    const { member } = await setUp();

    await expect(member.setOpeningHours('site-1', 'daily 00:00-24:00')).resolves.toBeUndefined();
    const refused = await member.setOpeningHours('site-1', 'whenever').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ServerRefusedError);
    expect(refused).toMatchObject({ status: 400 });
  });

  it('declares a closure for an evening, in Cairo wall-clock time', async () => {
    const { member } = await setUp();
    const from = localDateTimeFromText('2026-12-20 18:00');
    const until = localDateTimeFromText('2026-12-20 23:00');

    expect(from).toEqual({ year: 2026, month: 12, day: 20, hour: 18, minute: 0 });
    expect(typeof (await member.declareSpecialEvent('site-1', 'closure', from ?? { year: 0, month: 0, day: 0, hour: 0, minute: 0 }, until ?? { year: 0, month: 0, day: 0, hour: 0, minute: 0 }, 'Football match'))).toBe('string');
  });

  it('reads an outline and a date as typed, and says no to text that is not one', () => {
    expect(outlineFromText('30.1,31.2; 30.2,31.3')).toEqual([{ latitude: 30.1, longitude: 31.2 }, { latitude: 30.2, longitude: 31.3 }]);
    expect(outlineFromText('30.1;31.2')).toBeUndefined();
    expect(localDateTimeFromText('20/12/2026 18:00')).toBeUndefined();
  });
});
