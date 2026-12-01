import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import type { DomainEvent, EventPublisher } from '../../../shared/events/event';
import type { DistrictId, PersonId, Role, SiteId } from '../../../shared/identifiers';
import { fail, succeed, type Result } from '../../../shared/result';
import type { LicenceRefusal } from '../../identity-and-registry/licensing-assignment-attendance/index';
import { freshTestDatabase } from '../../../test-support/postgres-test-database';
import type { Scope } from '../../identity-and-registry/accounts-and-access-control/index';
import { createApprovals, REQUEST_AWAITING_CHAIR_TOPIC, type ApprovalRefusal, type ApprovalRequest, type ApprovalsDependencies, type RequestedChange } from './index';

/**
 * The approvals desk (team work plan, Karim's slice): a member files with a reason for a place in their district, the
 * Chair approves or rejects, nobody approves their own request, a decided request stays decided, and a request the
 * Chair files is approved at once. Runs against a fresh PostgreSQL database (ADR-21); the people are stand-ins.
 */
const NOW = new Date('2026-12-01T10:00:00Z');

const ROLES: Record<PersonId, Role> = {
  'chair-1': 'chair',
  'member-1': 'member',
  'member-2': 'member',
  'inspector-1': 'inspector',
};
const MEMBER_DISTRICTS: Record<PersonId, DistrictId> = { 'member-1': 'district-1', 'member-2': 'district-2' };
const SITE_DISTRICTS: Record<SiteId, DistrictId> = { 'site-1': 'district-1' };

/** The scope ladder as Lino's Authorization answers it: the Chair everywhere, a member in their district, the inspector at site-1 (their zone). */
const authorization = {
  roleOf: async (personId: PersonId) => ROLES[personId],
  may: async (personId: PersonId, _operation: string, scope: Scope) => {
    const role = ROLES[personId];
    if (role === 'chair') {
      return true;
    }
    if (role === 'inspector') {
      return scope.siteId === 'site-1';
    }
    const district = scope.siteId === undefined ? undefined : SITE_DISTRICTS[scope.siteId];
    return role === 'member' && district !== undefined && district === MEMBER_DISTRICTS[personId];
  },
};

const PRICES: RequestedChange = { kind: 'price change', change: { siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50 } };
const SUSPENSION: RequestedChange = { kind: 'licence suspension', change: { licenceId: 'licence-1' } };

/** A stand-in for Lino's licences: it remembers every move it was asked to make and answers with `refusal` when one is set. */
function recordingLicences() {
  const moves: string[] = [];
  let refusal: LicenceRefusal | undefined;
  const licences: ApprovalsDependencies['licences'] = {
    applyApprovedStateChange: async (_unitOfWork, licenceId, to, approvalRequestId) => {
      moves.push(`${licenceId} → ${to} (${approvalRequestId})`);
      return refusal === undefined ? succeed(undefined) : fail(refusal);
    },
    reinstate: async (_unitOfWork, licenceId, approvalRequestId, issuedBy) => {
      moves.push(`${licenceId} reinstated by ${issuedBy} (${approvalRequestId})`);
      return refusal === undefined ? succeed('licence-new') : fail(refusal);
    },
  };
  return { licences, moves, refuseWith: (answer: LicenceRefusal) => (refusal = answer) };
}

function setUp() {
  const database = freshTestDatabase();
  const published: DomainEvent[] = [];
  const events: EventPublisher = { publish: (event) => published.push(event) };
  const licences = recordingLicences();
  const approvals = createApprovals({
    authorization,
    siteOfLicence: async (licenceId) => (licenceId === 'licence-1' ? 'site-1' : undefined),
    places: { locateSite: async () => undefined },
    licences: licences.licences,
    unpaidBlock: { setHours: async () => undefined },
    clock: new FixedClock(NOW),
  });
  const desk = approvals.deskBoundTo(database, events);
  const reads = approvals.readsOver(database);
  return { desk, reads, published, licences };
}

function valueOf(result: Result<ApprovalRequest, ApprovalRefusal>): ApprovalRequest {
  if (!result.ok) {
    throw new Error(`expected success, got the refusal "${result.error}"`);
  }
  return result.value;
}

function refusalOf(result: Result<ApprovalRequest, ApprovalRefusal>): ApprovalRefusal | undefined {
  return result.ok ? undefined : result.error;
}

