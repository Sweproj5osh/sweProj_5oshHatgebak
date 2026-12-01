import type { DistrictId, SiteId } from '../../../shared/identifiers';
import { fail, succeed, type Result } from '../../../shared/result';
import type { SiteSummary } from '../../identity-and-registry/sites-and-areas/index';
import type { Ticket } from '../../parking-and-prices/ticketing/index';
import { monthText, type MonthPeriod } from './cairo-month';
import type {
  ClosedTicketLine,
  DashboardRefusal,
  DashboardViewer,
  DistrictMoneyCheck,
  MoneyCheck,
  MoneyCheckDashboard,
  MoneyCheckDependencies,
  MoneyCheckFigures,
  SiteMoneyCheck,
  SiteMoneyCheckDetail,
} from './index';

const NOTHING: MoneyCheckFigures = { due: 0, paidInApp: 0, cashTicked: 0, depositsConfirmed: 0, gap: 0 };

/**
 * Task C16: for a site and a period, money due, paid in the app, ticked as cash, deposited and confirmed, and the gap,
 * each read from the module that owns it and never stored. Task C17: a member sees their district, the Chair every
 * district (or the one named), nobody else anything. Ranking: the biggest cash gap first, then the most due.
 */
export class MoneyCheckService implements MoneyCheck {
  constructor(private readonly dependencies: MoneyCheckDependencies) {}

  async figuresFor(siteId: SiteId, period: MonthPeriod): Promise<MoneyCheckFigures> {
    const { database, tickets, payments, cashCustody } = this.dependencies;
    const paymentReads = payments.readsOver(database);
    const [closed, paidInApp, cashTicked, depositsConfirmed] = await Promise.all([
      tickets.listClosedAt(database, siteId, period.from, period.to),
      paymentReads.paidInAppBetween(siteId, period.from, period.to),
      paymentReads.cashTickedBetween(siteId, period.from, period.to),
      cashCustody.readsOver(database).confirmedDepositsBetween(siteId, period.from, period.to),
    ]);
    return { due: feesDue(closed), paidInApp, cashTicked, depositsConfirmed, gap: cashTicked - depositsConfirmed };
  }

  async dashboardFor(viewer: DashboardViewer, period: MonthPeriod): Promise<Result<MoneyCheckDashboard, DashboardRefusal>> {
    const visible = visibleDistrict(viewer);
    if (visible === 'none') {
      return fail('committee only');
    }
    const sites = (await this.dependencies.sites.allSites()).filter((site) => visible === 'every district' || site.districtId === visible);
    const checked = await Promise.all(sites.map(async (site) => ({ ...site, figures: await this.figuresFor(site.siteId, period) })));
    const districts = groupByDistrict(checked).sort(byBiggestGap((district) => district.totals));
    return succeed({ month: monthText(period), from: period.from.toISOString(), to: period.to.toISOString(), districts });
  }

  async siteDetail(siteId: SiteId, period: MonthPeriod): Promise<SiteMoneyCheckDetail | undefined> {
    const site = (await this.dependencies.sites.allSites()).find((candidate) => candidate.siteId === siteId);
    if (site === undefined) {
      return undefined;
    }
    const { database, tickets, cashCustody } = this.dependencies;
    const [figures, closed, deposits] = await Promise.all([
      this.figuresFor(siteId, period),
      tickets.listClosedAt(database, siteId, period.from, period.to),
      cashCustody.readsOver(database).depositsFor(siteId, period.from, period.to),
    ]);
    return { month: monthText(period), from: period.from.toISOString(), to: period.to.toISOString(), site, figures, tickets: closed.map(ticketLine), deposits };
  }
}

/** A member sees their own district; the Chair every district, or just the one the request names. */
function visibleDistrict(viewer: DashboardViewer): DistrictId | 'every district' | 'none' {
  if (viewer.role === 'chair') {
    return viewer.districtId ?? 'every district';
  }
  if (viewer.role === 'member') {
    return viewer.districtId ?? 'none';
  }
  return 'none';
}

/** The fees of the closed tickets that are still owed or were paid; a waived ticket owes nothing. */
function feesDue(closed: readonly Ticket[]): number {
  return closed.filter((ticket) => ticket.paymentStatus !== 'waived').reduce((sum, ticket) => sum + (ticket.fee ?? 0), 0);
}

function groupByDistrict(sites: readonly SiteMoneyCheck[]): DistrictMoneyCheck[] {
  const byDistrict = new Map<DistrictId, SiteMoneyCheck[]>();
  for (const site of sites) {
    byDistrict.set(site.districtId, [...(byDistrict.get(site.districtId) ?? []), site]);
  }
  return [...byDistrict.entries()].map(([districtId, districtSites]) => ({
    districtId,
    totals: districtSites.map((site) => site.figures).reduce(addFigures, NOTHING),
    sites: [...districtSites].sort(byBiggestGap((site) => site.figures)),
  }));
}

function addFigures(a: MoneyCheckFigures, b: MoneyCheckFigures): MoneyCheckFigures {
  return {
    due: a.due + b.due,
    paidInApp: a.paidInApp + b.paidInApp,
    cashTicked: a.cashTicked + b.cashTicked,
    depositsConfirmed: a.depositsConfirmed + b.depositsConfirmed,
    gap: a.gap + b.gap,
  };
}

function byBiggestGap<Item>(figuresOf: (item: Item) => MoneyCheckFigures): (a: Item, b: Item) => number {
  return (a, b) => figuresOf(b).gap - figuresOf(a).gap || figuresOf(b).due - figuresOf(a).due;
}

function ticketLine(ticket: Ticket): ClosedTicketLine {
  return { ticketId: ticket.ticketId, closedAt: ticket.closedAt ?? '', fee: ticket.fee ?? 0, paymentStatus: ticket.paymentStatus, assisted: ticket.assisted };
}

export type { SiteSummary };
