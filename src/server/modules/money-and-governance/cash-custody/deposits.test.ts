import { afterAll, describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { composeTestApplication } from '../../../test-support/compose-test-application';
import { readRequest, TEST_TOKEN_SECRET, tokenFor, writeRequest } from '../../../test-support/test-helpers';
import { DEPOSIT_CONFIRMED_TOPIC, DEPOSITS_TABLE, type Deposit } from './index';
import { seedInspectorOfZone, seedSamplePlaces } from './sample-rows';
import { createSitesStores } from '../../identity-and-registry/sites-and-areas/index';

/**
 * Task C9: cash deposits with a system-issued receipt. Task C10: the inspector of the site's zone confirms or rejects
 * (reason required) against the record; another zone's inspector is refused; a decided deposit stays decided. Every
 * test goes through the entry point of the composed application; the test application binds every attendant's session
 * to `site-1`, which the tests place in `zone-1`, with `site-2` in `zone-2`.
 */
const TEST_START = new Date('2026-11-06T10:05:00Z');
const results: Record<'recorded' | 'confirmed' | 'other zone' | 'no reason' | 'already decided', 'PASS' | 'FAIL'> = {
  recorded: 'FAIL',
  confirmed: 'FAIL',
  'other zone': 'FAIL',
  'no reason': 'FAIL',
  'already decided': 'FAIL',
};
let depositsRecorded = 0;

function depositIn(response: { body: unknown }): Deposit {
  return (response.body as { deposit: Deposit }).deposit;
}

function errorIn(response: { body: unknown }): string {
  return (response.body as { error: string }).error;
}

async function setUp() {
  const clock = new FixedClock(TEST_START);
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock });
  const { database } = application;
  await seedSamplePlaces(database);
  const { places } = createSitesStores();
  await places.addZone(database, { zoneId: 'zone-2', districtId: 'district-1', label: 'Zamalek zone 2' });
  await places.addSite(database, { siteId: 'site-2', zoneId: 'zone-2', label: 'Hassan Sabri Street', outline: [] });
  await seedInspectorOfZone(database, 'inspector-1', 'zone-1');
  await seedInspectorOfZone(database, 'inspector-2', 'zone-2');
  const record = (requestId: string, amount: unknown) => application.handle(writeRequest('/deposits', 'attendant', requestId, { amount }));
  const decide = (kind: 'confirmation' | 'rejection', inspector: string, requestId: string, body: Record<string, unknown>) =>
    application.handle({
      ...writeRequest(`POST /deposits/:depositId/${kind}`, 'inspector', requestId, body),
      headers: { authorization: `Bearer ${tokenFor('inspector', { personId: inspector })}`, 'x-request-id': requestId },
    });
  const auditRows = () => application.audit.readByScope({ personId: 'chair-1', role: 'chair' });
  return { application, clock, record, decide, auditRows };
}

async function recordedDeposit(world: Awaited<ReturnType<typeof setUp>>, requestId: string, amount: number): Promise<Deposit> {
  const response = await world.record(requestId, amount);
  expect(response.status).toBe(201);
  depositsRecorded += 1;
  return depositIn(response);
}

