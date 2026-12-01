import { randomUUID } from 'node:crypto';
import { fail, succeed, type Result } from '../../../shared/result';
import type { Transaction } from '../../../shared/unit-of-work';
import { FAR_AWAY_SCAN_METERS, type ClockedInAttendant, type OpenRefusal, type OpenTicketCommand, type Ticket, type TicketOpening, type TicketOpeningDependencies } from './index';

/**
 * The checks run in a fixed order, so a driver who fails several always sees the same reason first: the car is
 * registered to the driver, no unpaid parking past the block time (ADR-30), code, site open, car already parked, site full. The last two are decided together with the
 * insert (the store). An assisted ticket (task B10) is opened by an attendant whose session is clocked in at the site
 * for a driver without a phone; the identity area binds the walk-in driver to the car it registers at the kerb
 * (P15, P28 #32), so no ownership question is asked there.
 */
export function createTicketOpeningService(dependencies: TicketOpeningDependencies): TicketOpening {
  const { sites, store, clock, carOwnership, farAwayScans, unpaidBlock } = dependencies;
  const newTicketId = dependencies.newTicketId ?? randomUUID;

  async function open(
    unitOfWork: Transaction,
    command: OpenTicketCommand,
    requestKey: string,
    attendant?: ClockedInAttendant,
  ): Promise<Result<Ticket, OpenRefusal>> {
    const earlier = await store.findByRequestKey(unitOfWork, requestKey);
    if (earlier !== undefined) {
      return succeed(earlier);
    }
    if (attendant !== undefined && attendant.boundSiteId !== command.siteId) {
      return fail('attendant not clocked in at this site');
    }
    if (attendant === undefined && !(await carOwnership.carBelongsTo(command.carRef, command.driverRef))) {
      return fail('car not registered to this driver');
    }
    // ADR-30: a driver, or a car, with a ticket unpaid past the block time opens no new ticket from the app. The
    // attendant's assisted ticket still opens (the car is already at the kerb); its answer says what the car owes.
    if (attendant === undefined && unpaidBlock !== undefined) {
      const debt = await unpaidBlock.debtOf(unitOfWork, { driverRef: command.driverRef, carRef: command.carRef });
      if (debt.ticketIds.length > 0) {
        return fail('unpaid parking to pay first');
      }
    }
    const code = await sites.verifyEntryCode(command.entryCode, command.siteId);
    if (!code.ok) {
      return fail(code.error === 'wrong site' ? 'wrong site' : 'forged code');
    }
    const now = clock.now();
    if (!(await sites.isOpenAt(command.siteId, now))) {
      return fail('site closed');
    }
    const capacity = (await sites.capacityOf(command.siteId)) ?? 0;
    const ticket: Ticket = {
      ticketId: newTicketId(),
      siteId: command.siteId,
      driverRef: command.driverRef,
      carRef: command.carRef,
      state: 'open',
      paymentStatus: 'unpaid',
      openedAt: now.toISOString(),
      assisted: attendant !== undefined,
    };
    const opened = await store.openIfPossible(unitOfWork, { requestKey, ticket, capacity });
    if (opened.ok && opened.value.ticketId === ticket.ticketId) {
      await flagIfFarAway(unitOfWork, opened.value, command, now);
    }
    return opened;
  }

  /** A scan accepted far from the site is flagged in the same unit of work, never refused (task B15); a repeat of the open flags nothing twice. */
  async function flagIfFarAway(unitOfWork: Transaction, ticket: Ticket, command: OpenTicketCommand, now: Date): Promise<void> {
    if (farAwayScans === undefined || command.scanLocation === undefined) {
      return;
    }
    const distanceMeters = await sites.distanceFromSite(command.siteId, command.scanLocation);
    if (distanceMeters === undefined || distanceMeters < FAR_AWAY_SCAN_METERS) {
      return;
    }
    await farAwayScans.raise(unitOfWork, { ticketId: ticket.ticketId, siteId: ticket.siteId, distanceMeters: Math.round(distanceMeters), raisedAt: now.toISOString() });
  }

  return {
    openTicket: (unitOfWork, command) => open(unitOfWork, command, `${command.driverRef}:${command.requestId}`),
    openAssistedTicket: (unitOfWork, command, attendant) => open(unitOfWork, command, `assisted:${attendant.attendantId}:${command.requestId}`, attendant),
  };
}
