import type { Clock } from '../../../shared/clock';
import type { SiteId } from '../../../shared/identifiers';
import { refuse, respond, type ReadOperation } from '../../../shared/operation-contract';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import { monthPeriodFrom, monthText } from '../../money-and-governance/money-check-dashboard/index';
import type { TicketStore } from '../../parking-and-prices/ticketing/index';

/**
 * The chosen-site rank (SR11, ADR-32): the sites drivers chose most in a Cairo month, counted as the tickets closed there
 * that month (completed visits), with visits per space as the turnover. Derived from the tickets on every read and never
 * stored (Rule G), so the committee sees demand when it sets prices and capacity.
 */
export const SITE_RANKING_OPERATION = 'signals.siteRanking';

export interface RankedSite {
  readonly rank: number;
  readonly siteId: SiteId;
  readonly zoneId: string;
  readonly districtId: string;
  readonly label: string;
  readonly visits: number;
  readonly capacity: number | null;
  /** Visits divided by the spaces, to two decimals; null for a site with no spaces. */
  readonly visitsPerSpace: number | null;
}

export interface SiteRankingDependencies {
  readonly siteRegistry: Pick<SiteRegistry, 'allSites' | 'capacityOf'>;
  readonly tickets: Pick<TicketStore, 'listClosedAt'>;
  readonly clock: Clock;
}

/** GET /site-ranking?districtId|zoneId&month=YYYY-MM: a member names their district; the Chair may name none for every site. */
export function readSiteRanking({ siteRegistry, tickets, clock }: SiteRankingDependencies): ReadOperation {
  return {
    kind: 'read',
    name: SITE_RANKING_OPERATION,
    method: 'GET',
    path: '/site-ranking',
    allowedRoles: ['member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }) {
      const period = monthPeriodFrom(query['month'], clock.now());
      if (period === undefined) {
        return { response: refuse(400, 'month must be YYYY-MM') };
      }
      const { zoneId, districtId } = query;
      const sites = (await siteRegistry.allSites()).filter((site) => (zoneId === undefined || site.zoneId === zoneId) && (districtId === undefined || site.districtId === districtId));
      const counted = await Promise.all(
        sites.map(async (site) => {
          const visits = (await tickets.listClosedAt(database, site.siteId, period.from, period.to)).length;
          const capacity = (await siteRegistry.capacityOf(site.siteId)) ?? null;
          const visitsPerSpace = capacity === null || capacity === 0 ? null : Math.round((visits / capacity) * 100) / 100;
          return { siteId: site.siteId, zoneId: site.zoneId, districtId: site.districtId, label: site.label, visits, capacity, visitsPerSpace };
        }),
      );
      counted.sort((left, right) => right.visits - left.visits || left.siteId.localeCompare(right.siteId));
      // Equal visits share a rank; the next rank counts every site above it (1, 1, 3).
      const ranked: RankedSite[] = counted.map((site) => ({ rank: 1 + counted.filter((other) => other.visits > site.visits).length, ...site }));
      return { response: respond(200, { month: monthText(period), sites: ranked }) };
    },
  };
}