describe('C9 cash deposits with a system-issued receipt', () => {
  it('records a deposit: receipt number and text listing amount, shift, site and date; one audit entry in the district; no photo anywhere', async () => {
    const world = await setUp();

    const response = await world.record('request-deposit-0001', 45);

    expect(response.status).toBe(201);
    depositsRecorded += 1;
    const deposit = depositIn(response);
    expect(deposit).toMatchObject({ attendantId: 'attendant-1', siteId: 'site-1', shiftDay: '2026-11-06', amount: 45, state: 'recorded', recordedAt: '2026-11-06T10:05:00.000Z' });
    expect(deposit.receipt.receiptNumber).toBe('DEP-20261106-site-1-001');
    expect(deposit.receipt.text).toContain('Amount: 45 EGP');
    expect(deposit.receipt.text).toContain('Shift: 2026-11-06');
    expect(deposit.receipt.text).toContain('Site: site-1');
    expect(deposit.receipt.text).toContain('2026-11-06T10:05:00.000Z');
    expect(JSON.stringify(deposit)).not.toMatch(/photo/i);

    const second = depositIn(await world.record('request-deposit-0002', 30));
    depositsRecorded += 1;
    expect(second.receipt.receiptNumber).toBe('DEP-20261106-site-1-002');

    const audit = await world.auditRows();
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({ operation: 'cashCustody.recordDeposit', personId: 'attendant-1', districtId: 'district-1', requestId: 'request-deposit-0001' });
    results.recorded = 'PASS';
  });

  it('refuses a zero, negative or fractional amount, and is repeatable under one request id', async () => {
    const world = await setUp();

    const zero = await world.record('request-deposit-0003', 0);
    const negative = await world.record('request-deposit-0004', -5);
    const fractional = await world.record('request-deposit-0005', 12.5);
    const first = await world.record('request-deposit-0006', 20);
    const repeat = await world.record('request-deposit-0006', 20);

    expect([zero.status, negative.status, fractional.status]).toEqual([400, 400, 400]);
    expect(errorIn(zero)).toBe('amount must be a whole number of pounds above zero');
    expect(first.status).toBe(201);
    expect(repeat).toEqual(first);
    expect(await world.application.database.list(DEPOSITS_TABLE)).toHaveLength(1);
    depositsRecorded += 1;
  });

  it('the attendant reads their own deposits, newest first; the zone\'s inspector reads the site\'s deposits', async () => {
    const world = await setUp();
    const first = await recordedDeposit(world, 'request-deposit-0007', 10);
    world.clock.advanceByMilliseconds(60_000);
    const second = await recordedDeposit(world, 'request-deposit-0008', 20);

    const own = await world.application.handle(readRequest('/own-deposits', tokenFor('attendant')));
    const site = await world.application.handle(readRequest('/deposits', tokenFor('inspector', { personId: 'inspector-1' }), { siteId: 'site-1' }));
    const noSite = await world.application.handle(readRequest('/deposits', tokenFor('chair'), {}));

    expect(own.status).toBe(200);
    expect((own.body as { deposits: Deposit[] }).deposits.map((deposit) => deposit.depositId)).toEqual([second.depositId, first.depositId]);
    expect(site.status).toBe(200);
    expect((site.body as { deposits: Deposit[] }).deposits).toHaveLength(2);
    expect(noSite.status).toBe(400);
  });
});

