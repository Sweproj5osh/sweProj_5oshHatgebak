import { describe, expect, it } from 'vitest';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { Ticket } from '../../parking-and-prices/ticketing/index';
import type { Deposit } from '../cash-custody/index';
import { cairoMonthPeriod, createMoneyCheck, type MoneyCheckDependencies, type MoneyCheckFigures } from './index';

/**
 * The service alone, over stand-ins for the three modules it reads, so the arithmetic, the exclusions and the ranking
 * are proven without a database; money-check.test.ts proves the same figures end to end through the entry point.
 */
const NOVEMBER = cairoMonthPeriod(2026, 11);
const NO_TABLES = {} as TableAccess;

interface SiteNumbers {
  readonly closed: readonly Partial<Ticket>[];
  readonly paidInApp: number;
  readonly cashTicked: number;
  readonly depositsConfirmed: number;
  readonly deposits?: readonly Partial<Deposit>[];
}

function standIns(numbersBySite: Readonly<Record<string, SiteNumbers>>, sites: MoneyCheckDependencies['sites']): MoneyCheckDependencies {
  const numbers = (siteId: string): SiteNumbers => numbersBySite[siteId] ?? { closed: [], paidInApp: 0, cashTicked: 0, depositsConfirmed: 0 };
  return {
    database: NO_TABLES,
    tickets: { listClosedAt: async (_tables, siteId) => numbers(siteId).closed as Ticket[] },
    payments: {
      readsOver: () => ({
        paidInAppBetween: async (siteId) => numbers(siteId).paidInApp,
        cashTickedBetween: async (siteId) => numbers(siteId).cashTicked,
        paymentsForTicket: async () => [],
        cashDueForShift: async () => ({ attendantId: '', siteId: '', shiftDay: '', total: 0, payments: [] }),
      }),
    },
    cashCustody: {
      readsOver: () => ({
        confirmedDepositsBetween: async (siteId) => numbers(siteId).depositsConfirmed,
        depositsFor: async (siteId) => (numbers(siteId).deposits ?? []) as Deposit[],
        depositsOfAttendant: async () => [],
        depositsAtSite: async () => [],
      }),
    },
    sites,
  };
}

const twoDistricts: MoneyCheckDependencies['sites'] = {
  allSites: async () => [
    { siteId: 'calm', zoneId: 'zone-1', districtId: 'district-1', label: 'Calm street' },
    { siteId: 'leaky', zoneId: 'zone-1', districtId: 'district-1', label: 'Leaky street' },
    { siteId: 'far', zoneId: 'zone-2', districtId: 'district-2', label: 'Far street' },
  ],
  locateSite: async () => undefined,
};

const ticket = (fee: number, paymentStatus: Ticket['paymentStatus']): Partial<Ticket> => ({ fee, paymentStatus, state: 'closed', closedAt: '2026-11-10T10:00:00.000Z' });

describe('money check arithmetic (task C16)', () => {
  it('counts the fees of closed tickets as due except waived ones, and the gap is cash ticked minus deposits confirmed', async () => {
    const moneyCheck = createMoneyCheck(
      standIns({ calm: { closed: [ticket(10, 'paid'), ticket(15, 'unpaid'), ticket(50, 'waived'), ticket(5, 'disputed')], paidInApp: 10, cashTicked: 20, depositsConfirmed: 12 } }, twoDistricts),
    );
    expect(await moneyCheck.figuresFor('calm', NOVEMBER)).toEqual<MoneyCheckFigures>({ due: 30, paidInApp: 10, cashTicked: 20, depositsConfirmed: 12, gap: 8 });
  });

  it('answers zeros for a site with nothing in the period', async () => {
    const moneyCheck = createMoneyCheck(standIns({}, twoDistricts));
    expect(await moneyCheck.figuresFor('calm', NOVEMBER)).toEqual({ due: 0, paidInApp: 0, cashTicked: 0, depositsConfirmed: 0, gap: 0 });
  });
});

describe('dashboard scope and ranking (task C17)', () => {
  const numbers = {
    calm: { closed: [ticket(10, 'paid')], paidInApp: 10, cashTicked: 0, depositsConfirmed: 0 },
    leaky: { closed: [ticket(10, 'paid'), ticket(10, 'paid')], paidInApp: 0, cashTicked: 20, depositsConfirmed: 5 },
    far: { closed: [ticket(40, 'paid')], paidInApp: 0, cashTicked: 40, depositsConfirmed: 40 },
  };

  it('ranks sites inside a district and districts against each other by the biggest cash gap first', async () => {
    const view = await createMoneyCheck(standIns(numbers, twoDistricts)).dashboardFor({ role: 'chair' }, NOVEMBER);
    if (!view.ok) throw new Error(view.error);
    expect(view.value.districts.map((district) => district.districtId)).toEqual(['district-1', 'district-2']);
    expect(view.value.districts[0]?.sites.map((site) => site.siteId)).toEqual(['leaky', 'calm']);
    expect(view.value.districts[0]?.totals).toEqual({ due: 30, paidInApp: 10, cashTicked: 20, depositsConfirmed: 5, gap: 15 });
    expect(view.value.districts[1]?.totals).toEqual({ due: 40, paidInApp: 0, cashTicked: 40, depositsConfirmed: 40, gap: 0 });
  });

  it('shows a member only their district, the Chair one district when named, and nobody else anything', async () => {
    const moneyCheck = createMoneyCheck(standIns(numbers, twoDistricts));
    const member = await moneyCheck.dashboardFor({ role: 'member', districtId: 'district-2' }, NOVEMBER);
    const chairNaming = await moneyCheck.dashboardFor({ role: 'chair', districtId: 'district-2' }, NOVEMBER);
    const memberWithoutDistrict = await moneyCheck.dashboardFor({ role: 'member' }, NOVEMBER);
    const inspector = await moneyCheck.dashboardFor({ role: 'inspector', districtId: 'district-1' }, NOVEMBER);

    expect(member.ok && member.value.districts.map((district) => district.districtId)).toEqual(['district-2']);
    expect(chairNaming.ok && chairNaming.value.districts.map((district) => district.districtId)).toEqual(['district-2']);
    expect(memberWithoutDistrict).toEqual({ ok: false, error: 'committee only' });
    expect(inspector).toEqual({ ok: false, error: 'committee only' });
  });

  it('names the month and its bounds in the dashboard', async () => {
    const view = await createMoneyCheck(standIns({}, twoDistricts)).dashboardFor({ role: 'chair' }, NOVEMBER);
    expect(view.ok && { month: view.value.month, from: view.value.from, to: view.value.to }).toEqual({
      month: '2026-11',
      from: '2026-10-31T22:00:00.000Z',
      to: '2026-11-30T22:00:00.000Z',
    });
  });
});
