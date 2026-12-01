import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared/clock';
import type { PersonId, Role } from '../../shared/identifiers';
import type { TableAccess } from '../../shared/unit-of-work';
import type { HttpRequest } from '../../http/http';
import { readRequest, testApplication, tokenFor, writeRequest } from '../../test-support/test-helpers';
import { createAccountsStores } from '../identity-and-registry/accounts-and-access-control/index';
import { createLicensingStores } from '../identity-and-registry/licensing-assignment-attendance/index';
import { createSitesStores, ROAD_BLOCKED } from '../identity-and-registry/sites-and-areas/index';
import { TableTicketStore, type Ticket } from '../parking-and-prices/ticketing/index';
import type { ComplaintCase } from './complaints';
import type { RoadBlockReport } from './inspections';
import type { MismatchReport } from './mismatch-reports';
import { seedStaffAtSite } from './sample-rows';
import { COMPLAINTS_TABLE, RATINGS_TABLE } from './tables';

/**
 * The staff side of Messages & Complaints through the entry point (tasks D13 to D15, ADR-32). District 1 holds zone 1
 * and site-1 (member-1, inspectors 1 and 2, attendant-1); district 2 holds zone 2 and site-2 (member-2, inspector-3,
 * attendant-2). The pipeline's own checks are the test application's; every scope decision below is the real one.
 */
const NOW = new Date('2026-12-01T10:00:00Z');
const ALWAYS_OPEN = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensMinute: 0, closesMinute: 24 * 60 }));

async function setUp() {
  const clock = new FixedClock(NOW);
  const application = testApplication({ clock });
  const { database } = application;
  await seedStaffAtSite(database);
  const { places, calendar } = createSitesStores();
  await places.addDistrict(database, { districtId: 'district-2', label: 'Dokki' });
  await places.addZone(database, { zoneId: 'zone-2', districtId: 'district-2', label: 'Dokki zone 1' });
  await places.addSite(database, { siteId: 'site-2', zoneId: 'zone-2', label: 'Tahrir Street', outline: [] });
  await calendar.replaceWeeklyHours(database, 'site-1', ALWAYS_OPEN);
  await addStaff(database, 'member-2', 'member', { memberDistrictId: 'district-2' });
  await addStaff(database, 'inspector-3', 'inspector', { inspectorZoneId: 'zone-2' });
  await addStaff(database, 'attendant-2', 'attendant', { attendantSiteId: 'site-2', licenceState: 'valid' });
  await createAccountsStores().people.add(database, { personId: 'driver-1', role: 'driver', status: 'active', erased: false });

  let counter = 0;
  const as = (role: Role, personId: PersonId = `${role}-1`) => ({
    write: (endpoint: string, body: Record<string, unknown>) => application.handle(signedAs(writeRequest(endpoint, role, `staff-side-${(counter += 1)}`, body), role, personId)),
    read: (endpoint: string, query: Record<string, string> = {}) => application.handle(readRequest(endpoint, tokenFor(role, { personId }), query)),
  });
  return { clock, application, database, as };
}

async function addStaff(database: TableAccess, personId: PersonId, role: Role, facts: Record<string, string>): Promise<void> {
  const accounts = createAccountsStores();
  await accounts.people.add(database, { personId, role, status: 'active', erased: false });
  await accounts.accessFacts.update(database, personId, (current) => ({ ...current, ...facts }));
}

function signedAs(request: HttpRequest, role: Role, personId: PersonId): HttpRequest {
  return { ...request, headers: { ...request.headers, authorization: `Bearer ${tokenFor(role, { personId })}` } };
}

const casesIn = (response: { body: unknown }): ComplaintCase[] => (response.body as { complaints: ComplaintCase[] }).complaints;
const errorOf = (response: { status: number; body: unknown }): [number, string] => [response.status, (response.body as { error: string }).error];

