import { describe, expect, it } from 'vitest';
import type { EventSubscriber } from '../shared/events/event';
import { TICKET_CLOSED_TOPIC, type Ticket } from '../modules/parking-and-prices/ticketing/index';
import { testApplication, writeRequest } from '../test-support/test-helpers';

/** A notifications reactor that is down: every event it receives makes it throw. */
const brokenNotifications: EventSubscriber = {
  name: 'notifications',
  async handle(event) {
    await Promise.resolve();
    throw new Error(`notifications are down, could not react to ${event.topic}`);
  },
};

/**
 * Task Z14, the behavioural half of fitness function F8: a failing reactor in the may-fail set never fails the
 * action it reacts to (Rule D). The action commits with its audit entry and its event; the reactor fails later, on
 * its own, inside the delivery job, and the event waits for the next delivery.
 */
describe('fault containment (task Z14, F8-behavioural)', () => {
  it('closes the ticket although notifications throw on every event, and the event waits for a later delivery', async () => {
    const application = testApplication({ subscribers: [brokenNotifications] });
    await application.moduleDependencies.prices.applyApprovedVersion(
      { versionId: 'price-1', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50, validFrom: '2026-11-01T00:00:00.000Z' },
      'approval-1',
    );
    const opened = await application.handle(writeRequest('/tickets', 'driver', 'open-request-1', { siteId: 'site-1', carRef: 'car-1', entryCode: 'entry-site-1' }));
    if (opened.status !== 201) throw new Error(`open failed: ${JSON.stringify(opened.body)}`);
    const ticket = (opened.body as { ticket: Ticket }).ticket;

    const closed = await application.handle(
      writeRequest('POST /tickets/:ticketId/closure', 'driver', 'close-request-1', { ticketId: ticket.ticketId, exitCode: 'exit-site-1' }),
    );
    const delivery = await application.outboxDelivery.run();

    expect(closed.status).toBe(200);
    expect((closed.body as { ticket: Ticket }).ticket.state).toBe('closed');
    expect(delivery).toEqual({ delivered: 0, failed: 1 });
    const undelivered = await application.outbox.undelivered();
    expect(undelivered.map((event) => event.topic)).toContain(TICKET_CLOSED_TOPIC);
    console.log(`Z14 report: actions failed because of notifications 0; events waiting for redelivery ${undelivered.length}`);
  });
});
