import { HttpDriverMapApi } from '../map/http-driver-map-api';
import { HttpDriverPaymentApi } from '../payments/http-driver-payment-api';
import { HttpTicketScanApi } from '../scanning/http-ticket-scan-api';
import { RequestIdKeeper } from '../request-id';
import { asRecord, optionalNumber, requiredList, requiredString, requiredWord } from '../server-answer';
import { ServerCall, ServerRefusedError, ServerTransportError, type EntryPointHandle } from '../server-call';
import { DriverPaymentRefusedError } from '../payments/driver-payment-api';
import { PAYMENT_STATUSES, TICKET_STATES, TicketScanRefusedError } from '../scanning/ticket-scan-api';

export function createDriverClient(handle: EntryPointHandle, token: string, createRequestId: () => string) {
  const options = { handle, token: () => token };
  const server = new ServerCall(options);
  const map = new HttpDriverMapApi(options);
  const scan = new HttpTicketScanApi(options);
  const payment = new HttpDriverPaymentApi(options);
  const requests = new Map<string, RequestIdKeeper>();

  async function repeatable<Answer>(operation: string, input: readonly string[], send: (id: string) => Promise<Answer>) {
    const keeper = requests.get(operation) ?? new RequestIdKeeper(createRequestId);
    requests.set(operation, keeper);
    try {
      const answer = await send(keeper.idFor(JSON.stringify(input)));
      keeper.settle();
      return answer;
    } catch (error) {
      if (error instanceof TicketScanRefusedError || error instanceof DriverPaymentRefusedError
        || (error instanceof ServerRefusedError && error.status < 500)) keeper.settle();
      throw error;
    }
  }

  return {
    nearby: (latitude: number, longitude: number) => map.nearbySites({ latitude, longitude }, 2000),
    async cars() {
      return requiredList(await server.read('/cars', {}), 'cars').map(value => {
        const car = asRecord(value);
        return { carRef: requiredString(car, 'carRef'), plate: requiredString(car, 'plate') };
      });
    },
    saveCar: (plate: string) => repeatable('save car', [plate], id => server.write('/cars', id, { plate })),
    async tickets() {
      return requiredList(await server.read('/tickets', {}), 'tickets').map(value => {
        const ticket = asRecord(value);
        return {
          ticketId: requiredString(ticket, 'ticketId'),
          siteId: requiredString(ticket, 'siteId'),
          openedAt: requiredString(ticket, 'openedAt'),
          state: requiredWord(ticket, 'state', TICKET_STATES),
          paymentStatus: requiredWord(ticket, 'paymentStatus', PAYMENT_STATUSES),
          fee: optionalNumber(ticket, 'fee'),
        };
      });
    },
    open: (siteId: string, carRef: string, entryCode: string) =>
      repeatable('open', [siteId, carRef, entryCode], requestId => scan.openTicket({ siteId, carRef, entryCode, requestId })),
    close: (ticketId: string, exitCode: string) =>
      repeatable('close', [ticketId, exitCode], requestId => scan.closeTicket({ ticketId, exitCode, requestId })),
    pay: (ticketId: string) => repeatable('pay', [ticketId], id => payment.pay(ticketId, id)),
    receipt: (ticketId: string) => repeatable('receipt', [ticketId], id => payment.receipt(ticketId, id)),
    erase: (personId: string) => repeatable('erase', [personId], id => server.write('/erasures', id, { personId })),
  };
}

export function driverError(error: unknown): string {
  if (error instanceof ServerTransportError) return 'Connection lost. Try again.';
  if (error instanceof ServerRefusedError && error.status === 404) return 'This action is unavailable on the server.';
  if (error instanceof ServerRefusedError) return error.refusal;
  if (error instanceof TicketScanRefusedError || error instanceof DriverPaymentRefusedError) return error.refusal;
  return 'The request could not be completed.';
}

export function siteFromCode(code: string): string {
  const encoded = code.split('.')[2];
  if (!encoded || encoded.length % 4 === 1) return '';
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let pending = 0;
  let bits = 0;
  let escaped = '';
  for (const character of encoded) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) return '';
    pending = (pending << 6) | digit;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      escaped += '%' + ((pending >> bits) & 255).toString(16).padStart(2, '0');
    }
  }
  try {
    return decodeURIComponent(escaped);
  } catch {
    return '';
  }
}
