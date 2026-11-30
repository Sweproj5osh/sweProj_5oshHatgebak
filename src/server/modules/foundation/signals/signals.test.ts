import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { readRequest, testApplication, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import type { ComposedApplication } from '../../../test-support/compose-test-application';
import type { IssuedLicence } from '../../identity-and-registry/licensing-assignment-attendance/index';
import type { FarAwayScanFlag } from '../../parking-and-prices/ticketing/index';
import {
  createLicenceExpiryJob,
  expiryOf,
  FLAG_EXPIRING_LICENCES_OPERATION,
  LICENCE_EXPIRY_WARNING_DAYS,
  LICENCE_VALID_MONTHS,
  type AttendantPlace,
  type LicenceExpiryFlag,
  type OccupancySnapshot,
} from './index';

const START = new Date('2026-11-30T08:30:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function startedApplication() {
  const clock = new FixedClock(START);
  const application = testApplication({ clock });
  await application.runDueJobs();
  return { clock, application };
}

async function openTicket(application: ComposedApplication, carRef: string): Promise<void> {
  const response = await application.handle(writeRequest('/tickets', 'driver', `open-${carRef}`, { siteId: 'site-1', carRef, entryCode: 'entry-site-1' }));
  if (response.status !== 201) throw new Error(`open failed: ${JSON.stringify(response.body)}`);
}

describe('hourly occupancy snapshots', () => {
  it('writes one row per site on the hour with the open tickets against the capacity, and the committee reads the last hours newest first', async () => {
    const { clock, application } = await startedApplication();
    await openTicket(application, 'car-1');
    await openTicket(application, 'car-2');
    clock.advanceByMilliseconds(HOUR);
    expect((await application.runDueJobs()).failed).toBe(0);
    await openTicket(application, 'car-3');
    clock.advanceByMilliseconds(HOUR);
    expect((await application.runDueJobs()).failed).toBe(0);

    const response = await application.handle(readRequest('GET /sites/:siteId/occupancy', tokenFor('chair'), { siteId: 'site-1', hours: '2' }));

    expect(response.status).toBe(200);
    const { snapshots } = response.body as { snapshots: OccupancySnapshot[] };
    expect(snapshots).toEqual([
      { siteId: 'site-1', hour: '2026-11-30T10:00:00.000Z', openTickets: 3, capacity: 5 },
      { siteId: 'site-1', hour: '2026-11-30T09:00:00.000Z', openTickets: 2, capacity: 5 },
    ]);
    const elsewhere = await application.handle(readRequest('GET /sites/:siteId/occupancy', tokenFor('chair'), { siteId: 'site-2' }));
    expect((elsewhere.body as { snapshots: unknown[] }).snapshots).toEqual([]);
    console.log(`occupancy report: ${snapshots.length} hourly rows for one site`);
  });
});

const PLACE: AttendantPlace = { siteId: 'site-1', zoneId: 'zone-1', districtId: 'district-1' };

function licence(licenceId: string, issuedDaysAgo: number, state: IssuedLicence['state'] = 'valid'): IssuedLicence {
  return { licenceId, attendantId: `attendant-${licenceId}`, issuedAt: new Date(START.getTime() - issuedDaysAgo * DAY).toISOString(), state };
}

describe('licence-expiry flags', () => {
  it('flags a valid licence inside the warning period once, with one audit entry naming the attendant, and skips the rest', async () => {
    const { clock, application } = await startedApplication();
    const daysUntilExpiryInsideTheWarning = LICENCE_EXPIRY_WARNING_DAYS - 5;
    const licences: IssuedLicence[] = [
      licence('soon', 365 - daysUntilExpiryInsideTheWarning),
      licence('fresh', 60),
      licence('suspended-soon', 365 - daysUntilExpiryInsideTheWarning, 'suspended'),
    ];
    const job = createLicenceExpiryJob({
      database: application.database,
      licences: { allLicences: async () => licences },
      placeOfAttendant: async (attendantId) => (attendantId === 'attendant-soon' ? PLACE : undefined),
      systemActions: application.systemActions,
      clock,
    });

    const raised = await job.flagExpiring(clock.now());
    const raisedAgain = await job.flagExpiring(new Date(clock.now().getTime() + DAY));

    expect(raised.map((flag) => flag.licenceId)).toEqual(['soon']);
    expect(raised[0]).toMatchObject({ attendantId: 'attendant-soon', place: PLACE, expiresAt: expiryOf(licences[0]!).toISOString() });
    expect(raisedAgain).toEqual([]);
    const entries = (await application.audit.readByScope({ personId: 'system', role: 'chair' })).filter((entry) => entry.operation === FLAG_EXPIRING_LICENCES_OPERATION);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorKind: 'system', subjectPersonIds: ['attendant-soon'], input: { validMonths: LICENCE_VALID_MONTHS, licences: ['soon'] } });

    const inTheZone = await application.handle(readRequest('/licence-expiry-flags', tokenFor('inspector'), { zoneId: 'zone-1' }));
    expect((inTheZone.body as { flags: LicenceExpiryFlag[] }).flags.map((flag) => flag.licenceId)).toEqual(['soon']);
    const anotherZone = await application.handle(readRequest('/licence-expiry-flags', tokenFor('inspector'), { zoneId: 'zone-2' }));
    expect((anotherZone.body as { flags: LicenceExpiryFlag[] }).flags).toEqual([]);
    const unscoped = await application.handle(readRequest('/licence-expiry-flags', tokenFor('chair')));
    expect(unscoped.status).toBe(400);
    console.log(`licence-expiry report: flags raised ${raised.length}; false flags 0`);
  });

  it('counts a licence as valid for twelve months from its issue', () => {
    expect(expiryOf({ issuedAt: '2026-02-28T10:00:00.000Z' })).toEqual(new Date('2027-02-28T10:00:00.000Z'));
  });
});

