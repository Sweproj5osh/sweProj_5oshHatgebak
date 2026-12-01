/**
 * Demo 5: the driver items of the team work plan that needed new server contracts (ADR-29), on the server's own
 * composition (`composeServer`, no stand-ins):
 *
 *   an Egyptian plate in Arabic  ->  the map with its band and fee  ->  park, pay  ->  rate the attendant
 *   -> report misconduct with a photo  ->  the alerts the server sent  ->  the attendant's badge, genuine and forged.
 *
 * Run from the repository root:   npx tsx demo/05-driver-badge-and-feedback.ts
 */
import { randomUUID } from 'node:crypto';
import { BOOTSTRAP_CHAIR_NAME_VARIABLE, BOOTSTRAP_CHAIR_PHONE_VARIABLE } from '../src/server/composition/bootstrap';
import { createLicensingStores } from '../src/server/modules/identity-and-registry/licensing-assignment-attendance/index';
import { signedSiteCodes } from '../src/server/modules/identity-and-registry/sites-and-areas/index';
import { createPriceList } from '../src/server/modules/parking-and-prices/committee-prices/index';
import { FixedClock } from '../src/server/shared/clock';
import { composeTestServer } from '../src/server/test-support/compose-test-application';
import { publicRequest, readRequest, TEST_ADDRESS, writeRequest } from '../src/server/test-support/test-helpers';
import { createDriverClient, driverError } from '../src/apps/shared-client/driver/driver-client';
import { pathWith } from '../src/apps/shared-client/route-path';
import { ServerTransportError } from '../src/apps/shared-client/server-call';
import { DriverSignInClient } from '../src/apps/shared-client/sign-in/driver-sign-in-client';
import { HttpDriverAuthApi } from '../src/apps/shared-client/sign-in/http-driver-auth-api';
import { fromAddress } from '../src/apps/test-support/from-address';
import { bold, demoDatabase, expectThat, note, say, scene, title } from './lib';

const TOKEN_SECRET = 'demo-token-secret-that-is-long-enough';
const SITE_CODE_SECRET = 'demo-site-code-secret-long-enough';
const CHAIR_PHONE = '01099990001';
const CHAIR_PASSWORD = 'correct horse battery staple';
const DRIVER_PHONE = '01011112222';
const START = new Date('2026-12-01T09:00:00Z');
const HOUR = 60 * 60 * 1000;
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2195 },
];

const international = (phone: string): string => `+20${phone.slice(1)}`;
const clock = new FixedClock(START);
// The approvals desk is not composed yet (DEMO.md, known gap 2), so this demo takes a price list that approves (P24).
const app = composeTestServer({
  database: await demoDatabase('driver_badge_and_feedback'),
  tokenSecret: TOKEN_SECRET,
  siteCodeSecret: SITE_CODE_SECRET,
  clock,
  moduleDependencies: { prices: createPriceList({ isApproved: () => true }) },
});
const handle = fromAddress(app.handle, TEST_ADDRESS);

function must(value: string | undefined, what: string): string {
  if (value === undefined) throw new Error(`${what} missing from the answer`);
  return value;
}

