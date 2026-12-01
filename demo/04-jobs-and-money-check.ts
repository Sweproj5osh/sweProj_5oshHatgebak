/**
 * Demo 4: the scheduler, the jobs, the flags and the money check (Zeyad's slice of the team work plan), on the
 * project's test composition over a real PostgreSQL database, with the clock moved by hand so hours and months pass
 * in a second.
 *
 *   one due time runs once across three server copies  ->  a stale ticket is closed by the system
 *   -> a thirteen-month-old ticket loses its driver link  ->  a scan two kilometres away is accepted and flagged
 *   -> the hourly occupancy snapshot  ->  the committee's money check adds up  ->  notifications down, the close still lands
 *
 * Run from the repository root:   npx tsx demo/04-jobs-and-money-check.ts
 */
import { createAccountsStores } from '../src/server/modules/identity-and-registry/accounts-and-access-control/index';
import { createSitesStores } from '../src/server/modules/identity-and-registry/sites-and-areas/index';
import { createScheduler, type ScheduledJob } from '../src/server/modules/foundation/scheduler/index';
import { CLOSE_STALE_TICKETS_OPERATION, MAXIMUM_STAY_HOURS } from '../src/server/modules/foundation/jobs/stale-ticket-job';
import { TICKET_LINK_RETENTION_MONTHS } from '../src/server/modules/foundation/jobs/retention-job';
import { RETIRED_DRIVER_REF, TICKET_CLOSED_TOPIC, type Ticket } from '../src/server/modules/parking-and-prices/ticketing/index';
import { FixedClock } from '../src/server/shared/clock';
import type { EventSubscriber } from '../src/server/shared/events/event';
import type { HttpRequest } from '../src/server/http/http';
import { readRequest, testApplication, tokenFor, writeRequest } from '../src/server/test-support/test-helpers';
import { bold, demoDatabase, expectThat, note, say, scene, showExchange, title } from './lib';

const START = new Date('2026-11-30T06:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
];

/** A notifications reactor that is down: every event makes it throw (demo of task Z14). */
const brokenNotifications: EventSubscriber = {
  name: 'notifications',
  async handle(event) {
    await Promise.resolve();
    throw new Error(`notifications are down, could not react to ${event.topic}`);
  },
};

const clock = new FixedClock(START);
const app = testApplication({ clock, database: await demoDatabase('jobs_and_money_check'), subscribers: [brokenNotifications] });
let requestCounter = 0;
const nextRequestId = (): string => `demo4-request-${String((requestCounter += 1)).padStart(4, '0')}`;

async function send(label: string, request: HttpRequest) {
  const response = await app.handle(request);
  showExchange(label, request, response);
  return response;
}

const write = (label: string, line: string, role: 'driver' | 'attendant' | 'inspector', body: Record<string, unknown>) =>
  send(label, writeRequest(line, role, nextRequestId(), body));
const read = (label: string, line: string, token: string, query: Record<string, string> = {}) => send(label, readRequest(line, token, query));
const bodyOf = <Shape>(response: { body: unknown }): Shape => response.body as Shape;
const systemEntries = async (operation: string) => (await app.audit.readByScope({ personId: 'system', role: 'chair' })).filter((entry) => entry.operation === operation);

title('Demo 4: jobs, flags and the money check (the same code npm start runs, clock moved by hand)');

