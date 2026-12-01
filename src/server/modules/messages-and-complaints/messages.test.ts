import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared/clock';
import { readRequest, TEST_TOKEN_SECRET, testApplication, tokenFor, writeRequest } from '../../test-support/test-helpers';
import type { ComposedApplication } from '../../test-support/compose-test-application';
import { createAccountsStores } from '../identity-and-registry/accounts-and-access-control/index';
import { createLicensingStores } from '../identity-and-registry/licensing-assignment-attendance/index';
import { BadgeCodeSigner } from '../identity-and-registry/licensing-assignment-attendance/domain/badge-code-signer';
import { createSitesStores } from '../identity-and-registry/sites-and-areas/index';
import { closedTicket, TicketSeeder } from '../money-and-governance/payments/testing/payments-test-world';
import { MAXIMUM_PHOTO_BYTES } from './photos';

const START = new Date('2026-12-01T09:00:00Z');
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const OUTLINE = [
  { latitude: 30.0624, longitude: 31.2195 },
  { latitude: 30.0624, longitude: 31.2199 },
  { latitude: 30.0628, longitude: 31.2199 },
];

/** Site 1 lies in zone 1 of district 1; driver-1 has a paid ticket and an unpaid one there, driver-2 a paid one. */
async function setUp() {
  const clock = new FixedClock(START);
  const application = testApplication({ clock });
  const { places } = createSitesStores();
  await places.addDistrict(application.database, { districtId: 'district-1', label: 'Zamalek' });
  await places.addZone(application.database, { zoneId: 'zone-1', districtId: 'district-1', label: 'Zamalek zone 1' });
  await places.addSite(application.database, { siteId: 'site-1', zoneId: 'zone-1', label: '26 July Street', outline: OUTLINE });
  await application.moduleDependencies.prices.applyApprovedVersion(
    { versionId: 'price-1', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
    'approval-1',
  );
  const tickets = new TicketSeeder(application.database);
  await tickets.seed(closedTicket('ticket-paid', 10, { paymentStatus: 'paid' }));
  // Closed an hour before START, so driver-1 is not yet past the unpaid-ticket block time when parking again (ADR-30).
  await tickets.seed(closedTicket('ticket-unpaid', 10, { openedAt: '2026-12-01T06:00:00.000Z', closedAt: '2026-12-01T08:00:00.000Z' }));
  await tickets.seed(closedTicket('ticket-of-driver-2', 10, { driverRef: 'driver-2', carRef: 'car-2', paymentStatus: 'paid' }));
  return { clock, application };
}

async function attachPhoto(application: ComposedApplication, requestId: string, content = ONE_PIXEL_PNG, contentType = 'image/png') {
  return application.handle(writeRequest('/photos', 'driver', requestId, { content, contentType }));
}

describe('photo evidence', () => {
  it('stores a picture under a photo id and refuses a type that is not an image, text that is not base64 and a picture over the cap', async () => {
    const { application } = await setUp();
    const attached = await attachPhoto(application, 'photo-0001');
    expect(attached.status).toBe(201);
    expect((attached.body as { photoId: string }).photoId).toMatch(/^[0-9a-f-]{36}$/);
    expect((await attachPhoto(application, 'photo-0002', ONE_PIXEL_PNG, 'text/plain')).status).toBe(415);
    expect((await attachPhoto(application, 'photo-0003', 'not base64!')).status).toBe(400);
    const tooLarge = 'A'.repeat(Math.ceil((MAXIMUM_PHOTO_BYTES + 3) / 3) * 4);
    expect((await attachPhoto(application, 'photo-0004', tooLarge)).status).toBe(413);
  });

  it('keeps the picture out of the audit entry and names the photo id instead', async () => {
    const { application } = await setUp();
    const attached = await attachPhoto(application, 'photo-0001');
    const entries = await application.audit.readByScope({ personId: 'driver-1', role: 'driver' });
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0]?.input)).not.toContain(ONE_PIXEL_PNG.slice(0, 20));
    expect(entries[0]?.input).toEqual({ contentType: 'image/png' });
    expect((attached.body as { photoId: string }).photoId).toBeDefined();
  });
});

