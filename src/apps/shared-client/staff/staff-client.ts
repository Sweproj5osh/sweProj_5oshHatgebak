/**
 * The Staff App's data layer for attendant and inspector mode (tasks D5 and D7, the team work plan). The app holds no
 * business rule (Rule A): it sends what the person typed or scanned, shows the server's answer, and keeps one request id
 * per tap until the server answers, so a retry after a lost connection changes the server once (Rule H). Nothing is
 * saved locally (ADR-09). Every amount, time and site the screens show comes from the server (Rule I).
 */
import { RequestIdKeeper } from '../request-id';
import { asRecord, optionalNumber, optionalString, requiredList, requiredNumber, requiredRecord, requiredString, type ServerAnswer } from '../server-answer';
import { ServerCall, ServerRefusedError, ServerTransportError, type EntryPointHandle } from '../server-call';
import {
  STAFF_ASSISTED_CLOSURE_PATH,
  STAFF_ASSISTED_TICKETS_PATH,
  STAFF_CASH_DUE_PATH,
  STAFF_CASH_LIST_PATH,
  STAFF_CASH_TICK_PATH,
  STAFF_CLOCK_IN_PATH,
  STAFF_CLOCK_OUT_PATH,
  STAFF_COMPLAINTS_PATH,
  STAFF_DEPOSIT_CONFIRMATION_PATH,
  STAFF_DEPOSIT_REJECTION_PATH,
  STAFF_DEPOSITS_PATH,
  STAFF_INSPECTION_REPORTS_PATH,
  STAFF_MISMATCH_REPORTS_PATH,
  STAFF_OFF_SITE_FLAGS_PATH,
  STAFF_OWN_DEPOSITS_PATH,
  STAFF_ROAD_BLOCK_CLEARANCE_PATH,
  STAFF_ROAD_BLOCK_CONFIRMATION_PATH,
  STAFF_ROAD_BLOCK_REJECTION_PATH,
  STAFF_ROAD_BLOCK_REPORTS_PATH,
  STAFF_WALK_IN_CARS_PATH,
} from './staff-routes';

/** A road-block report as the staff screens list it; the decisions are the server's. */
export interface RoadBlockLine {
  readonly reportId: string;
  readonly siteId: string;
  readonly reporterRef: string;
  readonly text: string;
  readonly reportedAt: string;
  readonly state: string;
}

/** What an inspector saw: a car parked with no ticket (its plate), or an open ticket whose car is gone. */
export type MismatchSeen = { readonly kind: 'car without ticket'; readonly plate: string } | { readonly kind: 'ticket without car'; readonly ticketId: string };

export interface StaffTicket {
  readonly ticketId: string;
  readonly siteId: string;
  readonly driverRef: string;
  readonly carRef: string;
  readonly state: string;
  readonly paymentStatus: string;
  readonly openedAt: string;
  readonly closedAt?: string;
  readonly fee?: number;
}

export interface TicketAwaitingCash {
  readonly ticket: StaffTicket;
  /** From the server's logged plate join, or "unavailable". */
  readonly plate: string;
}

export interface CashList {
  readonly siteId: string;
  readonly openTickets: readonly StaffTicket[];
  readonly awaitingCash: readonly TicketAwaitingCash[];
}

export interface StaffPayment {
  readonly paymentId: string;
  readonly ticketId: string;
  readonly amount: number;
  readonly method: string;
  readonly state: string;
}

export interface CashDue {
  readonly siteId: string;
  readonly shiftDay: string;
  readonly total: number;
  readonly payments: readonly StaffPayment[];
}

export interface StaffDeposit {
  readonly depositId: string;
  readonly attendantId: string;
  readonly siteId: string;
  readonly shiftDay: string;
  readonly amount: number;
  readonly state: string;
  readonly receiptNumber: string;
  readonly receiptText: string;
  readonly recordedAt: string;
  readonly reason?: string;
}

export interface WalkInCar {
  readonly carRef: string;
  readonly driverRef: string;
}

export interface AssistedOpening {
  readonly siteId: string;
  readonly carRef: string;
  readonly driverRef: string;
  readonly entryCode: string;
  /** Empty text means no photo (the photo store may fail without stopping parking, ADR-03). */
  readonly photoId: string;
}

export interface AssistedClosing {
  readonly ticketId: string;
  readonly carRef: string;
  readonly exitCode: string;
  readonly photoId: string;
}

