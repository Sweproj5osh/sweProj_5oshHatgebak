import { HttpDriverMapApi } from '../map/http-driver-map-api';
import { HttpDriverPaymentApi } from '../payments/http-driver-payment-api';
import { HttpTicketScanApi } from '../scanning/http-ticket-scan-api';
import { RequestIdKeeper } from '../request-id';
import { asRecord, nullableString, optionalNumber, requiredList, requiredNumber, requiredString, requiredWord } from '../server-answer';
import { ServerCall, ServerRefusedError, ServerTransportError, type EntryPointHandle } from '../server-call';
import { DriverPaymentRefusedError } from '../payments/driver-payment-api';
import { PAYMENT_STATUSES, TICKET_STATES, TicketScanRefusedError } from '../scanning/ticket-scan-api';
import {
  DRIVER_BADGE_PATH,
  DRIVER_CARS_PATH,
  DRIVER_ERASURE_PATH,
  DRIVER_MISCONDUCT_REPORTS_PATH,
  DRIVER_NOTIFICATIONS_PATH,
  DRIVER_PHOTOS_PATH,
  DRIVER_RATING_PATH,
  DRIVER_TICKETS_PATH,
} from './driver-routes';

/** What a scanned badge says (FR2.7): the licence state, the place and the name, each null when the server has none. */
export interface AttendantBadge {
  readonly attendantId: string;
  readonly licenceState: 'valid' | 'suspended' | 'revoked' | null;
  readonly displayName: string | null;
  readonly siteId: string | null;
  readonly zoneId: string | null;
  readonly districtId: string | null;
}

export interface DriverNotification {
  readonly messageId: string;
  readonly text: string;
  readonly createdAt: string;
}

/** A picture as the app hands it over: the base64 text and its type. */
export interface PhotoToAttach {
  readonly content: string;
  readonly contentType: 'image/jpeg' | 'image/png';
}

const LICENCE_STATES = ['valid', 'suspended', 'revoked'] as const;
/** The one sentence for a lost connection (task D6): nothing was sent, nothing is kept on the phone (ADR-09). */
export const OFFLINE_MESSAGE = 'No connection. Nothing was sent; check the signal and try again.';

export type DriverClient = ReturnType<typeof createDriverClient>;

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
      return requiredList(await server.read(DRIVER_CARS_PATH, {}), 'cars').map(value => {
        const car = asRecord(value);
        return { carRef: requiredString(car, 'carRef'), plate: requiredString(car, 'plate') };
      });
    },
    saveCar: (plate: string) => repeatable('save car', [plate], id => server.write(DRIVER_CARS_PATH, id, { plate })),
    async tickets() {
      return requiredList(await server.read(DRIVER_TICKETS_PATH, {}), 'tickets').map(value => {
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
    erase: (personId: string) => repeatable('erase', [personId], id => server.write(DRIVER_ERASURE_PATH, id, { personId })),
    async badge(code: string): Promise<AttendantBadge> {
      const badge = await server.read(DRIVER_BADGE_PATH, { code });
      const licenceState = nullableString(badge, 'licenceState');
      return {
        attendantId: requiredString(badge, 'attendantId'),
        licenceState: licenceState === null ? null : requiredWord(badge, 'licenceState', LICENCE_STATES),
        displayName: nullableString(badge, 'displayName'),
        siteId: nullableString(badge, 'siteId'),
        zoneId: nullableString(badge, 'zoneId'),
        districtId: nullableString(badge, 'districtId'),
      };
    },
    attachPhoto: (photo: PhotoToAttach) =>
      repeatable('attach photo', [photo.contentType, photo.content], async id => requiredString(await server.write(DRIVER_PHOTOS_PATH, id, { ...photo }), 'photoId')),
    reportMisconduct: (ticketId: string, text: string, photoId?: string) =>
      repeatable('report', [ticketId, text, photoId ?? ''], async id =>
        requiredString(await server.write(DRIVER_MISCONDUCT_REPORTS_PATH, id, { ticketId, text, ...(photoId === undefined ? {} : { photoId }) }), 'reportId')),
    rate: (ticketId: string, stars: number) =>
      repeatable('rate', [ticketId, String(stars)], async id => requiredNumber(await server.write(DRIVER_RATING_PATH, id, { ticketId, stars }, 'PUT'), 'stars')),
    async notifications(): Promise<readonly DriverNotification[]> {
      return requiredList(await server.read(DRIVER_NOTIFICATIONS_PATH, {}), 'messages').map(value => {
        const message = asRecord(value);
        return { messageId: requiredString(message, 'messageId'), text: requiredString(message, 'text'), createdAt: requiredString(message, 'createdAt') };
      });
    },
  };
}

export function driverError(error: unknown): string {
  if (error instanceof ServerTransportError) return OFFLINE_MESSAGE;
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