describe('a misconduct report from the ticket', () => {
  it('files in one action with a photo, lands in the site\'s district, and keeps the text out of the audit entry', async () => {
    const { application } = await setUp();
    const photoId = ((await attachPhoto(application, 'photo-0001')).body as { photoId: string }).photoId;
    const filed = await application.handle(writeRequest('/misconduct-reports', 'driver', 'report-0001', { ticketId: 'ticket-unpaid', text: 'Asked for 30 EGP, posted price is 10.', photoId }));
    expect(filed.status).toBe(201);
    expect(filed.body).toMatchObject({ state: 'filed' });
    const reports = await application.messages.misconductReports.reportsOfDistrict(application.database, 'district-1');
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ ticketId: 'ticket-unpaid', siteId: 'site-1', districtId: 'district-1', filerRef: 'driver-1', photoId, text: 'Asked for 30 EGP, posted price is 10.' });
    const entry = (await application.audit.readByScope({ personId: 'driver-1', role: 'driver' })).find((candidate) => candidate.operation === 'complaints.reportMisconduct');
    expect(JSON.stringify(entry?.input)).not.toContain('30 EGP');
    expect(entry?.districtId).toBe('district-1');
  });

  it('refuses another driver\'s ticket as unknown, an empty text, and a photo nobody attached', async () => {
    const { application } = await setUp();
    const other = await application.handle(writeRequest('/misconduct-reports', 'driver', 'report-0001', { ticketId: 'ticket-of-driver-2', text: 'x' }));
    expect(other.status).toBe(404);
    expect((await application.handle(writeRequest('/misconduct-reports', 'driver', 'report-0002', { ticketId: 'ticket-unpaid', text: '   ' }))).status).toBe(400);
    expect((await application.handle(writeRequest('/misconduct-reports', 'driver', 'report-0003', { ticketId: 'ticket-unpaid', text: 'x', photoId: 'nope' }))).status).toBe(404);
    expect(await application.messages.misconductReports.reportsOfDistrict(application.database, 'district-1')).toEqual([]);
  });
});

describe('rating the attendant after paying', () => {
  it('takes one rating per paid ticket and refuses a second, an unpaid ticket, another driver\'s ticket and stars outside 1 to 5', async () => {
    const { application } = await setUp();
    const rated = await application.handle(writeRequest('PUT /tickets/:ticketId/rating', 'driver', 'rate-0001', { ticketId: 'ticket-paid', stars: 4 }));
    expect(rated.status).toBe(201);
    expect(rated.body).toEqual({ ticketId: 'ticket-paid', stars: 4 });
    expect((await application.handle(writeRequest('PUT /tickets/:ticketId/rating', 'driver', 'rate-0002', { ticketId: 'ticket-paid', stars: 5 }))).body).toMatchObject({ error: 'already rated' });
    expect((await application.handle(writeRequest('PUT /tickets/:ticketId/rating', 'driver', 'rate-0003', { ticketId: 'ticket-unpaid', stars: 5 }))).status).toBe(409);
    expect((await application.handle(writeRequest('PUT /tickets/:ticketId/rating', 'driver', 'rate-0004', { ticketId: 'ticket-of-driver-2', stars: 5 }))).status).toBe(404);
    expect((await application.handle(writeRequest('PUT /tickets/:ticketId/rating', 'driver', 'rate-0005', { ticketId: 'ticket-paid', stars: 6 }))).status).toBe(400);
    expect(await application.messages.ratings.averageOfSite(application.database, 'site-1')).toBe(4);
    expect(await application.messages.ratings.averageOfSite(application.database, 'site-2')).toBeUndefined();
  });
});

describe('notifications', () => {
  it('sends the driver one message when a ticket closes and one when it is paid, lists them newest first, and never repeats one', async () => {
    const { clock, application } = await setUp();
    const opened = await application.handle(writeRequest('/tickets', 'driver', 'open-0001', { siteId: 'site-1', carRef: 'car-1', entryCode: 'entry-site-1' }));
    expect(opened.status).toBe(201);
    const ticketId = (opened.body as { ticket: { ticketId: string } }).ticket.ticketId;
    clock.advanceByMilliseconds(60 * 60 * 1000);
    const closed = await application.handle(writeRequest('/tickets/:ticketId/closure', 'driver', 'close-0001', { ticketId, exitCode: 'exit-site-1' }));
    expect(closed.status, JSON.stringify(closed.body)).toBeLessThan(300);
    expect((await application.outboxDelivery.run()).failed).toBe(0);
    clock.advanceByMilliseconds(1000);
    const paid = await application.handle(writeRequest('/payments', 'driver', 'pay-0001', { ticketId: 'ticket-unpaid' }));
    expect(paid.status, JSON.stringify(paid.body)).toBeLessThan(300);
    expect((await application.outboxDelivery.run()).failed).toBe(0);
    await application.outboxDelivery.run();

    const listed = await application.handle(readRequest('/notifications', tokenFor('driver')));
    expect(listed.status).toBe(200);
    const texts = (listed.body as { messages: { text: string }[] }).messages.map((message) => message.text);
    expect(texts).toEqual([`Payment of 10 EGP recorded for ticket ticket-unpaid.`, expect.stringContaining(`Your ticket ${ticketId} is closed. Fee:`)]);
    expect(application.messageDeliveries.sentTo('driver-1')).toHaveLength(2);
    const otherDriver = await application.handle(readRequest('/notifications', tokenFor('driver', { personId: 'driver-2' })));
    expect(otherDriver.body).toEqual({ messages: [] });
  });

  it('never fails the close when delivery fails, and sends the kept message when the provider answers again', async () => {
    const { clock, application } = await setUp();
    const delivery = application.messageDeliveries;
    const sendOnce = delivery.send.bind(delivery);
    let providerDown = true;
    delivery.send = async (message) => {
      if (providerDown) throw new Error('provider down');
      await sendOnce(message);
    };
    const opened = await application.handle(writeRequest('/tickets', 'driver', 'open-0001', { siteId: 'site-1', carRef: 'car-1', entryCode: 'entry-site-1' }));
    const ticketId = (opened.body as { ticket: { ticketId: string } }).ticket.ticketId;
    clock.advanceByMilliseconds(60 * 60 * 1000);
    expect((await application.handle(writeRequest('/tickets/:ticketId/closure', 'driver', 'close-0001', { ticketId, exitCode: 'exit-site-1' }))).status).toBeLessThan(300);
    expect((await application.outboxDelivery.run()).failed).toBe(1);
    expect(delivery.count()).toBe(0);
    providerDown = false;
    expect((await application.outboxDelivery.run()).failed).toBe(0);
    expect(delivery.sentTo('driver-1')).toHaveLength(1);
    expect(await application.messages.notifier.retryFailedDeliveries()).toBe(0);
  });
});

