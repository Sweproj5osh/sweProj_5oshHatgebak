import { describe, expect, it } from 'vitest';
import { seedCommitteeAndSite } from '../../../server/modules/money-and-governance/approvals/index';
import { TableTicketStore, type Ticket } from '../../../server/modules/parking-and-prices/ticketing/index';
import { FixedClock } from '../../../server/shared/clock';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../server/test-support/test-helpers';
import { ServerRefusedError } from '../server-call';
import { createAttendantsClient } from './attendants-client';

/**
 * The attendants and tickets screen's data layer over the composed application, in process (P12): the attendants
 * with name and licence state, a waiver, a driver's dispute decided by the district's member, and the Chair's monthly
 * waiver review. `member-1` belongs to district 1, where `site-1` lies; `driver-1` owns the tickets.
 */
const NOW = new Date('2026-12-01T10:00:00Z');

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  const { database, moduleDependencies } = application;
  await seedCommitteeAndSite(database);
  const created = await moduleDependencies.accounts.personalData.createPerson('chair-1', 'attendant', '01012345671', 'Sayed Ali');
  if (!created.ok) {
    throw new Error(`could not create the attendant: ${created.error}`);
  }
  await moduleDependencies.licensing.assignments.assignAttendantToSite('chair-1', created.value, 'site-1', 'morning');
  await moduleDependencies.licensing.licences.issueLicence('chair-1', created.value);
  for (const ticketId of ['ticket-a', 'ticket-b']) {
    const ticket: Ticket = { ticketId, siteId: 'site-1', driverRef: 'driver-1', carRef: `car-${ticketId}`, state: 'closed', paymentStatus: 'unpaid', openedAt: '2026-12-01T07:00:00.000Z', closedAt: '2026-12-01T09:00:00.000Z', fee: 20, assisted: false };
    await new TableTicketStore().openIfPossible(database, { requestKey: `attendants-client-${ticketId}`, ticket, capacity: 10 });
  }
  let serial = 0;
  const ids = () => `attendants-client-${String((serial += 1)).padStart(4, '0')}`;
  const disputeAsDriver = (ticketId: string) => application.handle(writeRequest('POST /tickets/:ticketId/dispute', 'driver', ids(), { ticketId, reason: 'I stayed twenty minutes' }));
  return {
    chair: createAttendantsClient(application.handle, tokenFor('chair'), ids),
    member: createAttendantsClient(application.handle, tokenFor('member'), ids),
    attendantId: created.value,
    disputeAsDriver,
  };
}

describe('the attendants and tickets screen through its client', () => {
  it('lists the attendants with name, site and licence state, for the Chair and the district\'s member', async () => {
    const { chair, member, attendantId } = await setUp();

    const expected = [{ attendantId, name: 'Sayed Ali', siteId: 'site-1', licenceState: 'valid' }];
    expect(await chair.attendants()).toMatchObject(expected);
    expect(await member.attendants()).toMatchObject(expected);
    expect(await chair.expiringLicences('district-1')).toEqual([]);
  });

  it('waives a ticket with a reason', async () => {
    const { member } = await setUp();

    expect(await member.waiveTicket('ticket-a', 'Road blocked by works')).toBe('waived');
  });

  it('shows a driver\'s dispute to the member, who upholds it; the open list is then empty', async () => {
    const { member, disputeAsDriver } = await setUp();
    expect((await disputeAsDriver('ticket-b')).status).toBe(201);

    expect(await member.disputes('open')).toMatchObject([{ ticketId: 'ticket-b', reason: 'I stayed twenty minutes', state: 'open' }]);
    expect(await member.decideDispute('ticket-b', 'uphold', 'The attendant saw the car all morning')).toMatchObject({ state: 'upheld', decidedBy: 'member-1' });
    expect(await member.disputes('open')).toEqual([]);
  });

  it('gives the Chair the monthly waiver review, and refuses it to a member', async () => {
    const { chair, member } = await setUp();
    await member.waiveTicket('ticket-a', 'Road blocked by works');

    expect(await chair.waiverReviews()).toEqual({ month: '2026-12', threshold: 7, reviews: [] });
    const refused = await member.waiverReviews().catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ServerRefusedError);
    expect(refused).toMatchObject({ status: 403 });
  });
});
