import type { PersonalData } from '../../identity-and-registry/accounts-and-access-control/index';
import { PLATE_UNAVAILABLE, type Ticket, type TicketStore } from '../../parking-and-prices/ticketing/index';
import type { Clock } from '../../../shared/clock';
import type { PersonId, SiteId } from '../../../shared/identifiers';
import { refuse, respond, type ReadOperation, type ReadOutcome, type WriteContext, type WriteOperation, type WriteOutcome } from '../../../shared/operation-contract';
import type { TableAccess } from '../../../shared/unit-of-work';
import { cairoDay, isShiftDay } from './cairo-day';
import type { CashTickRefusal, PaymentReads } from './index';
import type { LedgerFactory, SampleSeeder } from './payments-controller';
import { SAMPLE_TICKET } from './sample-rows';

export const TICK_CASH_OPERATION = 'payments.tickCash';
export const CASH_DUE_OPERATION = 'payments.cashDue';
export const CASH_LIST_OPERATION = 'payments.cashList';

/** How long after its ticket closed a car still waits on the attendant's cash list; the same window the server uses for "seen at the site". */
export const CASH_LIST_LOOKBACK_HOURS = 24;

const STATUS_BY_CASH_TICK_REFUSAL: Readonly<Record<CashTickRefusal, number>> = {
  'unknown ticket': 404,
  'attendant not clocked in at this site': 403,
  'ticket not closed': 409,
  'nothing to pay': 409,
  'payment pending, try again shortly': 409,
  'request id reused for another ticket or payer': 409,
};

/** What the reads need from the module: the reads over the tables the pipeline hands them. */
export interface ReadsFactory {
  readsOver(tables: TableAccess): PaymentReads;
}

/** A closed, unpaid ticket at the attendant's site with the plate from the logged join (Rule F), or "unavailable". */
export interface TicketAwaitingCash {
  readonly ticket: Ticket;
  readonly plate: string;
}

export interface CashList {
  readonly siteId: SiteId;
  /** The tickets still open at the site: cars parked now. */
  readonly openTickets: readonly Ticket[];
  /** The tickets closed within the look-back window and not yet paid: cars waiting to pay cash. */
  readonly awaitingCash: readonly TicketAwaitingCash[];
}

/**
 * POST /cash-ticks: the attendant ticks a closed ticket as paid in cash, in one tap (tasks C6 and D5). The attendant is
 * proven by the entry point: the token names them and `actor.boundSiteId` is the site their clock-in bound the session
 * to (P26 Q4); a ticket of another site is refused. The driver is the entry's subject, so they read it in their own log.
 */
export function tickCashOperation(payments: LedgerFactory, seedSampleTicket: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: TICK_CASH_OPERATION,
    method: 'POST',
    path: '/cash-ticks',
    allowedRoles: ['attendant'],
    bodySchema: { fields: { ticketId: 'string' } },
    examples: { valid: { ticketId: SAMPLE_TICKET }, invalid: {} },
    fixture: seedSampleTicket,
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const ledger = payments.ledgerBoundTo(transaction, events);
      const ticked = await ledger.tickCash(requestId, String(body['ticketId']), {
        attendantId: actor.personId,
        ...(actor.boundSiteId === undefined ? {} : { boundSiteId: actor.boundSiteId }),
      });
      if (!ticked.ok) {
        return { response: refuse(STATUS_BY_CASH_TICK_REFUSAL[ticked.error], ticked.error) };
      }
      return { response: respond(201, { payment: ticked.value }), audit: { subjectPersonIds: [ticked.value.driverRef] } };
    },
  };
}

/**
 * GET /cash-due: the cash the signed-in attendant owes for one shift at the site their session is bound to (task C8).
 * The shift is a Cairo calendar day; the default is today by the server clock. The figure is derived from the rows on
 * every read and never stored (Rule G).
 */
export function cashDueOperation(payments: ReadsFactory, clock: Clock): ReadOperation {
  return {
    kind: 'read',
    name: CASH_DUE_OPERATION,
    method: 'GET',
    path: '/cash-due',
    allowedRoles: ['attendant'],
    scope: 'own',
    async handle({ actor, query, database }): Promise<ReadOutcome> {
      if (actor.boundSiteId === undefined) {
        return { response: refuse(409, 'not clocked in') };
      }
      const shiftDay = query['shiftDay'] ?? cairoDay(clock.now());
      if (!isShiftDay(shiftDay)) {
        return { response: refuse(400, 'shiftDay must be a Cairo calendar day written as YYYY-MM-DD') };
      }
      const due = await payments.readsOver(database).cashDueForShift(actor.personId, actor.boundSiteId, shiftDay);
      return { response: respond(200, due) };
    },
  };
}

export interface CashListDependencies {
  readonly tickets: Pick<TicketStore, 'listOpenAt' | 'listClosedAt'>;
  readonly plates: Pick<PersonalData, 'readPlate'>;
  readonly clock: Clock;
}

/**
 * GET /sites/:siteId/cash-list: the attendant's working list (task D5): the cars parked now and the cars waiting to pay
 * cash, each of the latter with its plate. Showing a plate is a logged join (Rule F, task A4): the read declares itself
 * logged, the pipeline writes the one audit entry naming the attendant, the request id and the drivers listed, and
 * PersonalData decides whether this attendant may see each plate.
 */
export function cashListOperation(dependencies: CashListDependencies): ReadOperation {
  return {
    kind: 'read',
    name: CASH_LIST_OPERATION,
    method: 'GET',
    path: '/sites/:siteId/cash-list',
    allowedRoles: ['attendant'],
    scope: 'own',
    logged: true,
    audit: { touchesPersonalData: true },
    async handle({ actor, query, database }): Promise<ReadOutcome> {
      const siteId = query['siteId'] ?? '';
      if (actor.boundSiteId === undefined || actor.boundSiteId !== siteId) {
        return { response: refuse(403, 'attendant not clocked in at this site') };
      }
      const now = dependencies.clock.now();
      const since = new Date(now.getTime() - CASH_LIST_LOOKBACK_HOURS * 60 * 60 * 1000);
      const [openTickets, closedLately] = await Promise.all([
        dependencies.tickets.listOpenAt(database, siteId),
        dependencies.tickets.listClosedAt(database, siteId, since, new Date(now.getTime() + 1)),
      ]);
      const unpaid = closedLately.filter((ticket) => ticket.paymentStatus === 'unpaid');
      const awaitingCash = await Promise.all(unpaid.map((ticket) => withPlate(ticket, actor.personId, dependencies.plates)));
      const list: CashList = { siteId, openTickets, awaitingCash };
      return { response: respond(200, list), audit: { subjectPersonIds: driversOf([...openTickets, ...unpaid]) } };
    },
  };
}

async function withPlate(ticket: Ticket, reader: PersonId, plates: Pick<PersonalData, 'readPlate'>): Promise<TicketAwaitingCash> {
  const served = await plates.readPlate({ carRef: ticket.carRef, reader, purpose: 'cash list', siteId: ticket.siteId });
  return { ticket, plate: served.ok ? served.value.plate : PLATE_UNAVAILABLE };
}

function driversOf(tickets: readonly Ticket[]): readonly PersonId[] {
  return [...new Set(tickets.map((ticket) => ticket.driverRef))];
}
