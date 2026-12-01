import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import type { Role } from '../../../shared/identifiers';
import type { TableAccess } from '../../../shared/unit-of-work';
import { readRequest, testApplication, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { createSitesStores } from '../../identity-and-registry/sites-and-areas/index';
import { seedCommitteeAndSite } from '../../money-and-governance/approvals/index';
import { TableTicketStore, type Ticket } from '../../parking-and-prices/ticketing/index';
import { createRefusedScanCounter, REFUSED_SCANS_TABLE, type RankedSite, type SiteRefusals } from './index';

/**
 * SR9 and SR11 (ADR-32). The refused-scan counter keeps every driver scan the server refused, per site and Cairo day,
 * even though the refusal itself rolls back; the chosen-site rank orders the sites by the tickets closed there in a
 * month. The test application's ticketing ports call a code `entry-<site>` genuine and give every site five spaces.
 */
const NOW = new Date('2026-12-01T10:00:00Z');

async function setUp() {
  const application = testApplication({ clock: new FixedClock(NOW) });
  await seedCommitteeAndSite(application.database);
  let counter = 0;
  const write = (endpoint: string, body: Record<string, unknown>) => application.handle(writeRequest(endpoint, 'driver', `refused-scan-${(counter += 1)}`, body));
  const read = (role: Role, endpoint: string, query: Record<string, string>) => application.handle(readRequest(endpoint, tokenFor(role), query));
  return { application, write, read };
}

describe('the refused-scan counter (SR9)', () => {
  it('counts refused entry and exit scans at a known site, by refusal, and the refusals still leave no audit entry', async () => {
    const { application, write, read } = await setUp();
    expect((await write('/tickets', { siteId: 'site-1', carRef: 'car-1', entryCode: 'forged' })).status).toBe(403);
    const opened: string[] = [];
    for (let car = 1; car <= 5; car += 1) {
      const response = await write('/tickets', { siteId: 'site-1', carRef: `car-${car}`, entryCode: 'entry-site-1' });
      opened.push((response.body as { ticket: { ticketId: string } }).ticket.ticketId);
    }
    expect((await write('/tickets', { siteId: 'site-1', carRef: 'car-6', entryCode: 'entry-site-1' })).status).toBe(409);
    expect((await write('POST /tickets/:ticketId/closure', { ticketId: opened[0], exitCode: 'forged' })).status).toBe(403);
    expect((await write('POST /tickets/:ticketId/closure', { ticketId: 'no-such-ticket', exitCode: 'exit-site-1' })).status).toBeGreaterThanOrEqual(400);
    expect((await write('/tickets', { siteId: 'site-404', carRef: 'car-7', entryCode: 'forged' })).status).toBe(403);

    const listed = await read('member', '/refused-scans', { districtId: 'district-1' });
    expect(listed.body).toEqual({
      day: '2026-12-01',
      sites: [{ siteId: 'site-1', entry: 2, exit: 1, total: 3, byRefusal: { 'forged code': 2, 'site full': 1 } } satisfies SiteRefusals],
    });
    const entries = await application.audit.readByScope({ personId: 'chair-1', role: 'chair' });
    expect(entries.map((entry) => entry.operation)).toEqual(Array(5).fill('ticketing.openTicket'));
    expect((await read('inspector', '/refused-scans', { siteId: 'site-1', day: '2026-11-30' })).body).toEqual({ day: '2026-11-30', sites: [] });
    expect((await read('chair', '/refused-scans', { siteId: 'site-1', day: '1 Dec' })).status).toBe(400);
    expect((await read('chair', '/refused-scans', {})).status).toBe(400);
  });

  it('never changes the answer when counting fails: the failure is logged and the count skipped', async () => {
    const broken: TableAccess = {
      read: async () => undefined,
      list: async () => [],
      insert: async () => {
        throw new Error('database unreachable');
      },
      replace: async () => undefined,
      remove: async () => undefined,
    };
    const counter = createRefusedScanCounter({ database: broken, siteRegistry: { locateSite: async () => ({ zoneId: 'zone-1', districtId: 'district-1' }) }, clock: new FixedClock(NOW) });
    await expect(counter.count({ siteId: 'site-1', scan: 'entry', refusal: 'forged code' })).resolves.toBeUndefined();
  });

  it('keeps no row for a site nobody registered', async () => {
    const { application, write } = await setUp();
    await write('/tickets', { siteId: 'site-404', carRef: 'car-1', entryCode: 'forged' });
    expect(await application.database.list(REFUSED_SCANS_TABLE)).toEqual([]);
  });
});

describe('the chosen-site rank (SR11)', () => {
  it('ranks the sites of a place by the tickets closed there in the Cairo month, ties sharing a rank, with visits per space', async () => {
    const { application, read } = await setUp();
    const { database } = application;
    const { places, capacity } = createSitesStores();
    await places.addSite(database, { siteId: 'site-2', zoneId: 'zone-1', label: 'Hassan Sabry Street', outline: [] });
    await places.addSite(database, { siteId: 'site-3', zoneId: 'zone-1', label: 'Brazil Street', outline: [] });
    for (const [siteId, spaces] of [['site-1', 4], ['site-2', 2], ['site-3', 0]] as const) {
      await capacity.append(database, { siteId, capacity: spaces, reason: 'opening', changedBy: 'chair-1', changedAt: '2026-10-01T00:00:00.000Z' });
    }
    await closedTickets(database, 'site-1', ['2026-11-02T08:00:00.000Z', '2026-11-15T08:00:00.000Z', '2026-12-01T08:00:00.000Z']);
    await closedTickets(database, 'site-2', ['2026-11-03T08:00:00.000Z', '2026-11-30T21:30:00.000Z']);
    // 31 October 22:30 UTC is already 1 November in Cairo; 30 November 22:30 UTC is already December.
    await closedTickets(database, 'site-3', ['2026-10-31T22:30:00.000Z', '2026-11-30T22:30:00.000Z']);

    const ranking = await read('member', '/site-ranking', { districtId: 'district-1', month: '2026-11' });
    expect(ranking.status).toBe(200);
    const { month, sites } = ranking.body as { month: string; sites: RankedSite[] };
    expect(month).toBe('2026-11');
    expect(sites.map((site) => [site.rank, site.siteId, site.visits, site.capacity, site.visitsPerSpace])).toEqual([
      [1, 'site-1', 2, 4, 0.5],
      [1, 'site-2', 2, 2, 1],
      [3, 'site-3', 1, 0, null],
    ]);
    expect((await read('chair', '/site-ranking', { month: 'November' })).status).toBe(400);
    expect(((await read('chair', '/site-ranking', {})).body as { month: string }).month).toBe('2026-12');
  });
});

async function closedTickets(database: TableAccess, siteId: string, closedAts: readonly string[]): Promise<void> {
  const store = new TableTicketStore();
  for (const [index, closedAt] of closedAts.entries()) {
    const ticketId = `${siteId}-ticket-${index}`;
    const ticket: Ticket = {
      ticketId,
      siteId,
      driverRef: 'driver-1',
      carRef: `car-${ticketId}`,
      state: 'closed',
      paymentStatus: 'paid',
      openedAt: new Date(new Date(closedAt).getTime() - 60 * 60 * 1000).toISOString(),
      closedAt,
      fee: 10,
      assisted: false,
    };
    const opened = await store.openIfPossible(database, { requestKey: `ranking-${ticketId}`, ticket, capacity: 100 });
    if (!opened.ok) throw new Error(`could not seed ${ticketId}: ${opened.error}`);
  }
}
