import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import type { Role } from '../../../shared/identifiers';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { readRequest, TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { createAccountsStores } from '../../identity-and-registry/accounts-and-access-control/index';
import type { ApprovalRequest } from './index';
import { seedCommitteeAndSite } from './sample-rows';

/**
 * The four approval routes through the real entry point (team work plan, step 2): a member files, the Chair sees the
 * inbox and approves or rejects, each write leaves one audit entry with its reason, a driver or attendant gets 403, and
 * a member sees only their own requests.
 */
const NOW = new Date('2026-12-01T10:00:00Z');
const PRICE_BODY = { kind: 'price change', reason: 'Fuel costs went up', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50 };

async function setUp() {
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock: new FixedClock(NOW) });
  await seedCommitteeAndSite(application.database);
  const file = (role: Role, requestId: string, body: unknown) => application.handle(writeRequest('/approval-requests', role, requestId, body));
  const decide = (kind: 'approval' | 'rejection', requestId: string, body: Record<string, unknown>) =>
    application.handle(writeRequest(`POST /approval-requests/:approvalRequestId/${kind}`, 'chair', requestId, body));
  const inbox = (role: Role, state: string) => application.handle(readRequest('/approval-requests', tokenFor(role), { state }));
  const auditRows = () => application.audit.readByScope({ personId: 'chair-1', role: 'chair' });
  return { application, file, decide, inbox, auditRows };
}

const ATTENDANT = 'attendant-7';

/** An active attendant assigned to site-1 by the Chair, licensed through Lino's licences; answers the licence id. */
async function licensedAttendantAtSiteOne(application: Awaited<ReturnType<typeof setUp>>['application']): Promise<string> {
  const { licensing } = application.moduleDependencies;
  await createAccountsStores().people.add(application.database, { personId: ATTENDANT, role: 'attendant', status: 'active', erased: false });
  const assigned = await licensing.assignments.assignAttendantToSite('chair-1', ATTENDANT, 'site-1', 'morning');
  const issued = await licensing.licences.issueLicence('chair-1', ATTENDANT);
  if (!assigned.ok || !issued.ok) {
    throw new Error(`could not set up the licensed attendant: ${assigned.ok ? '' : assigned.error} ${issued.ok ? '' : issued.error}`);
  }
  return issued.value;
}

function requestIn(response: { body: unknown }): ApprovalRequest {
  return (response.body as { approvalRequest: ApprovalRequest }).approvalRequest;
}

