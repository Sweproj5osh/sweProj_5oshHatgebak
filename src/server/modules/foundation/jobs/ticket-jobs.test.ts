import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../../shared/clock';
import { testApplication, tokenFor, readRequest, writeRequest } from '../../../test-support/test-helpers';
import type { ComposedApplication } from '../../../test-support/compose-test-application';
import { RETIRED_DRIVER_REF, TICKET_CLOSED_TOPIC, type Ticket } from '../../parking-and-prices/ticketing/index';
import { CLOSE_STALE_TICKETS_OPERATION, MAXIMUM_STAY_HOURS } from './stale-ticket-job';
import { CUT_TICKET_LINKS_OPERATION, monthsBefore, TICKET_LINK_RETENTION_MONTHS } from './retention-job';

const START = new Date('2026-11-30T08:00:00Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SYSTEM_READER = { personId: 'system', role: 'chair' } as const;

async function applicationWithAPrice() {
  const clock = new FixedClock(START);
  const application = testApplication({ clock });
  const applied = await application.moduleDependencies.prices.applyApprovedVersion(
    { versionId: 'price-1', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
    'approval-1',
  );
  if (!applied.applied) throw new Error(applied.reason);
  // The first tick after start-up (main.ts ticks every minute) is where each job's calendar begins (ADR-28).
  await application.runDueJobs();
  return { clock, application };
}

async function openTicket(application: ComposedApplication, carRef: string, requestId = `open-${carRef}`): Promise<Ticket> {
  const response = await application.handle(writeRequest('/tickets', 'driver', requestId, { siteId: 'site-1', carRef, entryCode: 'entry-site-1' }));
  if (response.status !== 201) throw new Error(`open failed: ${JSON.stringify(response.body)}`);
  return (response.body as { ticket: Ticket }).ticket;
}

async function closeTicket(application: ComposedApplication, ticket: Ticket): Promise<void> {
  const response = await application.handle(writeRequest('POST /tickets/:ticketId/closure', 'driver', `close-${ticket.ticketId}`, { ticketId: ticket.ticketId, exitCode: 'exit-site-1' }));
  if (response.status !== 200) throw new Error(`close failed: ${JSON.stringify(response.body)}`);
}

async function ticketAsTheDriverSeesIt(application: ComposedApplication, ticketId: string): Promise<Ticket> {
  const response = await application.handle(readRequest('GET /tickets/:ticketId', tokenFor('driver'), { ticketId }));
  return (response.body as { ticket: Ticket }).ticket;
}

async function systemEntriesFor(application: ComposedApplication, operation: string) {
  return (await application.audit.readByScope(SYSTEM_READER)).filter((entry) => entry.operation === operation);
}

describe('the stale-ticket job (task Z12)', () => {
  it('closes a ticket open longer than the maximum stay as the system, with one audit entry and a "ticket closed" event, and leaves a younger one open', async () => {
    const { clock, application } = await applicationWithAPrice();
    const old = await openTicket(application, 'car-old');
    clock.advanceByMilliseconds(6 * HOUR);
    const young = await openTicket(application, 'car-young');
    clock.advanceByMilliseconds((MAXIMUM_STAY_HOURS - 4) * HOUR);

    const report = await application.runDueJobs();

    expect(report.failed).toBe(0);
    expect(await ticketAsTheDriverSeesIt(application, old.ticketId)).toMatchObject({ state: 'closed', fee: 50, closedAt: clock.now().toISOString() });
    expect((await ticketAsTheDriverSeesIt(application, young.ticketId)).state).toBe('open');
    const entries = await systemEntriesFor(application, CLOSE_STALE_TICKETS_OPERATION);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorKind: 'system', input: { maximumStayHours: MAXIMUM_STAY_HOURS, sites: ['site-1'] } });
    const closedEvents = (await application.outbox.allEvents()).filter((event) => event.topic === TICKET_CLOSED_TOPIC);
    expect(closedEvents.map((event) => (event.payload as { ticketId: string }).ticketId)).toEqual([old.ticketId]);
    console.log(`Z12 report: tickets closed per run ${entries.length === 1 ? 1 : 0}`);
  });

  it('leaves no audit entry when nothing is stale, and never closes the same ticket twice', async () => {
    const { clock, application } = await applicationWithAPrice();
    await openTicket(application, 'car-fresh');
    clock.advanceByMilliseconds(2 * HOUR);
    await application.runDueJobs();
    expect(await systemEntriesFor(application, CLOSE_STALE_TICKETS_OPERATION)).toHaveLength(0);

    clock.advanceByMilliseconds(MAXIMUM_STAY_HOURS * HOUR);
    await application.runDueJobs();
    clock.advanceByMilliseconds(HOUR);
    await application.runDueJobs();
    expect(await systemEntriesFor(application, CLOSE_STALE_TICKETS_OPERATION)).toHaveLength(1);
  });
});

describe('the retention job (task Z13)', () => {
  it('cuts the ticket-to-person link twelve months after the close and keeps a younger ticket linked', async () => {
    const { clock, application } = await applicationWithAPrice();
    const thirteenMonthsOld = await openTicket(application, 'car-13');
    clock.advanceByMilliseconds(HOUR);
    await closeTicket(application, thirteenMonthsOld);
    // Paid, so driver-1 may park again two months later (the unpaid-ticket block, ADR-30); retention ignores payment.
    const paid = await application.moduleDependencies.tickets.changePaymentStatus(application.database, { requestKey: 'retention-test-paid', ticketId: thirteenMonthsOld.ticketId, to: 'paid' });
    if (!paid.ok) throw new Error(`could not mark the first ticket paid: ${paid.error}`);
    clock.advanceByMilliseconds(2 * 30 * DAY);
    const elevenMonthsOld = await openTicket(application, 'car-11');
    clock.advanceByMilliseconds(HOUR);
    await closeTicket(application, elevenMonthsOld);
    clock.advanceByMilliseconds(11 * 30 * DAY + 10 * DAY);

    const report = await application.runDueJobs();

    expect(report.failed).toBe(0);
    const store = application.moduleDependencies.tickets;
    const cut = await store.findById(application.database, thirteenMonthsOld.ticketId);
    expect(cut).toMatchObject({ state: 'closed', driverRef: RETIRED_DRIVER_REF, fee: 10, closedAt: thirteenMonthsOld.openedAt.replace('08:00:00', '09:00:00') });
    expect((await store.findById(application.database, elevenMonthsOld.ticketId))?.driverRef).toBe('driver-1');
    const entries = await systemEntriesFor(application, CUT_TICKET_LINKS_OPERATION);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ actorKind: 'system', input: { retentionMonths: TICKET_LINK_RETENTION_MONTHS } });
    console.log(`Z13 report: links cut per run ${entries.length}; assistant history rows deleted: not this system (task D19)`);
  });

  it('counts months on the calendar and clamps to the last day of a shorter month', () => {
    expect(monthsBefore(new Date('2026-11-30T08:00:00Z'), 12)).toEqual(new Date('2025-11-30T08:00:00Z'));
    expect(monthsBefore(new Date('2026-03-31T08:00:00Z'), 1)).toEqual(new Date('2026-02-28T08:00:00Z'));
    expect(monthsBefore(new Date('2026-01-15T08:00:00Z'), 12)).toEqual(new Date('2025-01-15T08:00:00Z'));
  });
});
