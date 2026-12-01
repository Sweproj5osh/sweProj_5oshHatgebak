import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../server/shared/clock';
import { createSitesStores } from '../../../server/modules/identity-and-registry/sites-and-areas/index';
import { closedTicket, TicketSeeder } from '../../../server/modules/money-and-governance/payments/testing/payments-test-world';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor } from '../../../server/test-support/test-helpers';
import { ServerRefusedError, ServerTransportError } from '../server-call';
import { committeeError, createCommitteeClient } from './committee-client';

const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
];

/**
 * The committee client over the composed application, in process (P12): the money check, a site's drill-down, the
 * occupancy, the audit log and the chain check, as the dashboard screen calls them. Site 1 lies in zone 1 of district 1.
 */
async function setUp() {
  const clock = new FixedClock(new Date('2026-11-06T10:05:00Z'));
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock });
  const { places } = createSitesStores();
  await places.addDistrict(application.database, { districtId: 'district-1', label: 'Zamalek' });
  await places.addZone(application.database, { zoneId: 'zone-1', districtId: 'district-1', label: 'Zamalek zone 1' });
  await places.addSite(application.database, { siteId: 'site-1', zoneId: 'zone-1', label: '26 July Street', outline: OUTLINE });
  const tickets = new TicketSeeder(application.database);
  await tickets.seed(closedTicket('ticket-a', 25, { closedAt: '2026-11-05T12:00:00.000Z' }));
  await tickets.seed(closedTicket('ticket-b', 10, { closedAt: '2026-11-05T13:00:00.000Z', paymentStatus: 'paid' }));
  const chair = createCommitteeClient(application.handle, tokenFor('chair'));
  const member = createCommitteeClient(application.handle, tokenFor('member', { districtId: 'district-1' }));
  const attendant = createCommitteeClient(application.handle, tokenFor('attendant'));
  return { application, chair, member, attendant };
}

describe('the committee dashboard through the client', () => {
  it('shows the Chair the money check of every district and a member their own, with the figures the server computed', async () => {
    const { chair, member } = await setUp();

    const everything = await chair.moneyCheck({ month: '2026-11' });
    const own = await member.moneyCheck({ month: '2026-11', districtId: 'district-1' });

    expect(everything.month).toBe('2026-11');
    expect(everything.districts).toHaveLength(1);
    expect(everything.districts[0]?.sites[0]).toMatchObject({ siteId: 'site-1', label: '26 July Street', figures: { due: 35, paidInApp: 0, cashTicked: 0, depositsConfirmed: 0, gap: 0 } });
    expect(own).toEqual(everything);
  });

  it('drills a site down to its closed tickets, and reads the hourly occupancy', async () => {
    const { chair } = await setUp();
    const detail = await chair.siteMoneyCheck('site-1', '2026-11');
    expect(detail.site).toEqual({ siteId: 'site-1', zoneId: 'zone-1', districtId: 'district-1', label: '26 July Street' });
    expect(detail.tickets.map((ticket) => [ticket.ticketId, ticket.fee, ticket.paymentStatus])).toEqual([
      ['ticket-a', 25, 'unpaid'],
      ['ticket-b', 10, 'paid'],
    ]);
    expect(detail.deposits).toEqual([]);
    expect(await chair.occupancy('site-1', 3)).toEqual([]);
  });

  it('reads the audit log and the chain check, and an attendant is refused the money check', async () => {
    const { chair, attendant } = await setUp();
    expect(await chair.auditChainIntact()).toBe(true);
    expect(Array.isArray(await chair.auditLog())).toBe(true);
    await expect(attendant.moneyCheck()).rejects.toBeInstanceOf(ServerRefusedError);
  });

  it('turns a lost connection into the offline message and a refusal into the server\'s word', () => {
    expect(committeeError(new ServerTransportError())).toBe('No connection. Nothing was sent; check the signal and try again.');
    expect(committeeError(new ServerRefusedError(400, 'month must be YYYY-MM'))).toBe('month must be YYYY-MM');
    expect(committeeError(new ServerRefusedError(404, 'no operation at GET /nowhere'))).toBe('This action is unavailable on the server.');
  });
});