describe('approval routes through the entry point', () => {
  it('a member files, the Chair sees it in the inbox and approves it; each write leaves one audit entry with its reason', async () => {
    const world = await setUp();

    const filed = await world.file('member', 'request-route-0001', PRICE_BODY);
    expect(filed.status).toBe(201);
    const request = requestIn(filed);
    expect(request).toMatchObject({ kind: 'price change', requesterId: 'member-1', state: 'pending' });

    const inbox = await world.inbox('chair', 'pending');
    expect(inbox.status).toBe(200);
    expect((inbox.body as { approvalRequests: ApprovalRequest[] }).approvalRequests.map((each) => each.approvalRequestId)).toEqual([request.approvalRequestId]);

    const approved = await world.decide('approval', 'request-route-0002', { approvalRequestId: request.approvalRequestId });
    expect(approved.status).toBe(200);
    expect(requestIn(approved)).toMatchObject({ state: 'approved', decidedBy: 'chair-1' });

    const rows = await world.auditRows();
    expect(rows.map((row) => row.operation)).toEqual(['approvals.fileRequest', 'approvals.approve']);
    expect(rows[0]).toMatchObject({ personId: 'member-1', reason: 'Fuel costs went up', districtId: 'district-1' });
    expect(rows[1]).toMatchObject({ personId: 'chair-1', approverId: 'chair-1', districtId: 'district-1' });
  });

  it('the Chair rejects with a reason; the reason is on the audit entry', async () => {
    const world = await setUp();
    const request = requestIn(await world.file('member', 'request-route-0003', PRICE_BODY));

    const rejected = await world.decide('rejection', 'request-route-0004', { approvalRequestId: request.approvalRequestId, reason: 'Too high for this street' });

    expect(rejected.status).toBe(200);
    expect(requestIn(rejected)).toMatchObject({ state: 'rejected', decisionReason: 'Too high for this street' });
    expect((await world.auditRows()).at(-1)).toMatchObject({ operation: 'approvals.reject', reason: 'Too high for this street' });
  });

  it('a request the Chair files is approved at once, and the entry names the Chair as approver', async () => {
    const world = await setUp();

    const filed = await world.file('chair', 'request-route-0005', PRICE_BODY);

    expect(filed.status).toBe(201);
    expect(requestIn(filed)).toMatchObject({ requesterId: 'chair-1', state: 'approved' });
    expect((await world.auditRows()).at(-1)).toMatchObject({ operation: 'approvals.fileRequest', approverId: 'chair-1' });
  });

  it('a driver or an attendant gets 403, and nothing is written', async () => {
    const world = await setUp();

    expect((await world.file('driver', 'request-route-0006', PRICE_BODY)).status).toBe(403);
    expect((await world.file('attendant', 'request-route-0007', PRICE_BODY)).status).toBe(403);
    expect((await world.inbox('attendant', 'pending')).status).toBe(403);
    expect(await world.auditRows()).toEqual([]);
  });

  it('a member may not approve, and approving twice answers 409', async () => {
    const world = await setUp();
    const request = requestIn(await world.file('member', 'request-route-0008', PRICE_BODY));

    const byMember = await world.application.handle(
      writeRequest('POST /approval-requests/:approvalRequestId/approval', 'member', 'request-route-0009', { approvalRequestId: request.approvalRequestId }),
    );
    expect(byMember.status).toBe(403);

    expect((await world.decide('approval', 'request-route-0010', { approvalRequestId: request.approvalRequestId })).status).toBe(200);
    expect((await world.decide('approval', 'request-route-0011', { approvalRequestId: request.approvalRequestId })).status).toBe(409);
  });

  it('refuses a body that does not fit its kind, and prices that are not whole pounds, with 400 and no audit entry', async () => {
    const world = await setUp();

    expect((await world.file('member', 'request-route-0012', { kind: 'price change', reason: 'No prices given' })).status).toBe(400);
    expect((await world.file('member', 'request-route-0013', { kind: 'pay rise', reason: 'Unknown kind' })).status).toBe(400);
    expect((await world.file('member', 'request-route-0014', { ...PRICE_BODY, firstHourFee: 7.5 })).status).toBe(400);
    expect((await world.inbox('chair', 'sometime')).status).toBe(400);
    expect(await world.auditRows()).toEqual([]);
  });

  it('approved means applied: once the Chair approves, site-1 charges the new prices from that moment', async () => {
    const world = await setUp();
    const prices = world.application.moduleDependencies.prices;
    expect((await prices.versionValidAt('site-1', NOW)).found).toBe(false);
    const request = requestIn(await world.file('member', 'request-route-0017', PRICE_BODY));
    expect((await prices.versionValidAt('site-1', NOW)).found).toBe(false);

    expect((await world.decide('approval', 'request-route-0018', { approvalRequestId: request.approvalRequestId })).status).toBe(200);

    const lookup = await prices.versionValidAt('site-1', NOW);
    expect(lookup).toMatchObject({ found: true, version: { siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: NOW.toISOString() } });
    expect((await prices.versionValidAt('site-1', new Date(NOW.getTime() - 1))).found).toBe(false);
  });

  it('a change that cannot be applied refuses the whole approval: the request stays pending and no entry is written', async () => {
    const world = await setUp();
    await world.file('chair', 'request-route-0019', PRICE_BODY);
    const pending = requestIn(await world.file('member', 'request-route-0020', { ...PRICE_BODY, firstHourFee: 12 }));
    const entriesBefore = (await world.auditRows()).length;

    // A version already starts at this very moment (the Chair's), so a second one cannot start now as well.
    const refused = await world.decide('approval', 'request-route-0021', { approvalRequestId: pending.approvalRequestId });

    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toBe('could not apply the change');
    const stillPending = (await world.inbox('chair', 'pending')).body as { approvalRequests: ApprovalRequest[] };
    expect(stillPending.approvalRequests.map((each) => each.approvalRequestId)).toEqual([pending.approvalRequestId]);
    expect(await world.auditRows()).toHaveLength(entriesBefore);
    expect((await world.application.moduleDependencies.prices.versionValidAt('site-1', NOW))).toMatchObject({ version: { firstHourFee: 10 } });
  });

  it('licences: suspend, then revoke, then reinstate with a new licence; the attendant is blocked and let back in', async () => {
    const world = await setUp();
    const { licensing, accounts } = world.application.moduleDependencies;
    const licenceId = await licensedAttendantAtSiteOne(world.application);
    const approve = async (requestId: string, body: Record<string, unknown>) => {
      const filed = requestIn(await world.file('member', `${requestId}-file`, body));
      const approved = await world.decide('approval', `${requestId}-approve`, { approvalRequestId: filed.approvalRequestId });
      expect(approved.status).toBe(200);
    };

    await approve('request-route-0022', { kind: 'licence suspension', reason: 'Absent three days', licenceId });
    expect(await licensing.licences.statusOf(ATTENDANT)).toBe('suspended');
    expect(await accounts.authorization.liveStatus(ATTENDANT)).toBe('suspended');

    await approve('request-route-0023', { kind: 'licence revocation', reason: 'Absent a month', licenceId });
    expect(await licensing.licences.statusOf(ATTENDANT)).toBe('revoked');

    await approve('request-route-0024', { kind: 'licence reinstatement', reason: 'Back after training', licenceId });
    const newLicenceId = await licensing.licences.licenceOf(ATTENDANT);
    expect(newLicenceId).not.toBe(licenceId);
    expect(await licensing.licences.statusOf(ATTENDANT)).toBe('valid');
    expect((await licensing.licences.history(licenceId)).at(-1)?.to).toBe('revoked');
    expect(await accounts.authorization.liveStatus(ATTENDANT)).toBe('active');
  });

  it('a licence move the licence rules refuse refuses the approval: 409, and the request stays pending', async () => {
    const world = await setUp();
    const licenceId = await licensedAttendantAtSiteOne(world.application);
    await world.file('chair', 'request-route-0025', { kind: 'licence revocation', reason: 'Absent a month', licenceId });
    const suspension = requestIn(await world.file('member', 'request-route-0026', { kind: 'licence suspension', reason: 'Absent three days', licenceId }));

    const refused = await world.decide('approval', 'request-route-0027', { approvalRequestId: suspension.approvalRequestId });

    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toBe('not a permitted licence change');
    const pending = (await world.inbox('chair', 'pending')).body as { approvalRequests: ApprovalRequest[] };
    expect(pending.approvalRequests.map((each) => each.approvalRequestId)).toEqual([suspension.approvalRequestId]);
    expect(await world.application.moduleDependencies.licensing.licences.statusOf(ATTENDANT)).toBe('revoked');
  });

  it('a member sees only the requests they filed; the Chair sees them all', async () => {
    const world = await setUp();
    await world.file('member', 'request-route-0015', PRICE_BODY);
    await world.file('chair', 'request-route-0016', PRICE_BODY);

    const asMember = (await world.inbox('member', 'approved')).body as { approvalRequests: ApprovalRequest[] };
    const asChair = (await world.inbox('chair', 'approved')).body as { approvalRequests: ApprovalRequest[] };

    expect(asMember.approvalRequests).toEqual([]);
    expect(asChair.approvalRequests.map((each) => each.requesterId)).toEqual(['chair-1']);
    expect(((await world.inbox('member', 'pending')).body as { approvalRequests: ApprovalRequest[] }).approvalRequests).toHaveLength(1);
  });
});