export function createStaffClient(handle: EntryPointHandle, token: string, createRequestId: () => string) {
  const server = new ServerCall({ handle, token: () => token });
  const requests = new Map<string, RequestIdKeeper>();

  /** One request id per operation and input until the server answers; a refusal settles it, a lost answer keeps it for the retry. */
  async function repeatable<Answer>(operation: string, input: readonly string[], send: (requestId: string) => Promise<Answer>): Promise<Answer> {
    const keeper = requests.get(operation) ?? new RequestIdKeeper(createRequestId);
    requests.set(operation, keeper);
    try {
      const answer = await send(keeper.idFor(JSON.stringify(input)));
      keeper.settle();
      return answer;
    } catch (error) {
      if (error instanceof ServerRefusedError && error.status < 500) {
        keeper.settle();
      }
      throw error;
    }
  }

  const write = (operation: string, path: string, body: Readonly<Record<string, unknown>>, method: 'POST' | 'PATCH' = 'POST') =>
    repeatable(operation, [path, JSON.stringify(body)], (requestId) => server.write(path, requestId, body, method));

  return {
    clockIn: async (siteCode: string) => ({ siteId: requiredString(await write('clock in', STAFF_CLOCK_IN_PATH, { siteCode }), 'siteId') }),
    clockOut: async (siteCode: string) => ({ siteId: requiredString(await write('clock out', STAFF_CLOCK_OUT_PATH, { siteCode }, 'PATCH'), 'siteId') }),
    /** A logged read (the list shows plates), so it carries a request id (P9). */
    cashList: (siteId: string) => repeatable('cash list', [siteId], (requestId) => server.loggedRead(STAFF_CASH_LIST_PATH, { siteId }, requestId)).then(readCashList),
    tickCash: async (ticketId: string) => readPayment(requiredRecord(await write('tick cash', STAFF_CASH_TICK_PATH, { ticketId }), 'payment')),
    cashDue: async (shiftDay?: string) => readCashDue(await server.read(STAFF_CASH_DUE_PATH, shiftDay === undefined ? {} : { shiftDay })),
    walkInCar: async (plate: string): Promise<WalkInCar> => {
      const answer = await write('walk-in car', STAFF_WALK_IN_CARS_PATH, { plate });
      return { carRef: requiredString(answer, 'carRef'), driverRef: requiredString(answer, 'driverRef') };
    },
    /** The ticket, and what the car owes on tickets unpaid past the block time (ADR-30), so the attendant collects it now. */
    openAssistedTicket: async (opening: AssistedOpening) => {
      const answer = await write('open assisted', STAFF_ASSISTED_TICKETS_PATH, { ...opening });
      return { ...readTicket(requiredRecord(answer, 'ticket')), owedByCar: optionalNumber(answer, 'owedByCar') ?? 0 };
    },
    closeAssistedTicket: async (closing: AssistedClosing) => readTicket(requiredRecord(await write('close assisted', STAFF_ASSISTED_CLOSURE_PATH, { ...closing }), 'ticket')),
    recordDeposit: async (amount: number) => readDeposit(requiredRecord(await write('record deposit', STAFF_DEPOSITS_PATH, { amount }), 'deposit')),
    ownDeposits: async () => requiredList(await server.read(STAFF_OWN_DEPOSITS_PATH, {}), 'deposits').map((value) => readDeposit(asRecord(value))),
    siteDeposits: async (siteId: string) => requiredList(await server.read(STAFF_DEPOSITS_PATH, { siteId }), 'deposits').map((value) => readDeposit(asRecord(value))),
    confirmDeposit: async (depositId: string) => readDeposit(requiredRecord(await write('confirm deposit', STAFF_DEPOSIT_CONFIRMATION_PATH, { depositId }), 'deposit')),
    rejectDeposit: async (depositId: string, reason: string) =>
      readDeposit(requiredRecord(await write('reject deposit', STAFF_DEPOSIT_REJECTION_PATH, { depositId, reason }), 'deposit')),
    offSiteFlags: async (zoneId: string) => requiredList(await server.read(STAFF_OFF_SITE_FLAGS_PATH, { zoneId }), 'flags').map(asRecord),
    fileComplaint: (aboutPersonId: string, text: string) => write('complaint', STAFF_COMPLAINTS_PATH, { aboutPersonId, text }),
    fileInspectionReport: (siteId: string, text: string) => write('inspection report', STAFF_INSPECTION_REPORTS_PATH, { siteId, text }),
    confirmRoadBlock: (reportId: string) => write('confirm road block', STAFF_ROAD_BLOCK_CONFIRMATION_PATH, { reportId }),
    rejectRoadBlock: (reportId: string, reason: string) => write('reject road block', STAFF_ROAD_BLOCK_REJECTION_PATH, { reportId, reason }),
    /** An attendant at their own site, or an inspector of the zone; the answer names the report the inspector decides on. */
    reportRoadBlock: async (siteId: string, text: string) => requiredString(await write('report road block', STAFF_ROAD_BLOCK_REPORTS_PATH, { siteId, text }), 'reportId'),
    /** Newest first; an attendant names their own site, an inspector a site or their zone. */
    roadBlockReports: async (place: { readonly siteId: string } | { readonly zoneId: string }) =>
      requiredList(await server.read(STAFF_ROAD_BLOCK_REPORTS_PATH, { ...place }), 'reports').map((value) => readRoadBlock(asRecord(value))),
    clearRoadBlock: async (reportId: string, reason: string) => readRoadBlock(requiredRecord(await write('clear road block', STAFF_ROAD_BLOCK_CLEARANCE_PATH, { reportId, reason }), 'report')),
    /** The server decides from its own tickets whether it is a mismatch; the plate becomes a car reference there. */
    reportMismatch: async (siteId: string, seen: MismatchSeen, text?: string) =>
      requiredString(await write('mismatch report', STAFF_MISMATCH_REPORTS_PATH, { siteId, ...seen, ...(text === undefined || text.trim() === '' ? {} : { text }) }), 'reportId'),
  };
}

