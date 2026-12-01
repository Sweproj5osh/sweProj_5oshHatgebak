import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared/clock';
import type { StoredEvent } from '../../shared/events/event';
import type { Ticket } from '../parking-and-prices/ticketing/index';
import { MisconductReportDesk } from './misconduct-reports';
import { createNotifier, RecordingMessageDelivery } from './notifier';
import { RatingDesk } from './ratings';
import { MESSAGES_TABLE } from './tables';
import { MemoryTables } from './testing/memory-tables';

const NOW = new Date('2026-12-01T09:00:00Z');

const TICKETS: Readonly<Record<string, Ticket>> = {
  'ticket-paid': { ticketId: 'ticket-paid', siteId: 'site-1', driverRef: 'driver-1', carRef: 'car-1', state: 'closed', paymentStatus: 'paid', openedAt: '2026-12-01T07:00:00Z', closedAt: '2026-12-01T08:00:00Z', fee: 10, assisted: false },
  'ticket-open': { ticketId: 'ticket-open', siteId: 'site-1', driverRef: 'driver-1', carRef: 'car-1', state: 'open', paymentStatus: 'unpaid', openedAt: '2026-12-01T08:30:00Z', assisted: false },
};
const tickets = { findById: async (_tables: unknown, ticketId: string) => TICKETS[ticketId] };

describe('RatingDesk without a database', () => {
  const desk = new RatingDesk({ tickets, clock: new FixedClock(NOW) });

  it('rates a paid ticket once and averages a site', async () => {
    const tables = new MemoryTables();
    expect(await desk.rate(tables, { driverRef: 'driver-1', ticketId: 'ticket-paid', stars: 3 })).toEqual({ ok: true, value: { ticketId: 'ticket-paid', siteId: 'site-1', stars: 3, ratedAt: NOW.toISOString() } });
    expect(await desk.rate(tables, { driverRef: 'driver-1', ticketId: 'ticket-paid', stars: 5 })).toEqual({ ok: false, error: 'already rated' });
    expect(await desk.averageOfSite(tables, 'site-1')).toBe(3);
  });

  it('refuses the wrong driver, an unpaid ticket and stars that are not a whole number from 1 to 5', async () => {
    const tables = new MemoryTables();
    expect(await desk.rate(tables, { driverRef: 'driver-9', ticketId: 'ticket-paid', stars: 3 })).toEqual({ ok: false, error: 'unknown ticket' });
    expect(await desk.rate(tables, { driverRef: 'driver-1', ticketId: 'ticket-open', stars: 3 })).toEqual({ ok: false, error: 'ticket not paid' });
    for (const stars of [0, 6, 2.5, Number.NaN]) {
      expect(await desk.rate(tables, { driverRef: 'driver-1', ticketId: 'ticket-paid', stars })).toEqual({ ok: false, error: 'stars out of range' });
    }
  });
});

describe('MisconductReportDesk without a database', () => {
  const desk = new MisconductReportDesk({
    tickets,
    photos: { exists: async (_tables, photoId) => photoId === 'photo-1' },
    districtOfSite: async (siteId) => (siteId === 'site-1' ? 'district-1' : undefined),
    clock: new FixedClock(NOW),
  });

  it('files a report against the ticket\'s site and district, with or without a photo, and lists it for the district', async () => {
    const tables = new MemoryTables();
    const filed = await desk.file(tables, { driverRef: 'driver-1', ticketId: 'ticket-open', text: '  Overcharged  ', photoId: 'photo-1' });
    expect(filed).toMatchObject({ ok: true, value: { ticketId: 'ticket-open', siteId: 'site-1', districtId: 'district-1', filerRef: 'driver-1', text: 'Overcharged', photoId: 'photo-1', state: 'filed' } });
    const withoutPhoto = await desk.file(tables, { driverRef: 'driver-1', ticketId: 'ticket-paid', text: 'No badge' });
    expect(withoutPhoto.ok && !('photoId' in withoutPhoto.value)).toBe(true);
    expect((await desk.reportsOfDistrict(tables, 'district-1')).map((report) => report.text)).toEqual(['Overcharged', 'No badge']);
    expect(await desk.reportsOfDistrict(tables, 'district-2')).toEqual([]);
  });

  it('refuses another driver\'s ticket, an empty or too long text, and an unknown photo', async () => {
    const tables = new MemoryTables();
    expect(await desk.file(tables, { driverRef: 'driver-9', ticketId: 'ticket-open', text: 'x' })).toEqual({ ok: false, error: 'unknown ticket' });
    expect(await desk.file(tables, { driverRef: 'driver-1', ticketId: 'ticket-open', text: ' ' })).toEqual({ ok: false, error: 'text required' });
    expect(await desk.file(tables, { driverRef: 'driver-1', ticketId: 'ticket-open', text: 'x'.repeat(2_001) })).toEqual({ ok: false, error: 'text required' });
    expect(await desk.file(tables, { driverRef: 'driver-1', ticketId: 'ticket-open', text: 'x', photoId: 'photo-9' })).toEqual({ ok: false, error: 'unknown photo' });
  });
});

describe('the notifier without a database', () => {
  const closedEvent: StoredEvent = { id: 'event-1', topic: 'ticket.closed', payload: { ticketId: 'ticket-paid', siteId: 'site-1', driverRef: 'driver-1', closedAt: '2026-12-01T08:00:00Z', fee: 10 }, publishedAt: NOW.toISOString(), deliveredAt: null, deliveryAttempts: 0 };
  const paidEvent: StoredEvent = { id: 'event-2', topic: 'TicketPaid', payload: { ticketId: 'ticket-paid', paymentId: 'payment-1', amount: 10, method: 'app' }, publishedAt: NOW.toISOString(), deliveredAt: null, deliveryAttempts: 0 };

  it('sends one message per event, ignores a repeat of a sent event and an event it does not know', async () => {
    const database = new MemoryTables();
    const delivery = new RecordingMessageDelivery();
    const notifier = createNotifier({ database, tickets, delivery, chairs: async () => [], clock: new FixedClock(NOW) });
    await notifier.handle(closedEvent);
    await notifier.handle(closedEvent);
    await notifier.handle(paidEvent);
    await notifier.handle({ ...paidEvent, id: 'event-3', topic: 'DepositConfirmed' });
    expect(delivery.sentTo('driver-1').map((message) => message.text)).toEqual(['Your ticket ticket-paid is closed. Fee: 10 EGP.', 'Payment of 10 EGP recorded for ticket ticket-paid.']);
    expect(await database.list(MESSAGES_TABLE)).toHaveLength(2);
  });

  it('keeps a message whose delivery failed, throws so the outbox retries, and sends it on the retry', async () => {
    const database = new MemoryTables();
    const delivery = new RecordingMessageDelivery();
    let down = true;
    const flaky = { send: async (message: { to: string; text: string }) => { if (down) throw new Error('down'); await delivery.send(message); } };
    const notifier = createNotifier({ database, tickets, delivery: flaky, chairs: async () => [], clock: new FixedClock(NOW) });
    await expect(notifier.handle(closedEvent)).rejects.toThrow('down');
    expect(await database.list(MESSAGES_TABLE)).toHaveLength(1);
    down = false;
    expect(await notifier.retryFailedDeliveries()).toBe(1);
    expect(delivery.count()).toBe(1);
    await notifier.handle(closedEvent);
    expect(delivery.count()).toBe(1);
  });
});
