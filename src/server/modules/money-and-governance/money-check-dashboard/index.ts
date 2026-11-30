/**
 * Money Check & Dashboard — owner: the team, Zeyad's slice of the work plan (Area 4 by origin, ADR-27). May-fail set.
 * Money due versus collected per site and Cairo calendar month, read from ticketing, payments and cash custody; owns
 * no table and stores nothing (Rule G: the tickets, payments and deposits are the truth). The dashboard shows a member
 * their district and the Chair every district, ranked by the cash gap; a site drills down to its tickets and deposits.
 */
import type { DistrictId, Role, SiteId, ZoneId } from '../../../shared/identifiers';
import type { Operation } from '../../../shared/operation-contract';
import type { Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { SiteSummary } from '../../identity-and-registry/sites-and-areas/index';
import type { Ticket, TicketStore } from '../../parking-and-prices/ticketing/index';
import type { CashCustody, Deposit } from '../cash-custody/index';
import type { Payments } from '../payments/index';
import type { MonthPeriod } from './cairo-month';
import { moneyCheckOperations } from './money-check-controller';
import { MoneyCheckService } from './money-check-service';

export { cairoMonthPeriod, monthPeriodFrom, monthText, type MonthPeriod } from './cairo-month';

/** The five numbers of task C16 for one site and one period. */
export interface MoneyCheckFigures {
  /** The fees of the tickets closed in the period, except waived ones. */
  readonly due: number;
  readonly paidInApp: number;
  readonly cashTicked: number;
  readonly depositsConfirmed: number;
  /** Cash ticked minus deposits confirmed: cash the attendants still hold, or never handed in. */
  readonly gap: number;
}

export interface SiteMoneyCheck extends SiteSummary {
  readonly figures: MoneyCheckFigures;
}

/** One district's sites, the biggest cash gap first, and their totals. */
export interface DistrictMoneyCheck {
  readonly districtId: DistrictId;
  readonly totals: MoneyCheckFigures;
  readonly sites: readonly SiteMoneyCheck[];
}

/** What the committee sees (task C17): the districts the viewer may see, the biggest cash gap first. */
export interface MoneyCheckDashboard {
  readonly month: string;
  readonly from: string;
  readonly to: string;
  readonly districts: readonly DistrictMoneyCheck[];
}

/** One site's figures with the records behind them: the tickets closed and the deposits recorded in the period. */
export interface SiteMoneyCheckDetail {
  readonly month: string;
  readonly from: string;
  readonly to: string;
  readonly site: SiteSummary;
  readonly figures: MoneyCheckFigures;
  readonly tickets: readonly ClosedTicketLine[];
  readonly deposits: readonly Deposit[];
}

export interface ClosedTicketLine {
  readonly ticketId: string;
  readonly closedAt: string;
  readonly fee: number;
  readonly paymentStatus: Ticket['paymentStatus'];
  readonly assisted: boolean;
}

/** Who asks for the dashboard: a member sees their district, the Chair every district or the one named. */
export interface DashboardViewer {
  readonly role: Role;
  readonly districtId?: DistrictId;
}

export type DashboardRefusal = 'committee only';

export interface MoneyCheck {
  figuresFor(siteId: SiteId, period: MonthPeriod): Promise<MoneyCheckFigures>;
  dashboardFor(viewer: DashboardViewer, period: MonthPeriod): Promise<Result<MoneyCheckDashboard, DashboardRefusal>>;
  /** undefined for a site the registry does not know. */
  siteDetail(siteId: SiteId, period: MonthPeriod): Promise<SiteMoneyCheckDetail | undefined>;
}

/** What this component needs from the others; the composition root fills it (P4). Everything is read from the committed tables. */
export interface MoneyCheckDependencies {
  readonly database: TableAccess;
  readonly tickets: Pick<TicketStore, 'listClosedAt'>;
  readonly payments: Pick<Payments, 'readsOver'>;
  readonly cashCustody: Pick<CashCustody, 'readsOver'>;
  readonly sites: { allSites(): Promise<readonly SiteSummary[]>; locateSite(siteId: SiteId): Promise<{ readonly zoneId: ZoneId; readonly districtId: DistrictId } | undefined> };
}

/** The composition root builds the money check through this one function; nothing else constructs its internals. */
export function createMoneyCheck(dependencies: MoneyCheckDependencies): MoneyCheck {
  return new MoneyCheckService(dependencies);
}

export interface MoneyCheckOperationsDependencies {
  readonly moneyCheck: MoneyCheck;
  readonly clock: { now(): Date };
}

/** The reads this component answers; the composition root calls this once and registers the result (P4). */
export function operations(dependencies: MoneyCheckOperationsDependencies): readonly Operation[] {
  return moneyCheckOperations(dependencies);
}
