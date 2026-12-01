import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { readRequest, testApplication, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import type { ComposedApplication } from '../../../test-support/compose-test-application';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../../identity-and-registry/sites-and-areas/index';
import type { Ticket } from '../../parking-and-prices/ticketing/index';
import { cairoMonthPeriod, monthPeriodFrom, type MoneyCheckDashboard, type SiteMoneyCheckDetail } from './index';

/** 30 November 2026, 08:00 in Cairo (06:00 UTC): well inside the Cairo month of November. */
const START = new Date('2026-11-30T06:00:00Z');
const HOUR = 60 * 60 * 1000;
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
];

/** Two districts with one site each, read by the real registry; an inspector posted to zone 1, so a deposit there can be confirmed. */
async function seedPlaces(application: ComposedApplication): Promise<void> {
  const { places } = createSitesStores();
  const database = application.database;
  await places.addDistrict(database, { districtId: 'district-1', label: 'Zamalek' });
  await places.addZone(database, { zoneId: 'zone-1', districtId: 'district-1', label: 'Zamalek zone 1' });
  await places.addSite(database, { siteId: 'site-1', zoneId: 'zone-1', label: '26 July Street', outline: OUTLINE });
  await places.addDistrict(database, { districtId: 'district-2', label: 'Maadi' });
  await places.addZone(database, { zoneId: 'zone-2', districtId: 'district-2', label: 'Maadi zone 1' });
  await places.addSite(database, { siteId: 'site-2', zoneId: 'zone-2', label: 'Road 9', outline: OUTLINE });
  const accounts = createAccountsStores();
  await accounts.people.add(database, { personId: 'inspector-1', role: 'inspector', status: 'active', erased: false });
  await accounts.accessFacts.update(database, 'inspector-1', (facts) => ({ ...facts, inspectorZoneId: 'zone-1' }));
}

/** One write through the entry point; anything but a success (200 or 201) fails the test with the server's answer. */
async function write(application: ComposedApplication, line: string, role: 'driver' | 'attendant' | 'inspector', requestId: string, body: Record<string, unknown>) {
  const response = await application.handle(writeRequest(line, role, requestId, body));
  if (response.status !== 200 && response.status !== 201) throw new Error(`${line} answered ${response.status}: ${JSON.stringify(response.body)}`);
  return response.body as Record<string, unknown>;
}

