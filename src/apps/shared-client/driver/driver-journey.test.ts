import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BOOTSTRAP_CHAIR_NAME_VARIABLE, BOOTSTRAP_CHAIR_PHONE_VARIABLE } from '../../../server/composition/bootstrap';
import { createLicensingStores } from '../../../server/modules/identity-and-registry/licensing-assignment-attendance/index';
import { signedSiteCodes } from '../../../server/modules/identity-and-registry/sites-and-areas/index';
import { createPriceList } from '../../../server/modules/parking-and-prices/committee-prices/index';
import { FixedClock } from '../../../server/shared/clock';
import { composeTestServer, type ComposedApplication } from '../../../server/test-support/compose-test-application';
import { publicRequest, readRequest, TEST_ADDRESS, writeRequest } from '../../../server/test-support/test-helpers';
import { fromAddress } from '../../test-support/from-address';
import { pathWith } from '../route-path';
import { DriverSignInClient } from '../sign-in/driver-sign-in-client';
import { HttpDriverAuthApi } from '../sign-in/http-driver-auth-api';
import { createDriverClient } from './driver-client';

const TOKEN_SECRET = 'journey-token-secret-long-enough';
const SITE_CODE_SECRET = 'journey-site-code-secret-long-enough';
const START = new Date('2026-12-01T09:00:00Z');
const HOUR = 60 * 60 * 1000;
const CHAIR_PHONE = '01099990001';
const CHAIR_PASSWORD = 'correct horse battery staple';
const DRIVER_PHONE = '01011112222';
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2195 },
];

const international = (phone: string): string => `+20${phone.slice(1)}`;

