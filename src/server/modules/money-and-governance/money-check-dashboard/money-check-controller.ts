import { refuse, respond, type Operation, type ReadOperation } from '../../../shared/operation-contract';
import { monthPeriodFrom } from './cairo-month';
import type { MoneyCheckOperationsDependencies } from './index';

export const DASHBOARD_OPERATION = 'moneyCheck.dashboard';
export const SITE_MONEY_CHECK_OPERATION = 'moneyCheck.site';

const MONTH_PROBLEM = 'month must be YYYY-MM';

/**
 * Two staff-scoped reads for the committee (task C17). The dashboard names a district in its query, or none: a member
 * must name their own district (the scope ladder refuses any other, and a request about no place is the Chair's alone);
 * the Chair may name one district or none for all of them. The site read names the site. The month is `YYYY-MM` in
 * Cairo time, the current month when absent.
 */
export function moneyCheckOperations({ moneyCheck, clock }: MoneyCheckOperationsDependencies): readonly Operation[] {
  const dashboard: ReadOperation = {
    kind: 'read',
    name: DASHBOARD_OPERATION,
    method: 'GET',
    path: '/money-check',
    allowedRoles: ['member', 'chair'],
    scope: 'staff-scoped',
    async handle({ actor, query }) {
      const period = monthPeriodFrom(query['month'], clock.now());
      if (period === undefined) {
        return { response: refuse(400, MONTH_PROBLEM) };
      }
      const districtId = query['districtId'] ?? actor.districtId;
      const view = await moneyCheck.dashboardFor(districtId === undefined ? { role: actor.role } : { role: actor.role, districtId }, period);
      return { response: view.ok ? respond(200, view.value) : refuse(403, view.error) };
    },
  };

  const site: ReadOperation = {
    kind: 'read',
    name: SITE_MONEY_CHECK_OPERATION,
    method: 'GET',
    path: '/sites/:siteId/money-check',
    allowedRoles: ['member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query }) {
      const period = monthPeriodFrom(query['month'], clock.now());
      if (period === undefined) {
        return { response: refuse(400, MONTH_PROBLEM) };
      }
      const detail = await moneyCheck.siteDetail(query['siteId'] ?? '', period);
      return { response: detail === undefined ? refuse(404, 'unknown site') : respond(200, detail) };
    },
  };

  return [dashboard, site];
}