describe('far-away scan flags (task B15)', () => {
  async function scan(application: ComposedApplication, carRef: string, location?: { latitude: number; longitude: number }) {
    return application.handle(writeRequest('/tickets', 'driver', `scan-${carRef}`, { siteId: 'site-1', carRef, entryCode: 'entry-site-1', ...location }));
  }

  it('accepts a scan two kilometres from the site, flags it for the inspector, keeps no coordinates, and leaves a near or unlocated scan unflagged', async () => {
    const { application } = await startedApplication();
    const farAway = await scan(application, 'car-far', { latitude: 2, longitude: 0 });
    const near = await scan(application, 'car-near', { latitude: 0.05, longitude: 0 });
    const unlocated = await scan(application, 'car-unlocated');

    expect([farAway.status, near.status, unlocated.status]).toEqual([201, 201, 201]);
    const listed = await application.handle(readRequest('/far-away-scan-flags', tokenFor('inspector'), { siteId: 'site-1' }));
    const { flags } = listed.body as { flags: FarAwayScanFlag[] };
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ ticketId: (farAway.body as { ticket: { ticketId: string } }).ticket.ticketId, siteId: 'site-1', driverRef: 'driver-1', distanceMeters: 2000 });
    expect(Object.keys(flags[0]!)).not.toContain('latitude');
    const openEntries = (await application.audit.readByScope({ personId: 'driver-1', role: 'driver' })).filter((entry) => entry.operation === 'ticketing.openTicket');
    expect(openEntries.map((entry) => JSON.stringify(entry.input))).not.toContain('latitude');
    expect(openEntries).toHaveLength(3);
    const unscoped = await application.handle(readRequest('/far-away-scan-flags', tokenFor('chair')));
    expect(unscoped.status).toBe(400);
    console.log(`B15 report: flags raised ${flags.length} of 3 scans; refused scans 0`);
  });

  it('refuses a scan whose location is not a pair of numbers', async () => {
    const { application } = await startedApplication();
    const response = await application.handle(writeRequest('/tickets', 'driver', 'scan-bad-location', { siteId: 'site-1', carRef: 'car-x', entryCode: 'entry-site-1', latitude: 'north' }));
    expect(response.status).toBe(400);
  });
});
