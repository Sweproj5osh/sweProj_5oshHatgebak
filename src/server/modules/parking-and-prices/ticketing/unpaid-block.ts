import type { Clock } from '../../../shared/clock';
import type { PersonId, TicketId } from '../../../shared/identifiers';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { Ticket } from './index';
import type { TicketStore } from './ticket-store';

/** The base case of ADR-30: a ticket still unpaid this many hours after it closed blocks the driver and the car. */
export const DEFAULT_UNPAID_BLOCK_HOURS = 48;

/** Ticketing's own settings; the block hours are written only by an approved request (ADR-30). */
export const TICKETING_SETTINGS_TABLE = 'ticketing_settings';
const BLOCK_HOURS_KEY = 'unpaid-block-hours';

interface BlockHoursRow {
  readonly hours: number;
  readonly approvalRequestId: string;
  readonly setAt: string;
}

/** What a driver or a car owes on tickets unpaid past the block time: the sum of their fees, and which tickets. */
export interface UnpaidDebt {
  readonly owed: number;
  readonly ticketIds: readonly TicketId[];
}

export interface UnpaidBlock {
  /** The hours in force: the Chair's approved number, or the base case. */
  hours(tables: TableAccess): Promise<number>;
  /** Called by Approvals inside the approving unit of work, and by nothing else. */
  setHours(tables: TableAccess, hours: number, approvalRequestId: string, setAt: string): Promise<void>;
  /**
   * The closed tickets of this driver or of this car (by its plate's reference) still unpaid past the block time.
   * Derived from the tickets every time (Rule G), so paying or waiving lifts the block at once. A ticket with no fee
   * (a resident's) is never owed, and a disputed ticket is not unpaid, so neither counts. The time counts from the
   * close, or from the decision that upheld a dispute.
   */
  debtOf(tables: TableAccess, who: { readonly driverRef?: PersonId; readonly carRef?: string }): Promise<UnpaidDebt>;
}

export function createUnpaidBlock(dependencies: { readonly store: TicketStore; readonly clock: Clock }): UnpaidBlock {
  const { store, clock } = dependencies;

  async function hours(tables: TableAccess): Promise<number> {
    return (await tables.read<BlockHoursRow>(TICKETING_SETTINGS_TABLE, BLOCK_HOURS_KEY))?.hours ?? DEFAULT_UNPAID_BLOCK_HOURS;
  }

  return {
    hours,
    async setHours(tables, newHours, approvalRequestId, setAt) {
      const row: BlockHoursRow = { hours: newHours, approvalRequestId, setAt };
      if ((await tables.read(TICKETING_SETTINGS_TABLE, BLOCK_HOURS_KEY)) === undefined) {
        await tables.insert(TICKETING_SETTINGS_TABLE, BLOCK_HOURS_KEY, row);
      } else {
        await tables.replace(TICKETING_SETTINGS_TABLE, BLOCK_HOURS_KEY, row);
      }
    },
    async debtOf(tables, who) {
      const deadline = clock.now().getTime() - (await hours(tables)) * 60 * 60 * 1000;
      const overdue = (await store.listClosedUnpaid(tables)).filter(
        (ticket) => isOwed(ticket) && (ticket.driverRef === who.driverRef || ticket.carRef === who.carRef) && unpaidFrom(ticket) <= deadline,
      );
      return { owed: overdue.reduce((sum, ticket) => sum + (ticket.fee ?? 0), 0), ticketIds: overdue.map((ticket) => ticket.ticketId) };
    },
  };
}

function isOwed(ticket: Ticket): boolean {
  return (ticket.fee ?? 0) > 0;
}

function unpaidFrom(ticket: Ticket): number {
  return Date.parse(ticket.unpaidSince ?? ticket.closedAt ?? ticket.openedAt);
}