/** The committee sets up a street with a licensed attendant, the way the server runs it (`composeServer`, no stand-ins). */
async function streetSetUpByTheCommittee(application: ComposedApplication) {
  const bootstrap = await application.bootstrapFirstChair({ [BOOTSTRAP_CHAIR_PHONE_VARIABLE]: CHAIR_PHONE, [BOOTSTRAP_CHAIR_NAME_VARIABLE]: 'The Chair' });
  if (bootstrap.kind !== 'bootstrapped') throw new Error(`no Chair: ${JSON.stringify(bootstrap)}`);
  await application.accounts.signIn.setCommitteePassword(bootstrap.chairId, bootstrap.chairId, CHAIR_PASSWORD);
  await application.handle(publicRequest('/sign-in-codes', randomUUID(), { phone: CHAIR_PHONE }));
  const code = application.signInCodes.lastCodeSentTo(international(CHAIR_PHONE));
  const signedIn = await application.handle(publicRequest('/committee-sessions', randomUUID(), { phone: CHAIR_PHONE, code, password: CHAIR_PASSWORD }));
  const chair = (signedIn.body as { token: string }).token;
  const asChair = async (endpoint: string, body: Record<string, unknown>) => {
    const response = await application.handle({ ...writeRequest(endpoint, 'chair', randomUUID(), body), headers: { ...writeRequest(endpoint, 'chair', randomUUID(), body).headers, authorization: `Bearer ${chair}` } });
    if (response.status >= 400) throw new Error(`${endpoint}: ${response.status} ${JSON.stringify(response.body)}`);
    return response.body as Record<string, string | undefined>;
  };
  const must = (value: string | undefined, what: string): string => {
    if (value === undefined) throw new Error(`${what} missing from the answer`);
    return value;
  };
  const districtId = must((await asChair('/districts', { label: 'Zamalek' })).districtId, 'districtId');
  const zoneId = must((await asChair('/zones', { districtId, label: 'Zamalek zone 1' })).zoneId, 'zoneId');
  const siteId = must((await asChair('/sites', { zoneId, label: '26 July Street', outline: OUTLINE, capacity: 3 })).siteId, 'siteId');
  await asChair('PUT /sites/:siteId/opening-hours', { siteId, hours: 'daily 00:00-24:00' });
  const priced = await application.moduleDependencies.prices.applyApprovedVersion(
    { versionId: 'price-1', siteId, firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
    'approval-1',
  );
  if (!priced.applied) throw new Error(`price: ${priced.reason}`);
  const attendantId = must((await asChair('/people', { role: 'attendant', phone: '01012345679', displayName: 'Mahmoud Said' })).personId, 'personId');
  const licensing = createLicensingStores();
  await licensing.assignments.saveAttendant(application.database, { attendantId, siteId, shiftId: 'morning', assignedBy: bootstrap.chairId, assignedAt: START.toISOString() });
  await licensing.licences.add(application.database, { licenceId: 'licence-1', attendantId, issuedBy: bootstrap.chairId, issuedAt: START.toISOString() });
  await licensing.licences.appendChange(application.database, { licenceId: 'licence-1', from: null, to: 'valid', approvalRequestId: null, changedAt: START.toISOString() });
  const printed = await application.handle({ ...readRequest(pathWith('/attendants/:attendantId/badge-code', { attendantId }), chair, { attendantId, siteId }) });
  if (printed.status !== 200) throw new Error(`badge code: ${printed.status} ${JSON.stringify(printed.body)}`);
  return { districtId, zoneId, siteId, attendantId, badgeCode: (printed.body as { badgeCode: string }).badgeCode, codes: signedSiteCodes(SITE_CODE_SECRET, siteId) };
}

/** The driver signs in as the app does: phone, the code the recording sender kept, two taps. */
async function driverSignedIn(application: ComposedApplication) {
  const handle = fromAddress(application.handle, TEST_ADDRESS);
  const signIn = new DriverSignInClient({ api: new HttpDriverAuthApi({ handle }), createRequestId: randomUUID });
  expect((await signIn.submitPhone(DRIVER_PHONE)).ok).toBe(true);
  const code = application.signInCodes.lastCodeSentTo(international(DRIVER_PHONE)) ?? 'none';
  const session = await signIn.submitCode(code);
  if (!session.ok) throw new Error(`driver sign-in refused: ${session.error}`);
  return createDriverClient(handle, session.value.token, randomUUID);
}

describe('the driver journey, end to end on the server\'s own composition', () => {
  it('signs in, saves an Arabic plate, finds the street, parks, pays, gets the receipt, rates, reports with a photo, reads the alerts and checks the badge', async () => {
    const clock = new FixedClock(START);
    // The approvals desk is not composed yet, so the server's price list approves nothing; the journey takes one that does (P24).
    const application = composeTestServer({ tokenSecret: TOKEN_SECRET, siteCodeSecret: SITE_CODE_SECRET, clock, moduleDependencies: { prices: createPriceList({ isApproved: () => true }) } });
    const street = await streetSetUpByTheCommittee(application);
    const driver = await driverSignedIn(application);

    const carRef = (await driver.saveCar('ب ج د ١٢٣')) ['carRef'] as string;
    expect((await driver.cars()).map((car) => car.plate)).toEqual(['بجد123']);

    const nearby = await driver.nearby(30.0626, 31.2197);
    expect(nearby.map((site) => [site.siteId, site.open, site.band, site.firstHourFee])).toEqual([[street.siteId, true, 'free', 10]]);

    const opened = await driver.open(street.siteId, carRef, street.codes.entryCode);
    expect(opened.state).toBe('open');
    await expect(driver.open(street.siteId, carRef, street.codes.entryCode)).rejects.toMatchObject({ refusal: 'car already parked' });
    clock.advanceByMilliseconds(HOUR);
    const closed = await driver.close(opened.ticketId, street.codes.exitCode);
    expect(closed).toMatchObject({ ticketId: opened.ticketId, state: 'closed', fee: 10 });

    expect((await application.outboxDelivery.run()).failed).toBe(0);
    clock.advanceByMilliseconds(1000);
    const paid = await driver.pay(opened.ticketId);
    expect(paid.payment.state).toBe('paid');
    const receipt = await driver.receipt(opened.ticketId);
    expect(receipt).toMatchObject({ plate: 'بجد123', fee: 10 });

    expect(await driver.rate(opened.ticketId, 5)).toBe(5);
    const photoId = await driver.attachPhoto({ content: ONE_PIXEL_PNG, contentType: 'image/png' });
    expect(await driver.reportMisconduct(opened.ticketId, 'Asked for 30 EGP in cash before the scan.', photoId)).toBeTruthy();
    expect(await application.messages.misconductReports.reportsOfDistrict(application.database, street.districtId)).toHaveLength(1);

    expect((await application.outboxDelivery.run()).failed).toBe(0);
    const alerts = await driver.notifications();
    expect(alerts.map((alert) => alert.text)).toEqual([
      `Payment of 10 EGP recorded for ticket ${opened.ticketId}.`,
      `Your ticket ${opened.ticketId} is closed. Fee: 10 EGP.`,
    ]);

    const badge = await driver.badge(street.badgeCode);
    expect(badge).toEqual({ attendantId: street.attendantId, licenceState: 'valid', displayName: 'Mahmoud Said', siteId: street.siteId, zoneId: street.zoneId, districtId: street.districtId });
    await expect(driver.badge(street.badgeCode.slice(0, -2))).rejects.toMatchObject({ refusal: 'forged' });

    const history = await driver.tickets();
    expect(history.map((ticket) => [ticket.ticketId, ticket.state, ticket.paymentStatus])).toEqual([[opened.ticketId, 'closed', 'paid']]);
    console.log('Driver journey report: sign-in 2 taps; open, close, pay, receipt, rate, report, alerts, badge: all through the entry point.');
  });
});
