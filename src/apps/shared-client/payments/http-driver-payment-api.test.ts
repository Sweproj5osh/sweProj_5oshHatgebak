import { describe, expect, it } from 'vitest';
import { TEST_TOKEN_SECRET, testApplication, tokenFor } from '../../../server/test-support/test-helpers';
import { freshTestDatabase } from '../../../server/test-support/postgres-test-database';
import { respond, type HttpResponse } from '../../../server/shared/operation-contract';
import { REQUEST_ID_HEADER } from '../../../server/shared/request-id';
import { closedTicket, openTicket, TicketSeeder } from '../../../server/modules/money-and-governance/payments/testing/payments-test-world';
import { platesFor, priceListFor, TEST_PRICE } from '../../test-support/ticketing-ports';
import { FixedClock } from '../../../server/shared/clock';
import { DriverScanClient } from '../scanning/driver-scan-client';
import { HttpTicketScanApi } from '../scanning/http-ticket-scan-api';
import type { ServerRequest } from '../server-call';
import { DriverPaymentRefusedError } from './driver-payment-api';
import { HttpDriverPaymentApi } from './http-driver-payment-api';

const PAYMENT = { paymentId: 'payment-1', ticketId: 'ticket-1', amount: 11, method: 'app', state: 'paid' };
const RECEIPT = { ticketId: 'ticket-1', siteId: 'site-1', openedAt: '2026-11-09T08:00:00.000Z', closedAt: '2026-11-09T09:00:00.000Z', hours: 1, fee: 11, plate: 'ABC123' };

function recordingApi(answer: HttpResponse) {
  const requests: ServerRequest[] = [];
  const api = new HttpDriverPaymentApi({
    handle: async (request) => {
      requests.push(request);
      return answer;
    },
    token: () => 'driver-token',
  });
  return { api, requests };
}

/** The composed application with Amina's real payments module: the fee's last digit scripts the fake provider (1 paid, 3 pending). */
async function pipelineApi(tickets: readonly { ticketId: string; fee: number; open?: boolean }[]) {
  const app = testApplication({ tokenSecret: TEST_TOKEN_SECRET });
  const seeder = new TicketSeeder(app.database);
  for (const ticket of tickets) {
    await seeder.seed(ticket.open === true ? openTicket(ticket.ticketId) : closedTicket(ticket.ticketId, ticket.fee));
  }
  const api = new HttpDriverPaymentApi({ handle: app.handle, token: () => tokenFor('driver') });
  return { api, audit: app.audit };
}

describe('D4 data layer: pay and receipt over the HTTP entry point', () => {
  it('the pay request carries only the ticket id in the body and the request id in the header, never an amount (Rule I)', async () => {
    const { api, requests } = recordingApi(respond(201, { payment: PAYMENT }));

    const payment = await api.pay('ticket-1', 'request-0001');

    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/payments',
        query: {},
        headers: { authorization: 'Bearer driver-token', [REQUEST_ID_HEADER]: 'request-0001' },
        body: { ticketId: 'ticket-1' },
      },
    ]);
    expect(payment).toEqual({ payment: PAYMENT });
  });

  it('is accepted by a server that declares Amina\'s schema { ticketId }: the pipeline would refuse any extra field with 400', async () => {
    const { api, audit } = await pipelineApi([{ ticketId: 'ticket-1', fee: 11 }]);

    const paid = await api.pay('ticket-1', 'd4-http-req-0001');

    expect(paid.payment).toMatchObject({ ticketId: 'ticket-1', amount: 11, method: 'app', state: 'paid' });
    expect(paid.message).toBeUndefined();
    const entries = await audit.readByScope({ personId: 'driver-1', role: 'driver' });
    expect(entries.map((entry) => [entry.operation, entry.input])).toEqual([['payments.payInApp', { ticketId: 'ticket-1' }]]);
  });

  it('reads the 202 answer of a pending attempt: the attempt plus "pay later or pay cash", not a refusal and not paid', async () => {
    const { api } = await pipelineApi([{ ticketId: 'ticket-2', fee: 13 }]);

    const answer = await api.pay('ticket-2', 'd4-http-req-0002');

    expect(answer.payment).toMatchObject({ ticketId: 'ticket-2', amount: 13, method: 'app', state: 'pending' });
    expect(answer.message).toBe('pay later or pay cash');
  });

  it('shows Amina\'s 409 refusals by their word', async () => {
    const { api } = await pipelineApi([{ ticketId: 'ticket-open', fee: 0, open: true }]);

    await expect(api.pay('ticket-open', 'd4-http-req-0003')).rejects.toEqual(new DriverPaymentRefusedError('ticket not closed'));
    await expect(api.pay('ticket-nobody', 'd4-http-req-0004')).rejects.toEqual(new DriverPaymentRefusedError('unknown ticket'));
  });

  it('the receipt is a GET with the request id header, because showing the plate is a logged read (P9)', async () => {
    const { api, requests } = recordingApi(respond(200, { receipt: RECEIPT }));

    const receipt = await api.receipt('ticket-1', 'request-0002');

    expect(requests).toEqual([
      {
        method: 'GET',
        path: '/tickets/ticket-1/receipt',
        query: { ticketId: 'ticket-1' },
        headers: { authorization: 'Bearer driver-token', [REQUEST_ID_HEADER]: 'request-0002' },
      },
    ]);
    expect(receipt).toEqual(RECEIPT);
  });

  it('reads the receipt from Karim\'s composed ticketing.receipt, a logged read: the plate from the join and one audit entry naming the request', async () => {
    const clock = new FixedClock(new Date('2026-11-09T08:00:00Z'));
    const prices = await priceListFor(['site-1'], freshTestDatabase());
    const app = testApplication({ tokenSecret: TEST_TOKEN_SECRET, clock, moduleDependencies: { prices, plates: platesFor({ 'car-a': 'ABC123' }) } });
    const token = () => tokenFor('driver');
    let scanSerial = 1;
    const scans = new DriverScanClient({ api: new HttpTicketScanApi({ handle: app.handle, token }), createRequestId: () => `d4-scan-${String(scanSerial++).padStart(4, '0')}` });
    const payments = new HttpDriverPaymentApi({ handle: app.handle, token });
    const opened = await scans.scanEntry({ siteId: 'site-1', carRef: 'car-a', entryCode: 'entry-site-1' });
    const ticketId = opened.ok ? opened.value.ticketId : 'no ticket opened';
    clock.advanceByMilliseconds(45 * 60 * 1000);
    const closed = await scans.scanExit('exit-site-1');

    const receipt = await payments.receipt(ticketId, 'd4-receipt-0001');

    expect(closed.ok).toBe(true);
    expect(receipt).toEqual({ ticketId, siteId: 'site-1', openedAt: '2026-11-09T08:00:00.000Z', closedAt: '2026-11-09T08:45:00.000Z', hours: 1, fee: TEST_PRICE.firstHourFee, plate: 'ABC123' });
    const entries = await app.audit.readByScope({ personId: 'driver-1', role: 'driver' });
    expect(entries.map((entry) => [entry.operation, entry.requestId])).toEqual([
      ['ticketing.openTicket', 'd4-scan-0001'],
      ['ticketing.closeTicket', 'd4-scan-0002'],
      ['ticketing.receipt', 'd4-receipt-0001'],
    ]);
    expect(JSON.stringify(entries)).not.toContain('ABC123');
  });
});