describe('complaints up the hierarchy', () => {
  it('an inspector complains about an attendant of their zone; it goes to the district member, and the text stays out of the audit entry', async () => {
    const { application, as } = await setUp();
    const filed = await as('inspector').write('/complaints', { aboutPersonId: 'attendant-1', text: 'Asked for 30 EGP, the posted price is 10' });
    expect(filed.status).toBe(201);
    expect(filed.body).toMatchObject({ state: 'filed', handledBy: 'member' });

    const inbox = casesIn(await as('member').read('/complaints'));
    expect(inbox.map((each) => [each.kind, each.filerRef, each.aboutPersonId, each.siteId, each.districtId, each.text])).toEqual([
      ['staff complaint', 'inspector-1', 'attendant-1', 'site-1', 'district-1', 'Asked for 30 EGP, the posted price is 10'],
    ]);
    expect(casesIn(await as('member', 'member-2').read('/complaints'))).toEqual([]);
    expect(casesIn(await as('inspector').read('/complaints')).map((each) => each.filerRef)).toEqual(['inspector-1']);

    const entry = (await application.audit.readByScope({ personId: 'chair-1', role: 'chair' })).find((each) => each.operation === 'complaints.file');
    expect(JSON.stringify(entry?.input)).not.toContain('30 EGP');
    expect(entry?.districtId).toBe('district-1');
  });

  it('refuses a complaint upward or sideways, outside the filer\'s scope, about a driver or nobody, and without text; nothing is kept', async () => {
    const { database, as } = await setUp();
    const text = 'Rude to drivers';
    expect(errorOf(await as('attendant').write('/complaints', { aboutPersonId: 'inspector-1', text }))).toEqual([403, 'cannot complain upward']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'member-1', text }))).toEqual([403, 'cannot complain upward']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'inspector-2', text }))).toEqual([403, 'cannot complain upward']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'attendant-2', text }))).toEqual([403, 'not allowed here']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'driver-1', text }))).toEqual([400, 'only about staff']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'nobody-9', text }))).toEqual([404, 'unknown person']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'attendant-1', text: '  ' }))).toEqual([400, 'text required']);
    expect(errorOf(await as('inspector').write('/complaints', { aboutPersonId: 'attendant-1', text, photoId: 'no-such-photo' }))).toEqual([404, 'unknown photo']);
    expect(await database.list(COMPLAINTS_TABLE)).toEqual([]);
  });

  it('a complaint about a member is not shown to that member, though it lies in their district', async () => {
    const { as } = await setUp();
    const filed = await as('chair').write('/complaints', { aboutPersonId: 'member-1', text: 'Waives tickets without visiting the site' });
    expect(filed.body).toMatchObject({ handledBy: 'chair' });
    expect(casesIn(await as('member').read('/complaints'))).toEqual([]);
    expect(casesIn(await as('chair').read('/complaints')).map((each) => each.aboutPersonId)).toEqual(['member-1']);
  });

  it('a member\'s complaint goes to the Chair: the member of the district cannot decide it, the Chair can', async () => {
    const { as } = await setUp();
    const filed = await as('member').write('/complaints', { aboutPersonId: 'inspector-1', text: 'Signs reports without visiting the sites' });
    expect(filed.body).toMatchObject({ handledBy: 'chair' });
    const complaintId = (filed.body as { complaintId: string }).complaintId;
    const decide = (role: Role) => as(role).write('POST /complaints/:complaintId/decision', { complaintId, decision: 'upheld', reason: 'Two sites never visited' });
    expect(errorOf(await decide('member'))).toEqual([403, 'not allowed here']);
    expect((await decide('chair')).status).toBe(200);
  });

  it('the member assigns, escalates with a reason, and the Chair decides once; the subject reads the decision\'s entry', async () => {
    const { application, as } = await setUp();
    const filed = await as('inspector').write('/complaints', { aboutPersonId: 'attendant-1', text: 'Kept the cash of two tickets' });
    const complaintId = (filed.body as { complaintId: string }).complaintId;
    const assign = (assigneeId: string, role: Role = 'member', personId?: PersonId) =>
      as(role, personId).write('POST /complaints/:complaintId/assignment', { complaintId, assigneeId });

    expect(errorOf(await assign('inspector-1'))).toEqual([409, 'cannot assign this person']);
    expect(errorOf(await assign('attendant-1'))).toEqual([409, 'cannot assign this person']);
    expect(errorOf(await assign('inspector-3'))).toEqual([409, 'cannot assign this person']);
    expect(errorOf(await assign('inspector-2', 'member', 'member-2'))).toEqual([403, 'not allowed here']);
    const assigned = await assign('inspector-2');
    expect(assigned.status).toBe(200);
    expect((assigned.body as { complaint: ComplaintCase }).complaint).toMatchObject({ state: 'assigned', assignedTo: 'inspector-2', assignedBy: 'member-1' });
    expect(casesIn(await as('inspector', 'inspector-2').read('/complaints')).map((each) => each.caseId)).toEqual([complaintId]);

    const escalate = (reason: string) => as('member').write('POST /complaints/:complaintId/escalation', { complaintId, reason });
    expect(errorOf(await escalate(' '))).toEqual([400, 'reason required']);
    expect((await escalate('The attendant is my cousin')).status).toBe(200);
    expect(errorOf(await escalate('Again'))).toEqual([403, 'not allowed here']);

    const decide = (role: Role, body: Record<string, unknown>) => as(role).write('POST /complaints/:complaintId/decision', { complaintId, ...body });
    expect(errorOf(await decide('member', { decision: 'upheld', reason: 'Proven' }))).toEqual([403, 'not allowed here']);
    expect(errorOf(await decide('chair', { decision: 'maybe', reason: 'Not sure' }))).toEqual([400, 'decision must be upheld or dismissed']);
    expect(errorOf(await decide('chair', { decision: 'upheld', reason: '' }))).toEqual([400, 'reason required']);
    const decided = await decide('chair', { decision: 'upheld', reason: 'The deposit receipts show the gap' });
    expect((decided.body as { complaint: ComplaintCase }).complaint).toMatchObject({ state: 'upheld', handledBy: 'chair', decidedBy: 'chair-1', escalatedBy: 'member-1' });
    expect(errorOf(await decide('chair', { decision: 'dismissed', reason: 'Changed my mind' }))).toEqual([409, 'already decided']);

    expect(casesIn(await as('member').read('/complaints'))).toEqual([]);
    expect(casesIn(await as('member').read('/complaints', { view: 'decided' })).map((each) => each.state)).toEqual(['upheld']);
    const seenBySubject = await application.audit.readByScope({ personId: 'attendant-1', role: 'attendant' });
    expect(seenBySubject.map((entry) => [entry.operation, entry.reason])).toEqual([['complaints.decide', 'The deposit receipts show the gap']]);
  });

  it('a driver\'s misconduct report lands in the district member\'s inbox and is decided like a complaint', async () => {
    const { database, as } = await setUp();
    await seedTicket(database, { ticketId: 'ticket-1', siteId: 'site-1', state: 'closed', paymentStatus: 'paid', closedAt: '2026-12-01T09:00:00.000Z' });
    const reported = await as('driver').write('/misconduct-reports', { ticketId: 'ticket-1', text: 'No badge, asked for a tip' });
    const reportId = (reported.body as { reportId: string }).reportId;
    expect(casesIn(await as('member').read('/complaints')).map((each) => [each.caseId, each.kind, each.handledBy])).toEqual([[reportId, 'driver report', 'member']]);
    const decided = await as('member').write('POST /complaints/:complaintId/decision', { complaintId: reportId, decision: 'dismissed', reason: 'The badge was in the car; spoke to both' });
    expect(decided.status).toBe(200);
    expect(errorOf(await as('chair').read('/complaints', { view: 'later' }))).toEqual([400, 'view must be open or decided']);
  });
});