describe('approvals: filing, approving and rejecting', () => {
  it('a member files a price change for a site in their district: pending, saved, and the Chair is told', async () => {
    const { desk, reads, published } = setUp();

    const filed = valueOf(await desk.fileRequest('request-file-0001', 'member-1', PRICES, '  Fuel costs went up  '));

    expect(filed).toMatchObject({ ...PRICES, requesterId: 'member-1', reason: 'Fuel costs went up', state: 'pending', filedAt: NOW.toISOString() });
    expect(filed.decidedBy).toBeUndefined();
    expect(await reads.requestById(filed.approvalRequestId)).toEqual(filed);
    expect(published).toEqual([{ topic: REQUEST_AWAITING_CHAIR_TOPIC, payload: { approvalRequestId: filed.approvalRequestId, kind: 'price change' } }]);
  });

  it('a licence request is placed at the attendant site, so the member of that district may file it', async () => {
    const { desk } = setUp();

    expect(valueOf(await desk.fileRequest('request-file-0002', 'member-1', SUSPENSION, 'Absent three days')).state).toBe('pending');
    expect(refusalOf(await desk.fileRequest('request-file-0003', 'member-2', SUSPENSION, 'Absent three days'))).toBe('not allowed here');
  });

  it('the Chair approves: approved, by the Chair, at the server time', async () => {
    const { desk, reads } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0004', 'member-1', PRICES, 'Fuel costs went up'));

    const approved = valueOf(await desk.approve('request-approve-0001', filed.approvalRequestId, 'chair-1'));

    expect(approved).toMatchObject({ state: 'approved', decidedBy: 'chair-1', decidedAt: NOW.toISOString() });
    expect(approved.decisionReason).toBeUndefined();
    expect(await reads.requestById(filed.approvalRequestId)).toEqual(approved);
  });

  it('the Chair rejects with a reason: rejected, and the reason is kept', async () => {
    const { desk, reads } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0005', 'member-1', PRICES, 'Fuel costs went up'));

    const rejected = valueOf(await desk.reject('request-reject-0001', filed.approvalRequestId, 'chair-1', 'Too high for this street'));

    expect(rejected).toMatchObject({ state: 'rejected', decidedBy: 'chair-1', decisionReason: 'Too high for this street' });
    expect(await reads.requestById(filed.approvalRequestId)).toEqual(rejected);
  });

  it('a request the Chair files is approved at once, as acting directly, and nobody is told one is waiting', async () => {
    const { desk, published } = setUp();

    const filed = valueOf(await desk.fileRequest('request-file-0006', 'chair-1', PRICES, 'Committee decision of 1 December'));

    expect(filed).toMatchObject({ requesterId: 'chair-1', state: 'approved', decidedBy: 'chair-1' });
    expect(published).toEqual([]);
  });

  it('acting directly is the same path, and only the Chair may use it', async () => {
    const { desk } = setUp();

    expect(valueOf(await desk.actDirectly('request-direct-0001', 'chair-1', PRICES, 'Committee decision')).state).toBe('approved');
    expect(refusalOf(await desk.actDirectly('request-direct-0002', 'member-1', PRICES, 'Committee decision'))).toBe('only the Chair approves');
  });

  it('approving a licence request asks the licences to make exactly that move, in the approving unit of work', async () => {
    const { desk, licences } = setUp();
    const suspension = valueOf(await desk.fileRequest('request-file-0021', 'member-1', SUSPENSION, 'Absent three days'));
    const revocation = valueOf(await desk.fileRequest('request-file-0022', 'member-1', { kind: 'licence revocation', change: { licenceId: 'licence-1' } }, 'Absent a month'));
    const reinstatement = valueOf(await desk.fileRequest('request-file-0023', 'member-1', { kind: 'licence reinstatement', change: { licenceId: 'licence-1' } }, 'Back after training'));

    valueOf(await desk.approve('request-approve-0008', suspension.approvalRequestId, 'chair-1'));
    valueOf(await desk.approve('request-approve-0009', revocation.approvalRequestId, 'chair-1'));
    valueOf(await desk.approve('request-approve-0010', reinstatement.approvalRequestId, 'chair-1'));

    expect(licences.moves).toEqual([
      `licence-1 → suspended (${suspension.approvalRequestId})`,
      `licence-1 → revoked (${revocation.approvalRequestId})`,
      `licence-1 reinstated by chair-1 (${reinstatement.approvalRequestId})`,
    ]);
  });

  it('refuses the approval when the licences refuse the move', async () => {
    const { desk, licences } = setUp();
    licences.refuseWith('not a permitted change');
    expect(refusalOf(await desk.actDirectly('request-direct-0005', 'chair-1', SUSPENSION, 'Absent three days'))).toBe('not a permitted licence change');
    licences.refuseWith('unknown licence');
    expect(refusalOf(await desk.actDirectly('request-direct-0006', 'chair-1', SUSPENSION, 'Absent three days'))).toBe('unknown licence');
  });
});

