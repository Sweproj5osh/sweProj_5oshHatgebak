import { describe, expect, it } from 'vitest';
import { seedCommitteeAndSite } from '../../../server/modules/money-and-governance/approvals/index';
import { FixedClock } from '../../../server/shared/clock';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor } from '../../../server/test-support/test-helpers';
import { ServerRefusedError } from '../server-call';
import { createApprovalsClient } from './approvals-client';

/**
 * The prices and approvals screen's data layer over the composed application, in process (P12): a member asks for a
 * price change, the Chair sees it in the inbox and approves it, and the site's price history shows the new price in
 * force from that moment. `member-1` belongs to district 1, where `site-1` lies.
 */
const NOW = new Date('2026-12-01T10:00:00Z');
const PRICES = { firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50 };

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  await seedCommitteeAndSite(application.database);
  let serial = 0;
  const ids = () => `approvals-client-${String((serial += 1)).padStart(4, '0')}`;
  return {
    chair: createApprovalsClient(application.handle, tokenFor('chair'), ids),
    member: createApprovalsClient(application.handle, tokenFor('member'), ids),
  };
}

describe('the prices and approvals screen through its client', () => {
  it('a member asks, the Chair approves from the inbox, and the price history shows the new price from now', async () => {
    const { chair, member } = await setUp();
    expect(await member.priceHistory('site-1')).toEqual({ siteId: 'site-1', versions: [] });

    const asked = await member.requestPriceChange('site-1', PRICES, 'Fuel costs went up');
    expect(asked).toMatchObject({ kind: 'price change', state: 'pending', requesterId: 'member-1', change: { siteId: 'site-1', ...PRICES } });
    expect((await chair.requests('pending')).map((each) => each.approvalRequestId)).toEqual([asked.approvalRequestId]);

    const approved = await chair.approve(asked.approvalRequestId);
    expect(approved).toMatchObject({ state: 'approved', decidedBy: 'chair-1' });
    const history = await member.priceHistory('site-1');
    expect(history.current).toMatchObject({ ...PRICES, validFrom: NOW.toISOString() });
    expect(history.versions).toHaveLength(1);
    expect(await chair.requests('pending')).toEqual([]);
  });

  it('the Chair rejects with a reason; the member sees their own request rejected, with the reason', async () => {
    const { chair, member } = await setUp();
    const asked = await member.requestPriceChange('site-1', PRICES, 'Fuel costs went up');

    await chair.reject(asked.approvalRequestId, 'Too high for this street');

    expect(await member.requests('rejected')).toMatchObject([{ approvalRequestId: asked.approvalRequestId, decisionReason: 'Too high for this street' }]);
  });

  it('shows the server\'s word when it says no: a member approving, prices that are not whole pounds, an unknown licence', async () => {
    const { chair, member } = await setUp();
    const asked = await member.requestPriceChange('site-1', PRICES, 'Fuel costs went up');
    const refusalOf = (promise: Promise<unknown>) => promise.then(() => undefined, (error: unknown) => (error instanceof ServerRefusedError ? error.refusal : String(error)));

    expect(await refusalOf(member.approve(asked.approvalRequestId))).toBe('role member may not call approvals.approve');
    expect(await refusalOf(member.requestPriceChange('site-1', { ...PRICES, firstHourFee: 7.5 }, 'Half pounds'))).toBe('prices must be whole pounds, zero or more');
    expect(await refusalOf(chair.requestLicenceChange('licence suspension', 'licence-nobody-issued', 'Absent'))).toBe('unknown licence');
  });
});