describe('inspection reports', () => {
  it('an inspector files at a site of their zone; staff of the place list it; another zone\'s inspector is refused', async () => {
    const { as } = await setUp();
    const filed = await as('inspector').write('/inspection-reports', { siteId: 'site-1', text: 'Price board missing on the north side' });
    expect(filed.status).toBe(201);
    expect(errorOf(await as('inspector', 'inspector-3').write('/inspection-reports', { siteId: 'site-1', text: 'x' }))).toEqual([403, 'not allowed here']);
    expect(errorOf(await as('inspector').write('/inspection-reports', { siteId: 'site-1', text: '' }))).toEqual([400, 'text required']);
    const listed = await as('member').read('/inspection-reports', { districtId: 'district-1' });
    expect((listed.body as { reports: { inspectorRef: string; text: string; zoneId: string }[] }).reports.map((each) => [each.inspectorRef, each.zoneId, each.text])).toEqual([
      ['inspector-1', 'zone-1', 'Price board missing on the north side'],
    ]);
    expect(errorOf(await as('chair').read('/inspection-reports'))).toEqual([400, 'name the siteId, zoneId or districtId to list']);
  });
});

describe('road blocks', () => {
  it('reported by the attendant, confirmed by an inspector: the site takes no new ticket until the block is cleared', async () => {
    const { application, as } = await setUp();
    const registry = application.moduleDependencies.siteRegistry;
    expect(await registry.statusAt('site-1', NOW)).toMatchObject({ open: true });

    expect(errorOf(await as('attendant', 'attendant-2').write('/road-block-reports', { siteId: 'site-1', text: 'Blocked' }))).toEqual([403, 'not allowed here']);
    const reported = await as('attendant').write('/road-block-reports', { siteId: 'site-1', text: 'A truck is parked across the entrance' });
    expect(reported.body).toMatchObject({ state: 'reported' });
    const reportId = (reported.body as { reportId: string }).reportId;
    expect(await registry.statusAt('site-1', NOW)).toMatchObject({ open: true });

    const confirm = (personId: PersonId) => as('inspector', personId).write('POST /road-block-reports/:reportId/confirmation', { reportId });
    expect(errorOf(await confirm('inspector-3'))).toEqual([403, 'not allowed here']);
    expect((await confirm('inspector-1')).status).toBe(200);
    expect(await registry.statusAt('site-1', NOW)).toEqual({ open: false, free: false, reason: ROAD_BLOCKED });
    expect(await registry.isOpenAt('site-1', NOW)).toBe(false);
    expect(errorOf(await confirm('inspector-2'))).toEqual([409, 'already decided']);
    expect(errorOf(await as('attendant').write('/road-block-reports', { siteId: 'site-1', text: 'Still blocked' }))).toEqual([409, 'site already blocked']);

    const listed = await as('attendant').read('/road-block-reports', { siteId: 'site-1', state: 'confirmed' });
    expect((listed.body as { reports: RoadBlockReport[] }).reports.map((each) => [each.reportId, each.decidedBy])).toEqual([[reportId, 'inspector-1']]);

    const clear = (reason: string) => as('member').write('POST /road-block-reports/:reportId/clearance', { reportId, reason });
    expect(errorOf(await clear(''))).toEqual([400, 'reason required']);
    expect((await clear('The truck was towed at 11:00')).status).toBe(200);
    expect(await registry.statusAt('site-1', NOW)).toMatchObject({ open: true });
    expect(errorOf(await clear('Twice'))).toEqual([409, 'not a confirmed block']);
  });

  it('a report is rejected with a reason, never by the person who reported it, and leaves the site open', async () => {
    const { application, as } = await setUp();
    const reported = await as('inspector').write('/road-block-reports', { siteId: 'site-1', text: 'Market stalls on the road' });
    const reportId = (reported.body as { reportId: string }).reportId;
    const reject = (personId: PersonId, reason: string) => as('inspector', personId).write('POST /road-block-reports/:reportId/rejection', { reportId, reason });
    expect(errorOf(await as('inspector').write('POST /road-block-reports/:reportId/confirmation', { reportId }))).toEqual([409, 'cannot decide your own report']);
    expect(errorOf(await reject('inspector-2', ' '))).toEqual([400, 'reason required']);
    const rejected = await reject('inspector-2', 'The stalls leave both lanes free');
    expect((rejected.body as { report: RoadBlockReport }).report).toMatchObject({ state: 'rejected', rejectionReason: 'The stalls leave both lanes free' });
    expect(await application.moduleDependencies.siteRegistry.isOpenAt('site-1', NOW)).toBe(true);
    expect(errorOf(await as('chair').read('/road-block-reports', { zoneId: 'zone-1', state: 'gone' }))).toEqual([400, 'state must be reported, confirmed, rejected or cleared']);
  });
});