describe('the attendant\'s badge', () => {
  async function seedLicensedAttendant(application: ComposedApplication) {
    const accounts = createAccountsStores();
    await accounts.people.add(application.database, { personId: 'attendant-1', role: 'attendant', status: 'active', erased: false });
    await accounts.personalData.addDetails(application.database, { personRef: 'attendant-1', displayName: 'Mahmoud Said', phone: '+201011111111' });
    await accounts.people.add(application.database, { personId: 'attendant-2', role: 'attendant', status: 'active', erased: false });
    await accounts.people.add(application.database, { personId: 'chair-1', role: 'chair', status: 'active', erased: false });
    const licensing = createLicensingStores();
    await licensing.assignments.saveAttendant(application.database, { attendantId: 'attendant-1', siteId: 'site-1', shiftId: 'morning', assignedBy: 'member-1', assignedAt: START.toISOString() });
    await licensing.licences.add(application.database, { licenceId: 'licence-1', attendantId: 'attendant-1', issuedBy: 'member-1', issuedAt: START.toISOString() });
    await licensing.licences.appendChange(application.database, { licenceId: 'licence-1', from: null, to: 'valid', approvalRequestId: null, changedAt: START.toISOString() });
  }

  it('shows the driver the licence state, the place and the name behind a genuine badge, and "no licence" for an unlicensed attendant', async () => {
    const { application } = await setUp();
    await seedLicensedAttendant(application);
    const signer = new BadgeCodeSigner(TEST_TOKEN_SECRET);
    const scanned = await application.handle(readRequest('/attendant-badges', tokenFor('driver'), { code: signer.sign('attendant-1') }));
    expect(scanned.status).toBe(200);
    expect(scanned.body).toEqual({ attendantId: 'attendant-1', licenceState: 'valid', displayName: 'Mahmoud Said', siteId: 'site-1', zoneId: 'zone-1', districtId: 'district-1' });
    const unlicensed = await application.handle(readRequest('/attendant-badges', tokenFor('driver'), { code: signer.sign('attendant-2') }));
    expect(unlicensed.body).toEqual({ attendantId: 'attendant-2', licenceState: null, displayName: null, siteId: null, zoneId: null, districtId: null });
  });

  it('calls a forged badge forged and reveals nothing, and leaves no audit entry for a scan', async () => {
    const { application } = await setUp();
    const forged = await application.handle(readRequest('/attendant-badges', tokenFor('driver'), { code: 'SAYESB1.YXR0ZW5kYW50LTE.forged' }));
    expect(forged.status).toBe(400);
    expect(forged.body).toMatchObject({ error: 'forged' });
    expect(await application.audit.readByScope({ personId: 'driver-1', role: 'driver' })).toEqual([]);
  });

  it('gives the Chair the badge code to print, which scans back to the same attendant, and refuses a driver', async () => {
    const { application } = await setUp();
    await seedLicensedAttendant(application);
    const printed = await application.handle(readRequest('/attendants/:attendantId/badge-code', tokenFor('chair'), { attendantId: 'attendant-1', siteId: 'site-1' }));
    expect(printed.status).toBe(200);
    const { badgeCode } = printed.body as { badgeCode: string };
    expect(new BadgeCodeSigner(TEST_TOKEN_SECRET).verify(badgeCode)).toEqual({ ok: true, value: 'attendant-1' });
    expect((await application.handle(readRequest('/attendants/:attendantId/badge-code', tokenFor('driver'), { attendantId: 'attendant-1', siteId: 'site-1' }))).status).toBe(403);
  });
});