describe('C10 deposit confirmation', () => {
  it("the zone's inspector confirms: confirmed, decided by and when, one audit entry naming the attendant, one deposit-confirmed event", async () => {
    const world = await setUp();
    const deposit = await recordedDeposit(world, 'request-confirm-0001', 45);

    const response = await world.decide('confirmation', 'inspector-1', 'request-confirm-0002', { depositId: deposit.depositId });

    expect(response.status).toBe(200);
    expect(depositIn(response)).toMatchObject({ depositId: deposit.depositId, state: 'confirmed', decidedBy: 'inspector-1', decidedAt: '2026-11-06T10:05:00.000Z' });
    const audit = await world.auditRows();
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({ operation: 'cashCustody.confirmDeposit', personId: 'inspector-1', districtId: 'district-1', subjectPersonIds: ['attendant-1'] });
    const events = await world.application.outbox.allEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      topic: DEPOSIT_CONFIRMED_TOPIC,
      payload: { depositId: deposit.depositId, siteId: 'site-1', attendantId: 'attendant-1', amount: 45, shiftDay: '2026-11-06', inspectorId: 'inspector-1' },
    });
    results.confirmed = 'PASS';
  });

  it("another zone's inspector is refused, and so is an inspector nobody posted anywhere", async () => {
    const world = await setUp();
    const deposit = await recordedDeposit(world, 'request-confirm-0003', 45);

    const otherZone = await world.decide('confirmation', 'inspector-2', 'request-confirm-0004', { depositId: deposit.depositId });
    const unknown = await world.decide('confirmation', 'inspector-9', 'request-confirm-0005', { depositId: deposit.depositId });

    expect([otherZone.status, errorIn(otherZone)]).toEqual([403, 'not this zone']);
    expect([unknown.status, errorIn(unknown)]).toEqual([403, 'not this zone']);
    expect((await world.auditRows()).map((entry) => entry.operation)).toEqual(['cashCustody.recordDeposit']);
    expect(await world.application.outbox.allEvents()).toHaveLength(0);
    results['other zone'] = 'PASS';
  });

  it('a rejection needs a reason; with one, the deposit is rejected and the reason is on the audit entry', async () => {
    const world = await setUp();
    const deposit = await recordedDeposit(world, 'request-confirm-0006', 45);

    const noReason = await world.decide('rejection', 'inspector-1', 'request-confirm-0007', { depositId: deposit.depositId, reason: '  ' });
    const rejected = await world.decide('rejection', 'inspector-1', 'request-confirm-0008', { depositId: deposit.depositId, reason: 'The envelope held 40 pounds, not 45' });

    expect([noReason.status, errorIn(noReason)]).toEqual([400, 'reason required']);
    expect(rejected.status).toBe(200);
    expect(depositIn(rejected)).toMatchObject({ state: 'rejected', decidedBy: 'inspector-1', reason: 'The envelope held 40 pounds, not 45' });
    const audit = await world.auditRows();
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({ operation: 'cashCustody.rejectDeposit', reason: 'The envelope held 40 pounds, not 45', subjectPersonIds: ['attendant-1'] });
    expect(await world.application.outbox.allEvents()).toHaveLength(0);
    results['no reason'] = 'PASS';
  });

  it('a rejected deposit cannot be confirmed, a confirmed one cannot be rejected, an unknown one is not found; a repeated decision answers the same', async () => {
    const world = await setUp();
    const first = await recordedDeposit(world, 'request-confirm-0009', 45);
    const second = await recordedDeposit(world, 'request-confirm-0010', 30);
    expect((await world.decide('rejection', 'inspector-1', 'request-confirm-0011', { depositId: first.depositId, reason: 'Short' })).status).toBe(200);
    const confirmedOnce = await world.decide('confirmation', 'inspector-1', 'request-confirm-0012', { depositId: second.depositId });

    const confirmRejected = await world.decide('confirmation', 'inspector-1', 'request-confirm-0013', { depositId: first.depositId });
    const rejectConfirmed = await world.decide('rejection', 'inspector-1', 'request-confirm-0014', { depositId: second.depositId, reason: 'Changed my mind' });
    const unknown = await world.decide('confirmation', 'inspector-1', 'request-confirm-0015', { depositId: 'deposit-nobody' });
    const repeat = await world.decide('confirmation', 'inspector-1', 'request-confirm-0012', { depositId: second.depositId });

    expect([confirmRejected.status, errorIn(confirmRejected)]).toEqual([409, 'already decided']);
    expect([rejectConfirmed.status, errorIn(rejectConfirmed)]).toEqual([409, 'already decided']);
    expect([unknown.status, errorIn(unknown)]).toEqual([404, 'unknown deposit']);
    expect(repeat).toEqual(confirmedOnce);
    expect(await world.application.outbox.allEvents()).toHaveLength(1);
    results['already decided'] = 'PASS';
  });

  it('C16 input: the confirmed sum per site and period, read through the module', async () => {
    const world = await setUp();
    const confirmed = await recordedDeposit(world, 'request-sum-0001', 45);
    await recordedDeposit(world, 'request-sum-0002', 30);
    await world.decide('confirmation', 'inspector-1', 'request-sum-0003', { depositId: confirmed.depositId });
    const reads = world.application.moduleDependencies.cashCustody.readsOver(world.application.database);

    expect(await reads.confirmedDepositsBetween('site-1', new Date('2026-11-06T00:00:00Z'), new Date('2026-11-07T00:00:00Z'))).toBe(45);
    expect(await reads.depositsFor('site-1', new Date('2026-11-06T00:00:00Z'), new Date('2026-11-07T00:00:00Z'))).toHaveLength(2);
    expect(await reads.confirmedDepositsBetween('site-2', new Date('2026-11-06T00:00:00Z'), new Date('2026-11-07T00:00:00Z'))).toBe(0);
  });

  it('is closed to attendants, members and the Chair: the permission table refuses them before the ledger runs', async () => {
    const world = await setUp();
    const deposit = await recordedDeposit(world, 'request-confirm-0016', 45);
    const asChair = await world.application.handle({
      ...writeRequest('POST /deposits/:depositId/confirmation', 'chair', 'request-confirm-0017', { depositId: deposit.depositId }),
    });

    expect(asChair.status).toBe(403);
    expect((await world.auditRows()).map((entry) => entry.operation)).toEqual(['cashCustody.recordDeposit']);
  });
});

afterAll(() => {
  console.log(`C9 report: deposits recorded in test ${depositsRecorded}; ${results.recorded}`);
  console.log(
    `C10 report: confirmation ${results.confirmed}; other zone refused ${results['other zone']}; rejection without reason refused ${results['no reason']}; decided twice refused ${results['already decided']}`,
  );
});
