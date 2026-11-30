import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../server/shared/clock';
import { createAccountsStores } from '../../../server/modules/identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../../../server/modules/identity-and-registry/sites-and-areas/index';
import { createLicenceExpiryJob } from '../../../server/modules/foundation/signals/index';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../server/test-support/test-helpers';
import { ServerRefusedError, ServerTransportError } from '../server-call';
import { createInspectorClient, inspectorError } from './inspector-client';

const START = new Date('2026-11-06T10:05:00Z');
const DAY = 24 * 60 * 60 * 1000;
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
];

/**
 * The inspector client over the composed application, in process (P12): the priority list merging the three kinds of
 * flag, and the logged plate look-up. Site 1 lies in zone 1 of district 1; `inspector-1` is posted to zone 1.
 */
async function setUp() {
  const clock = new FixedClock(START);
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock });
  const { places } = createSitesStores();
  await places.addDistrict(application.database, { districtId: 'district-1', label: 'Zamalek' });
  await places.addZone(application.database, { zoneId: 'zone-1', districtId: 'district-1', label: 'Zamalek zone 1' });
  await places.addSite(application.database, { siteId: 'site-1', zoneId: 'zone-1', label: '26 July Street', outline: OUTLINE });
  const accounts = createAccountsStores();
  await accounts.people.add(application.database, { personId: 'inspector-1', role: 'inspector', status: 'active', erased: false });
  await accounts.accessFacts.update(application.database, 'inspector-1', (facts) => ({ ...facts, inspectorZoneId: 'zone-1' }));
  await accounts.people.add(application.database, { personId: 'driver-1', role: 'driver', status: 'active', erased: false });
  let serial = 1;
  const nextRequestId = () => `inspector-req-${String(serial++).padStart(4, '0')}`;
  const inspector = createInspectorClient(application.handle, tokenFor('inspector', { personId: 'inspector-1' }), nextRequestId);
  return { clock, application, inspector };
}

describe('the inspector priority list through the client', () => {
  it('merges a far-away scan and an expiring licence of the zone, newest first, and is refused for a zone that is not the inspector\'s', async () => {
    const { clock, application, inspector } = await setUp();
    const scanned = await application.handle(writeRequest('/tickets', 'driver', 'scan-far-0001', { siteId: 'site-1', carRef: 'car-far', entryCode: 'entry-site-1', latitude: 2, longitude: 0 }));
    expect(scanned.status).toBe(201);
    clock.advanceByMilliseconds(DAY);
    const expiry = createLicenceExpiryJob({
      database: application.database,
      licences: { allLicences: async () => [{ licenceId: 'licence-soon', attendantId: 'attendant-1', issuedAt: new Date(START.getTime() - 350 * DAY).toISOString(), state: 'valid' }] },
      placeOfAttendant: async () => ({ siteId: 'site-1', zoneId: 'zone-1', districtId: 'district-1' }),
      systemActions: application.systemActions,
      clock,
    });
    expect(await expiry.flagExpiring(clock.now())).toHaveLength(1);

    const list = await inspector.priorityList('zone-1');

    expect(list.map((flag) => flag.kind)).toEqual(['licence expiring', 'far-away scan']);
    expect(list[0]).toMatchObject({ attendantId: 'attendant-1', licenceId: 'licence-soon', siteId: 'site-1' });
    expect(list[1]).toMatchObject({ siteId: 'site-1', distanceMeters: 2000 });
    await expect(inspector.priorityList('zone-2')).rejects.toMatchObject({ refusal: 'not allowed here' });
  });

  it('looks a plate up through the logged join, which leaves one audit entry naming the inspector', async () => {
    const { application, inspector } = await setUp();
    const saved = await application.handle(writeRequest('/cars', 'driver', 'save-car-0001', { plate: 'ABC 123' }));
    expect(saved.status).toBe(201);
    const carRef = (saved.body as { carRef: string }).carRef;

    const plate = await inspector.lookUpPlate(carRef, 'site-1');

    expect(plate).toBe('ABC123');
    const reads = (await application.audit.readByScope({ personId: 'inspector-1', role: 'inspector' })).filter((entry) => entry.operation === 'personalData.lookUpPlate');
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({ personId: 'inspector-1', requestId: 'inspector-req-0001' });
    expect(JSON.stringify(reads[0]?.input)).not.toContain('ABC123');
    console.log('D7 report: plate reads logged / plate reads served 1 / 1');
  });

  it('turns a lost connection into the offline message and a refusal into the server\'s word', () => {
    expect(inspectorError(new ServerTransportError())).toBe('No connection. Nothing was sent; check the signal and try again.');
    expect(inspectorError(new ServerRefusedError(403, 'not allowed here'))).toBe('not allowed here');
  });
});