scene(1, 'A district, a zone, a street and the people');
const { places } = createSitesStores();
await places.addDistrict(app.database, { districtId: 'district-1', label: 'Zamalek' });
await places.addZone(app.database, { zoneId: 'zone-1', districtId: 'district-1', label: 'Zamalek zone 1' });
await places.addSite(app.database, { siteId: 'site-1', zoneId: 'zone-1', label: '26 July Street', outline: OUTLINE });
const accounts = createAccountsStores();
await accounts.people.add(app.database, { personId: 'inspector-1', role: 'inspector', status: 'active', erased: false });
await accounts.accessFacts.update(app.database, 'inspector-1', (facts) => ({ ...facts, inspectorZoneId: 'zone-1' }));
await app.moduleDependencies.prices.applyApprovedVersion(
  { versionId: 'price-1', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
  'approval-1',
);
say('26 July Street in Zamalek zone 1, 10 pounds the first hour, 5 each later hour, 50 a day. inspector-1 watches zone 1.');
const firstTick = await app.runDueJobs();
note(`the scheduler's first tick after start-up registers every job's calendar: ran ${firstTick.ran}, failed ${firstTick.failed}`);

scene(2, 'The scheduler: one due time runs once, even when three server copies tick together (task Z11, ADR-28)');
let runs = 0;
const dueNow = (): ScheduledJob => ({
  name: 'demo.dueNow',
  nextDueAfter: (after) => (after.getTime() < START.getTime() ? START : undefined),
  async run() {
    runs += 1;
  },
});
const copies = [1, 2, 3].map(() => {
  const copy = createScheduler({ database: app.database, reportFailure: (message) => say(message) });
  copy.register(dueNow());
  return copy;
});
const reports = await Promise.all(copies.map((copy) => copy.runDueJobs(START)));
say(`three copies ticked at ${START.toISOString()}: ran ${reports.map((report) => report.ran).join(' + ')}`);
expectThat(runs === 1, 'The job ran exactly once: the first copy to insert the attempt row owns it, the others see the row and step back');
let attempts = 0;
const flaky = createScheduler({ database: app.database, reportFailure: (message) => say(`log: ${message}`) });
flaky.register({
  name: 'demo.flaky',
  nextDueAfter: (after) => (after.getTime() < START.getTime() + HOUR ? new Date(START.getTime() + HOUR) : undefined),
  async run() {
    attempts += 1;
    if (attempts === 1) throw new Error('the provider did not answer');
  },
});
const failedOnce = await flaky.runDueJobs(new Date(START.getTime() + HOUR));
const retried = await flaky.runDueJobs(new Date(START.getTime() + 2 * HOUR));
expectThat(failedOnce.failed === 1 && retried.retried === 1 && retried.ran === 1, 'A failed due time is retried on the next tick and then counts as run');

scene(3, `A ticket open longer than ${MAXIMUM_STAY_HOURS} hours is closed by the system (task Z12)`);
const forgotten = bodyOf<{ ticket: Ticket }>(await write('driver scans in with car-forgotten', '/tickets', 'driver', { siteId: 'site-1', carRef: 'car-forgotten', entryCode: 'entry-site-1' })).ticket;
clock.advanceByMilliseconds((MAXIMUM_STAY_HOURS + 1) * HOUR);
note(`${MAXIMUM_STAY_HOURS + 1} hours pass; nobody scans out. The scheduler ticks.`);
await app.runDueJobs();
const swept = bodyOf<{ ticket: Ticket }>(await read('the ticket as the driver sees it', 'GET /tickets/:ticketId', tokenFor('driver'), { ticketId: forgotten.ticketId })).ticket;
expectThat(swept.state === 'closed' && swept.fee === 50, `Closed at the server's now with the capped fee of 50; the driver never scanned out`);
const sweepEntries = await systemEntries(CLOSE_STALE_TICKETS_OPERATION);
expectThat(sweepEntries.length === 1 && sweepEntries[0]?.actorKind === 'system', 'One audit entry by the system actor names the sweep');

scene(4, `Retention: ${TICKET_LINK_RETENTION_MONTHS} months after a close, the ticket forgets who parked (task Z13)`);
clock.advanceByMilliseconds(13 * 30 * DAY);
note('thirteen months pass. The scheduler ticks.');
await app.runDueJobs();
const retired = await app.moduleDependencies.tickets.findById(app.database, forgotten.ticketId);
expectThat(retired?.driverRef === RETIRED_DRIVER_REF && retired.fee === 50, `The driver reference is "${RETIRED_DRIVER_REF}"; the fee and the times stay whole`);

scene(5, 'A scan two kilometres from the street is accepted and flagged for the inspector (task B15)');
await app.moduleDependencies.prices.applyApprovedVersion(
  { versionId: 'price-2', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: new Date(clock.now().getTime() - DAY).toISOString() },
  'approval-2',
);
const farAway = await write('driver scans in from 2 km away', '/tickets', 'driver', { siteId: 'site-1', carRef: 'car-far', entryCode: 'entry-site-1', latitude: 2, longitude: 0 });
const flags = bodyOf<{ flags: { ticketId: string; distanceMeters: number }[] }>(
  await read("the inspector's far-away list for the zone", '/far-away-scan-flags', tokenFor('inspector', { personId: 'inspector-1' }), { zoneId: 'zone-1' }),
);
expectThat(farAway.status === 201, 'The scan is accepted: a driver is never refused for where the phone says it is');
expectThat(flags.flags.length === 1 && flags.flags[0]?.distanceMeters === 2000, 'One flag, 2,000 metres, on the inspector\'s list; the coordinates were never kept');
const openEntries = (await app.audit.readByScope({ personId: 'driver-1', role: 'driver' })).filter((entry) => entry.operation === 'ticketing.openTicket');
expectThat(openEntries.every((entry) => !JSON.stringify(entry.input).includes('latitude')), 'The audit entries of the scans carry no latitude or longitude');

scene(6, 'The hourly occupancy snapshot (derived data for the dashboard, never the truth)');
await write('driver scans in with car-second', '/tickets', 'driver', { siteId: 'site-1', carRef: 'car-second', entryCode: 'entry-site-1' });
clock.advanceByMilliseconds(HOUR);
await app.runDueJobs();
const occupancy = bodyOf<{ snapshots: { hour: string; openTickets: number; capacity: number }[] }>(
  await read('the committee reads the last hours of the street', 'GET /sites/:siteId/occupancy', tokenFor('chair'), { siteId: 'site-1', hours: '1' }),
);
expectThat(occupancy.snapshots[0]?.openTickets === 2 && occupancy.snapshots[0]?.capacity === 5, 'The snapshot says 2 open tickets of 5 spaces at the top of the hour');

scene(7, 'The money check adds up (tasks C16, C17)');
for (const carRef of ['car-far', 'car-second']) {
  const tickets = bodyOf<{ tickets: Ticket[] }>(await app.handle(readRequest('/tickets', tokenFor('driver')))).tickets;
  const open = tickets.find((ticket) => ticket.carRef === carRef && ticket.state === 'open');
  if (open !== undefined) await write(`driver scans out with ${carRef}`, 'POST /tickets/:ticketId/closure', 'driver', { ticketId: open.ticketId, exitCode: 'exit-site-1' });
}
const closed = bodyOf<{ tickets: Ticket[] }>(await app.handle(readRequest('/tickets', tokenFor('driver')))).tickets.filter((ticket) => ticket.state === 'closed' && ticket.driverRef === 'driver-1');
const [paidInApp, paidInCash] = closed;
if (paidInApp === undefined || paidInCash === undefined) throw new Error('two closed tickets were expected');
await write('driver pays one ticket in the app', '/payments', 'driver', { ticketId: paidInApp.ticketId });
await write('the attendant ticks the other as cash', '/cash-ticks', 'attendant', { ticketId: paidInCash.ticketId });
const deposit = bodyOf<{ deposit: { depositId: string } }>(await write('the attendant deposits 7 pounds', '/deposits', 'attendant', { amount: 7 })).deposit;
await send(
  'the inspector confirms the deposit',
  { ...writeRequest('POST /deposits/:depositId/confirmation', 'inspector', nextRequestId(), { depositId: deposit.depositId }), headers: { authorization: `Bearer ${tokenFor('inspector', { personId: 'inspector-1' })}`, 'x-request-id': `demo4-confirm-${requestCounter}` } },
);
const month = `${clock.now().getUTCFullYear()}-${String(clock.now().getUTCMonth() + 1).padStart(2, '0')}`;
const dashboard = bodyOf<{ districts: { districtId: string; totals: Record<string, number>; sites: { siteId: string; figures: Record<string, number> }[] }[] }>(
  await read('the Chair reads the money check of this month', '/money-check', tokenFor('chair'), { month }),
);
const street = dashboard.districts[0]?.sites[0]?.figures;
const expectedDue = (paidInApp.fee ?? 0) + (paidInCash.fee ?? 0);
expectThat(street?.due === expectedDue, `Due ${street?.due} = the fees of the two tickets closed this month`);
expectThat(street?.paidInApp === paidInApp.fee && street?.cashTicked === paidInCash.fee, `Paid in app ${street?.paidInApp}, cash ticked ${street?.cashTicked}: each read from the module that owns it`);
expectThat(street?.depositsConfirmed === 7 && street?.gap === (paidInCash.fee ?? 0) - 7, `Deposits confirmed 7, gap ${street?.gap} = cash ticked minus deposited; nothing is stored, the tickets, payments and deposits are the truth`);
const member = await read('a member of another district asks for Zamalek', '/money-check', tokenFor('member', { districtId: 'district-9' }), { month, districtId: 'district-9' });
expectThat(member.status === 200 && bodyOf<{ districts: unknown[] }>(member).districts.length === 0, 'A member sees only their own district: nothing of Zamalek');
const csv = await read('the Chair downloads the month as a file', '/money-check/export.csv', tokenFor('chair'), { month });
say(bold(String(csv.body).trim().split('\r\n').join('\n    ')));
expectThat(csv.contentType === 'text/csv; charset=utf-8', 'The export is a comma-separated-values file');

scene(8, 'Notifications are down, and nothing the driver did failed because of it (task Z14)');
const delivery = await app.outboxDelivery.run();
const waiting = await app.outbox.undelivered();
expectThat(delivery.delivered === 0 && waiting.some((event) => event.topic === TICKET_CLOSED_TOPIC), `The reactor threw on every event; ${waiting.length} events wait for the next delivery, every close above still landed`);

console.log('');
say(process.exitCode === 1 ? 'Some claims FAILED: see above.' : bold('Every claim passed.'));
await app.database.close();
