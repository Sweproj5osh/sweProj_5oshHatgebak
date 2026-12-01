import { afterAll, describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { createPriceList, type PriceVersion } from '../../parking-and-prices/committee-prices/index';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { freshTestDatabase } from '../../../test-support/postgres-test-database';
import { readRequest, TEST_TOKEN_SECRET, tokenFor } from '../../../test-support/test-helpers';
import type { PriceHistory } from './index';

/**
 * The price-history reads of the team work plan: the version in force now and every version a site has had, open to
 * any valid token. The versions come from the composed price list; the test applies them through the same approved
 * path Approvals uses (the test application counts every approval as approved).
 */
const OCTOBER: PriceVersion = { versionId: 'price-oct', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-10-01T00:00:00.000Z' };
const NOVEMBER: PriceVersion = { versionId: 'price-nov', siteId: 'site-1', firstHourFee: 12, eachLaterHourFee: 6, dailyCap: 60, validFrom: '2026-11-01T00:00:00.000Z' };
const DECEMBER: PriceVersion = { versionId: 'price-dec', siteId: 'site-1', firstHourFee: 15, eachLaterHourFee: 7, dailyCap: 70, validFrom: '2026-12-01T00:00:00.000Z' };

let lookupMilliseconds = Number.NaN;

async function setUp() {
  const clock = new FixedClock(new Date('2026-11-06T10:05:00Z'));
  const prices = createPriceList({ isApproved: () => true, tables: freshTestDatabase() });
  for (const version of [NOVEMBER, OCTOBER, DECEMBER]) {
    const outcome = await prices.applyApprovedVersion(version, `approval-${version.versionId}`);
    expect(outcome.applied).toBe(true);
  }
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock, moduleDependencies: { prices } });
  return { application, clock };
}

describe('price history reads', () => {
  it('GET /sites/:siteId/prices: every version earliest first, and the one in force now by the server clock', async () => {
    const { application } = await setUp();

    const started = performance.now();
    const response = await application.handle(readRequest('/sites/:siteId/prices', tokenFor('driver'), { siteId: 'site-1' }));
    lookupMilliseconds = performance.now() - started;

    expect(response.status).toBe(200);
    const history = response.body as PriceHistory;
    expect(history.versions.map((version) => version.versionId)).toEqual(['price-oct', 'price-nov', 'price-dec']);
    expect(history.current?.versionId).toBe('price-nov');
  });

  it('GET /sites/:siteId/prices/current: the version in force now; 404 "no price known" for a site without one; the history of such a site is empty', async () => {
    const { application, clock } = await setUp();

    const now = await application.handle(readRequest('/sites/:siteId/prices/current', tokenFor('attendant'), { siteId: 'site-1' }));
    clock.advanceByMilliseconds(30 * 24 * 60 * 60 * 1000);
    const december = await application.handle(readRequest('/sites/:siteId/prices/current', tokenFor('member'), { siteId: 'site-1' }));
    const unknown = await application.handle(readRequest('/sites/:siteId/prices/current', tokenFor('chair'), { siteId: 'site-9' }));
    const emptyHistory = await application.handle(readRequest('/sites/:siteId/prices', tokenFor('chair'), { siteId: 'site-9' }));

    expect(now.status).toBe(200);
    expect((now.body as { version: PriceVersion }).version.versionId).toBe('price-nov');
    expect((december.body as { version: PriceVersion }).version.versionId).toBe('price-dec');
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: 'no price known' });
    expect(emptyHistory.status).toBe(200);
    expect(emptyHistory.body).toEqual({ siteId: 'site-9', versions: [] });
  });

  it('is a read: it needs a token and leaves no audit entry', async () => {
    const { application } = await setUp();

    const noToken = await application.handle({ method: 'GET', path: '/sites/site-1/prices', query: { siteId: 'site-1' }, headers: {}, address: '203.0.113.7' });
    await application.handle(readRequest('/sites/:siteId/prices', tokenFor('driver'), { siteId: 'site-1' }));

    expect(noToken.status).toBe(401);
    expect(await application.audit.readByScope({ personId: 'chair-1', role: 'chair' })).toHaveLength(0);
  });
});

afterAll(() => {
  console.log(`Price history report: lookup time ${lookupMilliseconds.toFixed(1)} ms through the entry point`);
});