describe('mismatch reports', () => {
  it('a car parked with no ticket is recorded by its car reference, never its plate; a car with an open ticket here is no mismatch', async () => {
    const { application, database, as } = await setUp();
    const parked = await application.moduleDependencies.accounts.personalData.findOrCreateCarByPlate(database, 'XYZ 789');
    if (!parked.ok) throw new Error(parked.error);
    await seedTicket(database, { ticketId: 'ticket-open', siteId: 'site-1', carRef: parked.value.carRef, state: 'open', paymentStatus: 'unpaid' });

    const report = (body: Record<string, unknown>, personId?: PersonId) => as('inspector', personId).write('/mismatch-reports', { siteId: 'site-1', ...body });
    expect(errorOf(await report({ kind: 'car without ticket', plate: 'XYZ789' }))).toEqual([409, 'the car has an open ticket here']);
    const ticketless = await report({ kind: 'car without ticket', plate: 'ABC 123', text: 'Attendant took cash, no ticket' });
    expect(ticketless.status).toBe(201);
    const { carRef } = ticketless.body as { carRef: string };

    const entry = (await application.audit.readByScope({ personId: 'chair-1', role: 'chair' })).find((each) => each.operation === 'mismatches.report');
    expect(entry?.input).toEqual({ siteId: 'site-1', kind: 'car without ticket', carRef });
    expect(JSON.stringify(entry)).not.toContain('ABC');

    expect(errorOf(await report({ kind: 'car without ticket' }))).toEqual([400, 'plate required']);
    expect(errorOf(await report({ kind: 'car without ticket', plate: '!!' }))).toEqual([400, 'invalid plate']);
    expect(errorOf(await report({ kind: 'parked badly' }))).toEqual([400, 'kind must be car without ticket or ticket without car']);
    expect(errorOf(await report({ kind: 'car without ticket', plate: 'ABC123' }, 'inspector-3'))).toEqual([403, 'not allowed here']);
  });

  it('an open ticket whose car is gone is recorded with its ticket; a closed ticket or one of another site is no mismatch', async () => {
    const { database, as } = await setUp();
    await seedTicket(database, { ticketId: 'ticket-open', siteId: 'site-1', state: 'open', paymentStatus: 'unpaid' });
    await seedTicket(database, { ticketId: 'ticket-closed', siteId: 'site-1', state: 'closed', paymentStatus: 'paid', closedAt: '2026-12-01T09:00:00.000Z' });
    await seedTicket(database, { ticketId: 'ticket-elsewhere', siteId: 'site-2', state: 'open', paymentStatus: 'unpaid' });
    const report = (ticketId?: string) => as('inspector').write('/mismatch-reports', { siteId: 'site-1', kind: 'ticket without car', ...(ticketId === undefined ? {} : { ticketId }) });
    expect((await report('ticket-open')).status).toBe(201);
    expect(errorOf(await report('ticket-closed'))).toEqual([409, 'not an open ticket at this site']);
    expect(errorOf(await report('ticket-elsewhere'))).toEqual([409, 'not an open ticket at this site']);
    expect(errorOf(await report())).toEqual([400, 'ticket required']);

    const listed = await as('member').read('/mismatch-reports', { siteId: 'site-1' });
    expect((listed.body as { reports: MismatchReport[] }).reports.map((each) => [each.kind, each.ticketId, each.carRef, each.districtId])).toEqual([
      ['ticket without car', 'ticket-open', 'car-ticket-open', 'district-1'],
    ]);
  });
});