describe('approvals: refusals', () => {
  it('refuses a request without a reason', async () => {
    const { desk, reads } = setUp();

    expect(refusalOf(await desk.fileRequest('request-file-0007', 'member-1', PRICES, '   '))).toBe('reason required');
    expect(refusalOf(await desk.actDirectly('request-direct-0003', 'chair-1', PRICES, ''))).toBe('reason required');
    expect(await reads.requestsIn('pending')).toEqual([]);
  });

  it('refuses a member filing for a site outside their district, and anyone who is not a member', async () => {
    const { desk, published } = setUp();

    expect(refusalOf(await desk.fileRequest('request-file-0008', 'member-2', PRICES, 'Fuel costs went up'))).toBe('not allowed here');
    expect(refusalOf(await desk.fileRequest('request-file-0009', 'inspector-1', PRICES, 'Fuel costs went up'))).toBe('not allowed here');
    expect(published).toEqual([]);
  });

  it('refuses approving your own request', async () => {
    const { desk } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0010', 'member-1', PRICES, 'Fuel costs went up'));

    expect(refusalOf(await desk.approve('request-approve-0002', filed.approvalRequestId, 'member-1'))).toBe('cannot approve own request');
  });

  it('refuses anyone but the Chair approving or rejecting', async () => {
    const { desk, reads } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0011', 'member-1', PRICES, 'Fuel costs went up'));

    expect(refusalOf(await desk.approve('request-approve-0003', filed.approvalRequestId, 'member-2'))).toBe('only the Chair approves');
    expect(refusalOf(await desk.reject('request-reject-0002', filed.approvalRequestId, 'member-2', 'No'))).toBe('only the Chair approves');
    expect((await reads.requestById(filed.approvalRequestId))?.state).toBe('pending');
  });

  it('refuses deciding a request that is already decided, and leaves it as it was', async () => {
    const { desk, reads } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0012', 'member-1', PRICES, 'Fuel costs went up'));
    const approved = valueOf(await desk.approve('request-approve-0004', filed.approvalRequestId, 'chair-1'));

    expect(refusalOf(await desk.approve('request-approve-0005', filed.approvalRequestId, 'chair-1'))).toBe('already decided');
    expect(refusalOf(await desk.reject('request-reject-0003', filed.approvalRequestId, 'chair-1', 'Changed my mind'))).toBe('already decided');
    expect(await reads.requestById(filed.approvalRequestId)).toEqual(approved);
  });

  it('refuses deciding a request that does not exist', async () => {
    const { desk } = setUp();

    expect(refusalOf(await desk.approve('request-approve-0006', 'approval-nobody-filed', 'chair-1'))).toBe('unknown request');
  });

  it('refuses prices that are not whole pounds, zero or more, from a member and from the Chair alike', async () => {
    const { desk, reads } = setUp();
    const withPrices = (firstHourFee: number): RequestedChange => ({ kind: 'price change', change: { siteId: 'site-1', firstHourFee, eachLaterHourFee: 5, dailyCap: 50 } });

    expect(refusalOf(await desk.fileRequest('request-file-0018', 'member-1', withPrices(-5), 'Fuel costs went up'))).toBe('prices must be whole pounds, zero or more');
    expect(refusalOf(await desk.fileRequest('request-file-0019', 'member-1', withPrices(7.5), 'Fuel costs went up'))).toBe('prices must be whole pounds, zero or more');
    expect(refusalOf(await desk.actDirectly('request-direct-0004', 'chair-1', withPrices(-1), 'Committee decision'))).toBe('prices must be whole pounds, zero or more');
    expect(valueOf(await desk.fileRequest('request-file-0020', 'member-1', withPrices(0), 'Free first hour')).state).toBe('pending');
    expect(await reads.requestsIn('approved')).toEqual([]);
  });

  it('refuses a rejection without a reason', async () => {
    const { desk } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0013', 'member-1', PRICES, 'Fuel costs went up'));

    expect(refusalOf(await desk.reject('request-reject-0004', filed.approvalRequestId, 'chair-1', ' '))).toBe('reason required');
  });
});

describe('approvals: reads', () => {
  it('"is approved" is true only for an approved request that asks for exactly this change', async () => {
    const { desk, reads } = setUp();
    const filed = valueOf(await desk.fileRequest('request-file-0014', 'member-1', PRICES, 'Fuel costs went up'));

    expect(await reads.isApproved(filed.approvalRequestId, PRICES)).toBe(false);
    valueOf(await desk.approve('request-approve-0007', filed.approvalRequestId, 'chair-1'));

    expect(await reads.isApproved(filed.approvalRequestId, PRICES)).toBe(true);
    expect(await reads.isApproved(filed.approvalRequestId, { kind: 'price change', change: { ...PRICES.change, dailyCap: 60 } } as RequestedChange)).toBe(false);
    expect(await reads.isApproved(filed.approvalRequestId, SUSPENSION)).toBe(false);
    expect(await reads.isApproved('approval-nobody-filed', PRICES)).toBe(false);
  });

  it('the inbox lists only waiting requests, oldest first', async () => {
    const { desk, reads } = setUp();
    const first = valueOf(await desk.fileRequest('request-file-0015', 'member-1', PRICES, 'First'));
    const decided = valueOf(await desk.fileRequest('request-file-0016', 'member-1', PRICES, 'Second'));
    const third = valueOf(await desk.fileRequest('request-file-0017', 'member-1', SUSPENSION, 'Third'));
    valueOf(await desk.reject('request-reject-0005', decided.approvalRequestId, 'chair-1', 'No'));

    expect((await reads.requestsIn('pending')).map((request) => request.reason)).toEqual(['First', 'Third']);
    expect((await reads.requestsIn('rejected')).map((request) => request.approvalRequestId)).toEqual([decided.approvalRequestId]);
    expect(first.state).toBe('pending');
    expect(third.state).toBe('pending');
  });
});