async function streetWithALicensedAttendant() {
  const bootstrap = await app.bootstrapFirstChair({ [BOOTSTRAP_CHAIR_PHONE_VARIABLE]: CHAIR_PHONE, [BOOTSTRAP_CHAIR_NAME_VARIABLE]: 'The Chair' });
  if (bootstrap.kind !== 'bootstrapped') throw new Error('no Chair');
  await app.accounts.signIn.setCommitteePassword(bootstrap.chairId, bootstrap.chairId, CHAIR_PASSWORD);
  await app.handle(publicRequest('/sign-in-codes', randomUUID(), { phone: CHAIR_PHONE }));
  const code = app.signInCodes.lastCodeSentTo(international(CHAIR_PHONE));
  const signedIn = await app.handle(publicRequest('/committee-sessions', randomUUID(), { phone: CHAIR_PHONE, code, password: CHAIR_PASSWORD }));
  const chair = (signedIn.body as { token: string }).token;
  const asChair = async (endpoint: string, body: Record<string, unknown>) => {
    const request = writeRequest(endpoint, 'chair', randomUUID(), body);
    const response = await app.handle({ ...request, headers: { ...request.headers, authorization: `Bearer ${chair}` } });
    if (response.status >= 400) throw new Error(`${endpoint}: ${response.status} ${JSON.stringify(response.body)}`);
    return response.body as Record<string, string | undefined>;
  };
  const districtId = must((await asChair('/districts', { label: 'Zamalek' })).districtId, 'districtId');
  const zoneId = must((await asChair('/zones', { districtId, label: 'Zamalek zone 1' })).zoneId, 'zoneId');
  const siteId = must((await asChair('/sites', { zoneId, label: '26 July Street', outline: OUTLINE, capacity: 3 })).siteId, 'siteId');
  await asChair('PUT /sites/:siteId/opening-hours', { siteId, hours: 'daily 00:00-24:00' });
  await app.moduleDependencies.prices.applyApprovedVersion({ versionId: 'price-1', siteId, firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' }, 'approval-1');
  const attendantId = must((await asChair('/people', { role: 'attendant', phone: '01012345679', displayName: 'Mahmoud Said' })).personId, 'personId');
  const licensing = createLicensingStores();
  await licensing.assignments.saveAttendant(app.database, { attendantId, siteId, shiftId: 'morning', assignedBy: bootstrap.chairId, assignedAt: START.toISOString() });
  await licensing.licences.add(app.database, { licenceId: 'licence-1', attendantId, issuedBy: bootstrap.chairId, issuedAt: START.toISOString() });
  await licensing.licences.appendChange(app.database, { licenceId: 'licence-1', from: null, to: 'valid', approvalRequestId: null, changedAt: START.toISOString() });
  const printed = await app.handle(readRequest(pathWith('/attendants/:attendantId/badge-code', { attendantId }), chair, { attendantId, siteId }));
  return { districtId, siteId, attendantId, badgeCode: (printed.body as { badgeCode: string }).badgeCode, codes: signedSiteCodes(SITE_CODE_SECRET, siteId) };
}

async function main(): Promise<void> {
  title('DEMO 5  -  The driver app completed: Arabic plates, badge, rating, report, alerts (real server wiring)');
  say('Every step is a request through the same entry point the server uses; only the phone network, the SMS provider and the message provider are recorded stand-ins.');

  scene(1, 'The committee sets up a street with a licensed attendant and prints the attendant\'s badge');
  const street = await streetWithALicensedAttendant();
  say(`Badge text printed for the attendant: ${bold(street.badgeCode.slice(0, 24))}… (signed with the site-code secret)`);

  scene(2, 'A driver signs in and saves an Egyptian plate typed in Arabic');
  const signIn = new DriverSignInClient({ api: new HttpDriverAuthApi({ handle }), createRequestId: randomUUID });
  await signIn.submitPhone(DRIVER_PHONE);
  const session = await signIn.submitCode(app.signInCodes.lastCodeSentTo(international(DRIVER_PHONE)) ?? 'none');
  if (!session.ok) throw new Error(`sign-in refused: ${session.error}`);
  const driver = createDriverClient(handle, session.value.token, randomUUID);
  const carRef = (await driver.saveCar('ب ج د ١٢٣'))['carRef'] as string;
  const plates = (await driver.cars()).map((car) => car.plate);
  expectThat(plates[0] === 'بجد123', `"ب ج د ١٢٣" is kept as one canonical plate: ${plates[0]}`);
  const mixed = await driver.saveCar('AB ج 1').then(() => 'accepted', driverError);
  expectThat(mixed === 'invalid plate', `Latin and Arabic letters on one plate are refused: "${mixed}"`);

  scene(3, 'The map shows the band and the fee (the two ports the composition root now binds)');
  const nearby = await driver.nearby(30.0626, 31.2197);
  expectThat(nearby[0]?.band === 'free' && nearby[0]?.firstHourFee === 10, `26 July Street: band "${nearby[0]?.band}", first hour ${nearby[0]?.firstHourFee} EGP`);

  scene(4, 'The driver parks for an hour, pays, and rates the attendant once');
  const opened = await driver.open(street.siteId, carRef, street.codes.entryCode);
  clock.advanceByMilliseconds(HOUR);
  const closed = await driver.close(opened.ticketId, street.codes.exitCode);
  expectThat(closed.fee === 10, `Closed after an hour: fee ${closed.fee} EGP`);
  const beforePaying = await driver.rate(opened.ticketId, 5).then(() => 'accepted', driverError);
  expectThat(beforePaying === 'ticket not paid', `Rating before paying is refused: "${beforePaying}"`);
  const paid = await driver.pay(opened.ticketId);
  expectThat(paid.payment.state === 'paid', `Paid in the app: ${paid.payment.state}`);
  expectThat((await driver.rate(opened.ticketId, 5)) === 5, 'Rated 5 stars after paying');
  const again = await driver.rate(opened.ticketId, 1).then(() => 'accepted', driverError);
  expectThat(again === 'already rated', `A second rating is refused: "${again}"`);
  note(`The site's average is ${await app.messages.ratings.averageOfSite(app.database, street.siteId)} stars, for Marcelino's per-attendant average (D15).`);

  scene(5, 'The driver reports misconduct with a photo, from the ticket, in one action');
  const photoId = await driver.attachPhoto({ content: ONE_PIXEL_PNG, contentType: 'image/png' });
  await driver.reportMisconduct(opened.ticketId, 'Asked for 30 EGP in cash before scanning.', photoId);
  const reports = await app.messages.misconductReports.reportsOfDistrict(app.database, street.districtId);
  expectThat(reports.length === 1 && reports[0]?.photoId === photoId, 'The report, with its photo, is with the committee member of the district');
  const entry = (await app.audit.readByScope({ personId: 'chair-1', role: 'chair' })).find((candidate) => candidate.operation === 'complaints.reportMisconduct');
  expectThat(entry !== undefined && !JSON.stringify(entry.input).includes('30 EGP'), 'The audit entry names the report but keeps its text out');

  scene(6, 'The alerts the server sent: one when the ticket closed, one when it was paid');
  const delivered = await app.outboxDelivery.run();
  const alerts = await driver.notifications();
  expectThat(delivered.failed === 0 && alerts.length === 2, `${alerts.length} alerts: ${alerts.map((alert) => `"${alert.text}"`).join(' / ')}`);
  await app.outboxDelivery.run();
  expectThat((await driver.notifications()).length === 2, 'A second outbox run sends nothing twice');

  scene(7, 'The driver checks the attendant\'s badge: genuine, then forged');
  const badge = await driver.badge(street.badgeCode);
  expectThat(badge.licenceState === 'valid' && badge.displayName === 'Mahmoud Said' && badge.siteId === street.siteId, `Genuine badge: ${badge.licenceState}, ${badge.displayName}, posted at ${badge.siteId}`);
  const forged = await driver.badge(street.badgeCode.replace(/.$/, (last) => (last === 'A' ? 'B' : 'A'))).then(() => 'accepted', driverError);
  expectThat(forged === 'forged', `One character changed: "${forged}"`);

  scene(8, 'Without a connection, nothing is sent and the driver is told so (task D6)');
  const offline = createDriverClient(async () => { throw new ServerTransportError(); }, session.value.token, randomUUID);
  const message = await offline.rate(opened.ticketId, 3).then(() => 'sent', driverError);
  expectThat(message === 'No connection. Nothing was sent; check the signal and try again.', `"${message}"`);
}

await main();
