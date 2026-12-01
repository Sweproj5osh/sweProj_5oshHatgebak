import { refuse, respond, type ReadOperation, type ReadOutcome } from '../../../shared/operation-contract';
import { monthPeriodFrom, monthText } from '../money-check-dashboard/index';
import type { WaiverRecord, WaiversDependencies } from './index';
import { WAIVERS_TABLE } from './waivers-controller';

export const WAIVER_REVIEWS_OPERATION = 'waivers.reviews';

/** A member who waives more than this many tickets in one Cairo calendar month is flagged for the Chair (ADR-29). */
export const WAIVER_REVIEW_THRESHOLD = 7;

/** One flagged member: how many tickets they waived in the month, and each waiver with its reason, oldest first. */
export interface WaiverReview {
  readonly memberId: string;
  readonly waiverCount: number;
  readonly waivers: readonly WaiverRecord[];
}

/**
 * GET /committee/waiver-reviews?month=YYYY-MM: the Chair's list of members who waived more than WAIVER_REVIEW_THRESHOLD
 * tickets in that Cairo month (default: the current one), most waivers first (ADR-29). The flag asks for a review; it
 * stops nobody. Derived from the waiver records each time, never stored (Rule G).
 */
export function waiverReviewsOperation(dependencies: WaiversDependencies): ReadOperation {
  return {
    kind: 'read',
    name: WAIVER_REVIEWS_OPERATION,
    method: 'GET',
    path: '/committee/waiver-reviews',
    allowedRoles: ['chair'],
    scope: 'own',
    async handle({ query, database }): Promise<ReadOutcome> {
      const period = monthPeriodFrom(query['month'], dependencies.clock.now());
      if (period === undefined) {
        return { response: refuse(400, 'month must be YYYY-MM') };
      }
      const inMonth = (await database.list<WaiverRecord>(WAIVERS_TABLE)).filter((waiver) => {
        const waivedAt = Date.parse(waiver.waivedAt);
        return waiver.role === 'member' && waivedAt >= period.from.getTime() && waivedAt < period.to.getTime();
      });
      const byMember = new Map<string, WaiverRecord[]>();
      for (const waiver of inMonth) {
        byMember.set(waiver.waivedBy, [...(byMember.get(waiver.waivedBy) ?? []), waiver]);
      }
      const reviews: WaiverReview[] = [...byMember.entries()]
        .filter(([, waivers]) => waivers.length > WAIVER_REVIEW_THRESHOLD)
        .map(([memberId, waivers]) => ({ memberId, waiverCount: waivers.length, waivers }))
        .sort((first, second) => second.waiverCount - first.waiverCount);
      return { response: respond(200, { month: monthText(period), threshold: WAIVER_REVIEW_THRESHOLD, reviews }) };
    },
  };
}
