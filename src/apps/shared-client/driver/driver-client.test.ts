import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../server/shared/clock';
import { createAccountsStores } from '../../../server/modules/identity-and-registry/accounts-and-access-control/index';
import { BadgeCodeSigner } from '../../../server/modules/identity-and-registry/licensing-assignment-attendance/domain/badge-code-signer';
import { closedTicket, TicketSeeder } from '../../../server/modules/money-and-governance/payments/testing/payments-test-world';
import { composeTestApplication } from '../../../server/test-support/compose-test-application';
import { TEST_TOKEN_SECRET, tokenFor } from '../../../server/test-support/test-helpers';
import { ServerTransportError, type EntryPointHandle } from '../server-call';
import { createDriverClient, driverError, OFFLINE_MESSAGE } from './driver-client';

const START = new Date('2026-12-01T09:00:00Z');
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * The driver client over the composed application, in process (P12), for the parts Mahinour's screen gained: Arabic
 * plates, the badge scan, the misconduct report with a photo, the rating and the notifications. driver-1 owns one paid
 * and one unpaid ticket at site 1.
 */
async function setUp() {
  const clock = new FixedClock(START);
  const application = composeTestApplication({ tokenSecret: TEST_TOKEN_SECRET, clock });
  const accounts = createAccountsStores();
  await accounts.people.add(application.database, { personId: 'driver-1', role: 'driver', status: 'active', erased: false });
  const tickets = new TicketSeeder(application.database);
  await tickets.seed(closedTicket('ticket-paid', 10, { paymentStatus: 'paid' }));
  await tickets.seed(closedTicket('ticket-unpaid', 10));
  let serial = 1;
  const driver = createDriverClient(application.handle, tokenFor('driver'), () => `driver-req-${String(serial++).padStart(4, '0')}`);
  return { application, driver };
}

describe('the driver client', () => {
  it('saves an Egyptian plate typed in Arabic and shows it back as the server keeps it', async () => {
    const { driver } = await setUp();
    await driver.saveCar('ب ج د ١٢٣');
    expect((await driver.cars()).map((car) => car.plate)).toEqual(['بجد123']);
    await expect(driver.saveCar('AB ج 1')).rejects.toMatchObject({ refusal: 'invalid plate' });
  });

  it('reads a badge and shows a forged one as the server\'s word', async () => {
    const { driver } = await setUp();
    const badge = await driver.badge(new BadgeCodeSigner(TEST_TOKEN_SECRET).sign('attendant-9'));
    expect(badge).toEqual({ attendantId: 'attendant-9', licenceState: null, displayName: null, siteId: null, zoneId: null, districtId: null });
    await expect(driver.badge('SAYESB1.x.y')).rejects.toMatchObject({ refusal: 'forged' });
  });

  it('attaches a photo, files the misconduct report with it, and rates the paid ticket once', async () => {
    const { driver } = await setUp();
    const photoId = await driver.attachPhoto({ content: ONE_PIXEL_PNG, contentType: 'image/png' });
    expect(photoId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await driver.reportMisconduct('ticket-unpaid', 'No badge, asked for 30 EGP.', photoId)).toMatch(/^[0-9a-f-]{36}$/);
    expect(await driver.rate('ticket-paid', 4)).toBe(4);
    await expect(driver.rate('ticket-paid', 5)).rejects.toMatchObject({ refusal: 'already rated' });
    await expect(driver.rate('ticket-unpaid', 5)).rejects.toMatchObject({ refusal: 'ticket not paid' });
  });

  it('lists the notifications the server sent, newest first', async () => {
    const { application, driver } = await setUp();
    await application.messages.notifier.handle({ id: 'event-1', topic: 'ticket.closed', payload: { ticketId: 'ticket-unpaid', siteId: 'site-1', driverRef: 'driver-1', fee: 10 }, publishedAt: START.toISOString(), deliveredAt: null, deliveryAttempts: 0 });
    expect((await driver.notifications()).map((message) => message.text)).toEqual(['Your ticket ticket-unpaid is closed. Fee: 10 EGP.']);
  });

  it('turns a lost connection into the offline sentence, and sends nothing twice when the first answer was lost', async () => {
    const { application } = await setUp();
    let dropAnswer = true;
    const flaky: EntryPointHandle = async (request) => {
      const response = await application.handle(request);
      if (dropAnswer) {
        dropAnswer = false;
        throw new ServerTransportError();
      }
      return response;
    };
    let serial = 1;
    const driver = createDriverClient(flaky, tokenFor('driver'), () => `flaky-req-${String(serial++).padStart(4, '0')}`);
    await expect(driver.rate('ticket-paid', 3)).rejects.toBeInstanceOf(ServerTransportError);
    expect(await driver.rate('ticket-paid', 3)).toBe(3);
    expect((await application.audit.readByScope({ personId: 'driver-1', role: 'driver' })).filter((entry) => entry.operation === 'scores.rateTicket')).toHaveLength(1);
    expect(driverError(new ServerTransportError())).toBe(OFFLINE_MESSAGE);
  });
});
