/**
 * Price history — owner: Amina (Area 4, Teammate C), per the team work plan. Must-stay-on set (it only reads).
 * The committee's dated prices as anyone with a token may read them: the version in force now and every version a site
 * has had. The arithmetic and the versions themselves stay in Committee Prices (F1: that component imports nothing, so
 * its endpoints live here); writes come only from Approvals through `PriceList.applyApprovedVersion`.
 */
import { ALL_ROLES } from '../../../shared/identifiers';
import type { Clock } from '../../../shared/clock';
import { refuse, respond, type Operation, type ReadOperation, type ReadOutcome } from '../../../shared/operation-contract';
import type { PriceList, PriceVersion } from '../../parking-and-prices/committee-prices/index';

export const PRICE_HISTORY_OPERATION = 'prices.history';
export const CURRENT_PRICE_OPERATION = 'prices.current';

export interface PriceHistory {
  readonly siteId: string;
  /** The version in force now by the server clock; absent when the site has no price yet or none has started. */
  readonly current?: PriceVersion;
  /** Every version, earliest start first. */
  readonly versions: readonly PriceVersion[];
}

export interface PriceHistoryDependencies {
  readonly prices: Pick<PriceList, 'versionValidAt' | 'versionsFor'>;
  readonly clock: Clock;
}

/** GET /sites/:siteId/prices: the whole history with the version in force now; a site with no price answers an empty history. */
export function priceHistoryOperation(dependencies: PriceHistoryDependencies): ReadOperation {
  return {
    kind: 'read',
    name: PRICE_HISTORY_OPERATION,
    method: 'GET',
    path: '/sites/:siteId/prices',
    allowedRoles: ALL_ROLES,
    scope: 'open',
    async handle({ query }): Promise<ReadOutcome> {
      const siteId = query['siteId'] ?? '';
      const [lookup, versions] = await Promise.all([dependencies.prices.versionValidAt(siteId, dependencies.clock.now()), dependencies.prices.versionsFor(siteId)]);
      const history: PriceHistory = { siteId, versions, ...(lookup.found ? { current: lookup.version } : {}) };
      return { response: respond(200, history) };
    },
  };
}

/** GET /sites/:siteId/prices/current: the version in force now, or 404 "no price known". */
export function currentPriceOperation(dependencies: PriceHistoryDependencies): ReadOperation {
  return {
    kind: 'read',
    name: CURRENT_PRICE_OPERATION,
    method: 'GET',
    path: '/sites/:siteId/prices/current',
    allowedRoles: ALL_ROLES,
    scope: 'open',
    async handle({ query }): Promise<ReadOutcome> {
      const siteId = query['siteId'] ?? '';
      const lookup = await dependencies.prices.versionValidAt(siteId, dependencies.clock.now());
      return { response: lookup.found ? respond(200, { siteId, version: lookup.version }) : refuse(404, lookup.reason) };
    },
  };
}

/** The operations this component registers with the entry point (P4): the two reads, over the composed price list and the server clock. */
export function operations(dependencies: PriceHistoryDependencies): readonly Operation[] {
  return [priceHistoryOperation(dependencies), currentPriceOperation(dependencies)];
}