describe('the rating average per attendant', () => {
  it('counts the ratings of tickets closed at the attendant\'s site during their shifts, for the attendant and staff in scope', async () => {
    const { database, as } = await setUp();
    const attendance = createLicensingStores().attendance;
    await attendance.add(database, { attendanceId: 'shift-1', attendantId: 'attendant-1', siteId: 'site-1', shiftId: 'morning', clockedInAt: '2026-12-01T06:00:00.000Z', clockedOutAt: '2026-12-01T09:00:00.000Z' });
    await attendance.add(database, { attendanceId: 'shift-2', attendantId: 'attendant-1', siteId: 'site-1', shiftId: 'morning', clockedInAt: '2026-12-01T09:30:00.000Z' });
    const rated = async (ticketId: string, siteId: string, closedAt: string, stars: number) => {
      await seedTicket(database, { ticketId, siteId, state: 'closed', paymentStatus: 'paid', closedAt });
      await database.insert(RATINGS_TABLE, ticketId, { ticketId, siteId, stars, ratedAt: closedAt });
    };
    await rated('in-first-shift', 'site-1', '2026-12-01T08:00:00.000Z', 5);
    await rated('in-open-shift', 'site-1', '2026-12-01T09:45:00.000Z', 4);
    await rated('between-shifts', 'site-1', '2026-12-01T09:10:00.000Z', 1);
    await rated('other-site', 'site-2', '2026-12-01T08:00:00.000Z', 1);

    const read = (role: Role, personId?: PersonId, attendantId = 'attendant-1') => as(role, personId).read('/attendants/:attendantId/rating', { attendantId });
    expect((await read('inspector')).body).toEqual({ attendantId: 'attendant-1', average: 4.5, ratings: 2 });
    expect((await read('attendant')).status).toBe(200);
    expect(errorOf(await read('attendant', 'attendant-2'))).toEqual([403, 'not allowed here']);
    expect(errorOf(await read('member', 'member-2'))).toEqual([403, 'not allowed here']);
    expect((await read('chair', undefined, 'attendant-2')).body).toEqual({ attendantId: 'attendant-2', average: null, ratings: 0 });
    expect(errorOf(await read('chair', undefined, 'inspector-1'))).toEqual([404, 'unknown attendant']);
  });
});

async function seedTicket(database: TableAccess, ticket: Partial<Ticket> & Pick<Ticket, 'ticketId' | 'siteId' | 'state' | 'paymentStatus'>): Promise<void> {
  const whole: Ticket = {
    driverRef: 'driver-1',
    carRef: `car-${ticket.ticketId}`,
    openedAt: '2026-12-01T07:00:00.000Z',
    assisted: false,
    ...(ticket.state === 'closed' ? { fee: 10 } : {}),
    ...ticket,
  };
  const opened = await new TableTicketStore().openIfPossible(database, { requestKey: `staff-side-${ticket.ticketId}`, ticket: whole, capacity: 100 });
  if (!opened.ok) throw new Error(`could not seed ${ticket.ticketId}: ${opened.error}`);
}