export type StaffClient = ReturnType<typeof createStaffClient>;

/** The words a screen shows for a failure: the server's refusal as it is, or what happened to the connection. */
export function staffError(error: unknown): string {
  if (error instanceof ServerTransportError) return 'Connection lost. Nothing was saved on this phone; try again.';
  if (error instanceof ServerRefusedError && error.refusal.startsWith('no operation at')) return 'This action is unavailable on the server.';
  if (error instanceof ServerRefusedError) return error.refusal;
  return 'The request could not be completed.';
}

function readRoadBlock(report: ServerAnswer): RoadBlockLine {
  return {
    reportId: requiredString(report, 'reportId'),
    siteId: requiredString(report, 'siteId'),
    reporterRef: requiredString(report, 'reporterRef'),
    text: requiredString(report, 'text'),
    reportedAt: requiredString(report, 'reportedAt'),
    state: requiredString(report, 'state'),
  };
}

function readTicket(ticket: ServerAnswer): StaffTicket {
  const closedAt = optionalString(ticket, 'closedAt');
  const fee = optionalNumber(ticket, 'fee');
  return {
    ticketId: requiredString(ticket, 'ticketId'),
    siteId: requiredString(ticket, 'siteId'),
    driverRef: requiredString(ticket, 'driverRef'),
    carRef: requiredString(ticket, 'carRef'),
    state: requiredString(ticket, 'state'),
    paymentStatus: requiredString(ticket, 'paymentStatus'),
    openedAt: requiredString(ticket, 'openedAt'),
    ...(closedAt === undefined ? {} : { closedAt }),
    ...(fee === undefined ? {} : { fee }),
  };
}

function readCashList(answer: ServerAnswer): CashList {
  return {
    siteId: requiredString(answer, 'siteId'),
    openTickets: requiredList(answer, 'openTickets').map((value) => readTicket(asRecord(value))),
    awaitingCash: requiredList(answer, 'awaitingCash').map((value) => {
      const entry = asRecord(value);
      return { ticket: readTicket(requiredRecord(entry, 'ticket')), plate: requiredString(entry, 'plate') };
    }),
  };
}

function readPayment(payment: ServerAnswer): StaffPayment {
  return {
    paymentId: requiredString(payment, 'paymentId'),
    ticketId: requiredString(payment, 'ticketId'),
    amount: requiredNumber(payment, 'amount'),
    method: requiredString(payment, 'method'),
    state: requiredString(payment, 'state'),
  };
}

function readCashDue(answer: ServerAnswer): CashDue {
  return {
    siteId: requiredString(answer, 'siteId'),
    shiftDay: requiredString(answer, 'shiftDay'),
    total: requiredNumber(answer, 'total'),
    payments: requiredList(answer, 'payments').map((value) => readPayment(asRecord(value))),
  };
}

function readDeposit(deposit: ServerAnswer): StaffDeposit {
  const receipt = requiredRecord(deposit, 'receipt');
  const reason = optionalString(deposit, 'reason');
  return {
    depositId: requiredString(deposit, 'depositId'),
    attendantId: requiredString(deposit, 'attendantId'),
    siteId: requiredString(deposit, 'siteId'),
    shiftDay: requiredString(deposit, 'shiftDay'),
    amount: requiredNumber(deposit, 'amount'),
    state: requiredString(deposit, 'state'),
    receiptNumber: requiredString(receipt, 'receiptNumber'),
    receiptText: requiredString(receipt, 'text'),
    recordedAt: requiredString(deposit, 'recordedAt'),
    ...(reason === undefined ? {} : { reason }),
  };
}