/** A November with two closed tickets of 10 pounds at site 1: one paid in the app, one ticked as cash, and 7 pounds deposited and confirmed. */
async function novemberAtSiteOne() {
  const clock = new FixedClock(START);
  const application = testApplication({ clock });
  await seedPlaces(application);
  await application.moduleDependencies.prices.applyApprovedVersion(
    { versionId: 'price-1', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
    'approval-1',
  );
  const open = async (carRef: string) => ((await write(application, '/tickets', 'driver', `open-${carRef}`, { siteId: 'site-1', carRef, entryCode: 'entry-site-1' })) as { ticket: Ticket }).ticket;
  const close = (ticket: Ticket) => write(application, 'POST /tickets/:ticketId/closure', 'driver', `close-${ticket.ticketId}`, { ticketId: ticket.ticketId, exitCode: 'exit-site-1' });
  const inApp = await open('car-app');
  const inCash = await open('car-cash');
  clock.advanceByMilliseconds(HOUR);
  await close(inApp);
  await close(inCash);
  await write(application, '/payments', 'driver', 'pay-in-app-0001', { ticketId: inApp.ticketId });
  await write(application, '/cash-ticks', 'attendant', 'tick-cash-0001', { ticketId: inCash.ticketId });
  const deposit = (await write(application, '/deposits', 'attendant', 'deposit-0001', { amount: 7 })) as { deposit: { depositId: string } };
  const confirmation = await application.handle({
    ...writeRequest('POST /deposits/:depositId/confirmation', 'inspector', 'confirm-0001', { depositId: deposit.deposit.depositId }),
    headers: { authorization: `Bearer ${tokenFor('inspector', { personId: 'inspector-1' })}`, 'x-request-id': 'confirm-0001' },
  });
  if (confirmation.status !== 200) throw new Error(`confirmation answered ${confirmation.status}: ${JSON.stringify(confirmation.body)}`);
  return { clock, application, inApp, inCash };
}

const SITE_ONE_FIGURES = { due: 20, paidInApp: 10, cashTicked: 10, depositsConfirmed: 7, gap: 3 };
const NOTHING = { due: 0, paidInApp: 0, cashTicked: 0, depositsConfirmed: 0, gap: 0 };

describe('the money check (task C16)', () => {
  it('adds up due, paid in the app, cash ticked, deposits confirmed and the gap for a site and a month, storing nothing', async () => {
    const { application } = await novemberAtSiteOne();
    const november = cairoMonthPeriod(2026, 11);

    const figures = await application.moduleDependencies.moneyCheck.figuresFor('site-1', november);
    const elsewhere = await application.moduleDependencies.moneyCheck.figuresFor('site-2', november);
    const october = await application.moduleDependencies.moneyCheck.figuresFor('site-1', cairoMonthPeriod(2026, 10));

    expect(figures).toEqual(SITE_ONE_FIGURES);
    expect(elsewhere).toEqual(NOTHING);
    expect(october).toEqual(NOTHING);
    const tables = await application.database.list('money_check');
    expect(tables).toEqual([]);
    console.log('C16 report: 2 tickets, 1 app payment, 1 cash tick, 1 confirmed deposit → the five numbers add up; no new table');
  });

  it('shows a member their district, the Chair every district ranked by the cash gap, and an attendant nothing (task C17)', async () => {
    const { application } = await novemberAtSiteOne();

    const member = await application.handle(readRequest('/money-check', tokenFor('member', { districtId: 'district-1' }), { month: '2026-11', districtId: 'district-1' }));
    const chair = await application.handle(readRequest('/money-check', tokenFor('chair')));
    const attendant = await application.handle(readRequest('/money-check', tokenFor('attendant'), { districtId: 'district-1' }));

    expect(member.status).toBe(200);
    const memberView = member.body as MoneyCheckDashboard;
    expect(memberView.month).toBe('2026-11');
    expect(memberView.districts).toHaveLength(1);
    expect(memberView.districts[0]).toMatchObject({ districtId: 'district-1', totals: SITE_ONE_FIGURES });
    expect(memberView.districts[0]?.sites[0]).toMatchObject({ siteId: 'site-1', label: '26 July Street', zoneId: 'zone-1', figures: SITE_ONE_FIGURES });

    expect(chair.status).toBe(200);
    const chairView = chair.body as MoneyCheckDashboard;
    expect(chairView.districts.map((district) => district.districtId)).toEqual(['district-1', 'district-2']);
    expect(chairView.districts[1]).toMatchObject({ totals: NOTHING, sites: [{ siteId: 'site-2', figures: NOTHING }] });
    expect(attendant.status).toBe(403);
    console.log('C17 report: three tokens → member sees one district, Chair sees two, attendant refused');
  });

  it('refuses a month that is not YYYY-MM and defaults to the current Cairo month', async () => {
    const { application } = await novemberAtSiteOne();
    expect((await application.handle(readRequest('/money-check', tokenFor('chair'), { month: '2026-13' }))).status).toBe(400);
    expect((await application.handle(readRequest('/money-check', tokenFor('chair'), { month: 'november' }))).status).toBe(400);
    const current = (await application.handle(readRequest('/money-check', tokenFor('chair')))).body as MoneyCheckDashboard;
    expect(current.month).toBe('2026-11');
  });

  it('drills a site down to the tickets closed and the deposits recorded in the month', async () => {
    const { application, inApp, inCash } = await novemberAtSiteOne();

    const response = await application.handle(readRequest('GET /sites/:siteId/money-check', tokenFor('chair'), { siteId: 'site-1', month: '2026-11' }));
    const unknown = await application.handle(readRequest('GET /sites/:siteId/money-check', tokenFor('chair'), { siteId: 'site-9' }));

    expect(response.status).toBe(200);
    const detail = response.body as SiteMoneyCheckDetail;
    expect(detail.site).toEqual({ siteId: 'site-1', zoneId: 'zone-1', districtId: 'district-1', label: '26 July Street' });
    expect(detail.figures).toEqual(SITE_ONE_FIGURES);
    expect(detail.tickets).toEqual([
      { ticketId: inApp.ticketId, closedAt: '2026-11-30T07:00:00.000Z', fee: 10, paymentStatus: 'paid', assisted: false },
      { ticketId: inCash.ticketId, closedAt: '2026-11-30T07:00:00.000Z', fee: 10, paymentStatus: 'paid', assisted: false },
    ]);
    expect(detail.deposits).toHaveLength(1);
    expect(detail.deposits[0]).toMatchObject({ siteId: 'site-1', amount: 7, state: 'confirmed' });
    expect(unknown.status).toBe(404);
  });

  it('exports the dashboard as a file, one row per site', async () => {
    const { application } = await novemberAtSiteOne();
    const response = await application.handle(readRequest('/money-check/export.csv', tokenFor('chair'), { month: '2026-11' }));
    expect(response.status).toBe(200);
    expect(response.body).toBe(
      'month,districtId,zoneId,siteId,label,due,paidInApp,cashTicked,depositsConfirmed,gap\r\n' +
        '2026-11,district-1,zone-1,site-1,26 July Street,20,10,10,7,3\r\n' +
        '2026-11,district-2,zone-2,site-2,Road 9,0,0,0,0,0\r\n',
    );
  });
});

describe('Cairo calendar months', () => {
  it('runs from local midnight in Cairo, two hours behind UTC in winter and three in summer', () => {
    expect(cairoMonthPeriod(2026, 11)).toMatchObject({ from: new Date('2026-10-31T22:00:00Z'), to: new Date('2026-11-30T22:00:00Z') });
    expect(cairoMonthPeriod(2026, 7)).toMatchObject({ from: new Date('2026-06-30T21:00:00Z'), to: new Date('2026-07-31T21:00:00Z') });
    expect(cairoMonthPeriod(2026, 12).to).toEqual(new Date('2026-12-31T22:00:00Z'));
  });

  it('reads YYYY-MM, falls back to the month the server clock is in, and rejects nonsense', () => {
    expect(monthPeriodFrom('2026-02', START)).toMatchObject({ year: 2026, month: 2 });
    expect(monthPeriodFrom(undefined, new Date('2026-11-30T22:30:00Z'))).toMatchObject({ year: 2026, month: 12 });
    expect(monthPeriodFrom('2026-00', START)).toBeUndefined();
    expect(monthPeriodFrom('26-11', START)).toBeUndefined();
  });
});
