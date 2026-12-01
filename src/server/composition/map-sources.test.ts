import { describe, expect, it } from 'vitest';
import type { Ticket } from '../modules/parking-and-prices/ticketing/index';
import { TableTicketStore } from '../modules/parking-and-prices/ticketing/index';
import { FixedClock } from '../shared/clock';
import { composeTestApplication } from '../test-support/compose-test-application';
import { readRequest, TEST_TOKEN_SECRET, tokenFor } from '../test-support/test-helpers';

/**
 * Team work plan step 8: the driver's map asks the composed sources, not placeholders.
 * The first-hour fee is the committee's price version valid now; the band is the site's capacity minus its open
 * tickets. A site the committee has not priced shows no fee, and nothing is reported as failed.
 */
const NOW = new Date('2026-12-01T10:00:00Z');
const POINT = { latitude: 30.0626, longitude: 31.2197 };
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2195 },
];

interface MapSite {
  readonly siteId: string;
  readonly band: string;
  readonly firstHourFee: number | null;
}

async function siteWithFiveSpaces() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  const { accounts, siteRegistry } = application.moduleDependencies;
  const chair = await accounts.bootstrapChair('01000000000', 'The Chair');
  if (!chair.ok) {
    throw new Error(`could not create the Chair: ${chair.error}`);
  }
  const district = await siteRegistry.createDistrict(chair.value, 'Zamalek');
  const zone = district.ok ? await siteRegistry.createZone(chair.value, district.value, 'Zamalek zone 1') : district;
  const site = zone.ok ? await siteRegistry.createSite(chair.value, zone.value, '26 July Street', OUTLINE, 5) : zone;
  if (!site.ok) {
    throw new Error(`could not create the site: ${site.error}`);
  }
  const map = async () => {
    const answer = await application.handle(readRequest('/sites', tokenFor('driver'), { latitude: String(POINT.latitude), longitude: String(POINT.longitude), radius: '500' }));
    return (answer.body as { sites: MapSite[] }).sites;
  };
  return { application, siteId: site.value, map };
}

async function parkCars(application: Awaited<ReturnType<typeof siteWithFiveSpaces>>['application'], siteId: string, count: number): Promise<void> {
  const store = new TableTicketStore();
  for (let number = 1; number <= count; number += 1) {
    const ticket: Ticket = { ticketId: `ticket-${number}`, siteId, driverRef: `driver-${number}`, carRef: `car-${number}`, state: 'open', paymentStatus: 'unpaid', openedAt: NOW.toISOString(), assisted: false };
    const opened = await store.openIfPossible(application.database, { requestKey: `map-test-${number}`, ticket, capacity: 5 });
    if (!opened.ok) {
      throw new Error(`could not park car ${number}: ${opened.error}`);
    }
  }
}

describe('the driver map reads the composed ticket count and price list', () => {
  it('shows the approved first-hour fee and "few" when 3 of 5 spaces are taken', async () => {
    const { application, siteId, map } = await siteWithFiveSpaces();
    const applied = await application.moduleDependencies.prices.applyApprovedVersion(
      { versionId: 'price-1', siteId, firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
      'approval-1',
    );
    expect(applied).toEqual({ applied: true });
    await parkCars(application, siteId, 3);

    expect(await map()).toMatchObject([{ siteId, firstHourFee: 10, band: 'few' }]);
  });

  it('shows "full" when every space is taken, and no fee for a site without a price', async () => {
    const { application, siteId, map } = await siteWithFiveSpaces();
    await parkCars(application, siteId, 5);

    expect(await map()).toMatchObject([{ siteId, firstHourFee: null, band: 'full' }]);
  });
});
