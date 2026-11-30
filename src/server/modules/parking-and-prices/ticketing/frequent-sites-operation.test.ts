import { afterAll, describe, expect, it } from 'vitest';
import { readRequest, tokenFor } from '../../../test-support/test-helpers';
import { closedTicket, setUpPayments } from '../../money-and-governance/payments/testing/payments-test-world';

/**
 * Task B16, frequent places (Amina's slice of the team work plan, ADR-27): GET /frequent-sites gives a driver their most
 * visited sites, most often first, from their own tickets and nobody else's. The payments test world is reused for its
 * composed application and its ticket seeder; no payment is made here.
 */
let queryMilliseconds = Number.NaN;

describe('B16 frequent places through the entry point', () => {
  it('seed 11 visits to site A and 2 to site B → A first; another driver sees only their own', async () => {
    const { application, tickets } = setUpPayments();
    for (let visit = 1; visit <= 11; visit += 1) {
      await tickets.seed(closedTicket(`ticket-a-${visit}`, 10, { siteId: 'site-A', closedAt: `2026-10-${String(visit).padStart(2, '0')}T10:00:00.000Z` }));
    }
    await tickets.seed(closedTicket('ticket-b-1', 10, { siteId: 'site-B' }));
    await tickets.seed(closedTicket('ticket-b-2', 10, { siteId: 'site-B', closedAt: '2026-11-06T11:00:00.000Z' }));
    await tickets.seed(closedTicket('ticket-other', 10, { siteId: 'site-C', driverRef: 'driver-2', carRef: 'car-2' }));

    const started = performance.now();
    const response = await application.handle(readRequest('/frequent-sites', tokenFor('driver')));
    queryMilliseconds = performance.now() - started;
    const other = await application.handle(readRequest('/frequent-sites', tokenFor('driver', { personId: 'driver-2' })));
    const nobody = await application.handle(readRequest('/frequent-sites', tokenFor('driver', { personId: 'driver-3' })));

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ siteIds: ['site-A', 'site-B'] });
    expect(other.body).toEqual({ siteIds: ['site-C'] });
    expect(nobody.body).toEqual({ siteIds: [] });
  });

  it('is a driver read: an attendant is refused by the permission table', async () => {
    const { application } = setUpPayments();

    const response = await application.handle(readRequest('/frequent-sites', tokenFor('attendant')));

    expect(response.status).toBe(403);
  });
});

afterAll(() => {
  console.log(`B16 report: frequent-sites query time ${queryMilliseconds.toFixed(1)} ms through the entry point`);
});
