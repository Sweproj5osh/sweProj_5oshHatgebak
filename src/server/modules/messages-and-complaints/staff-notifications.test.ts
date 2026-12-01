import { describe, expect, it } from 'vitest';
import { FixedClock } from '../../shared/clock';
import type { StoredEvent } from '../../shared/events/event';
import { readRequest, testApplication, tokenFor, writeRequest } from '../../test-support/test-helpers';
import { createAccountsStores } from '../identity-and-registry/accounts-and-access-control/index';
import { REQUEST_AWAITING_CHAIR_TOPIC, seedCommitteeAndSite } from '../money-and-governance/approvals/index';
import { DEPOSIT_CONFIRMED_TOPIC } from '../money-and-governance/cash-custody/index';
import { createNotifier, RecordingMessageDelivery } from './notifier';
import { MESSAGES_TABLE } from './tables';
import { MemoryTables } from './testing/memory-tables';

/** Task D10's other two alerts: every live Chair hears of a request waiting for them; the attendant hears their deposit was confirmed. */
const NOW = new Date('2026-12-01T10:00:00Z');
const noTickets = { findById: async () => undefined };

function event(id: string, topic: string, payload: Record<string, unknown>): StoredEvent {
  return { id, topic, payload, publishedAt: NOW.toISOString(), deliveredAt: null, deliveryAttempts: 0 };
}

describe('the notifier\'s staff alerts without a database', () => {
  it('tells each live Chair once about a waiting request, and the attendant once about a confirmed deposit', async () => {
    const database = new MemoryTables();
    const delivery = new RecordingMessageDelivery();
    const notifier = createNotifier({ database, tickets: noTickets, delivery, chairs: async () => ['chair-1', 'chair-2'], clock: new FixedClock(NOW) });
    const waiting = event('event-1', REQUEST_AWAITING_CHAIR_TOPIC, { approvalRequestId: 'request-7', kind: 'price change' });
    const confirmed = event('event-2', DEPOSIT_CONFIRMED_TOPIC, { depositId: 'deposit-1', siteId: 'site-1', attendantId: 'attendant-1', amount: 120, shiftDay: '2026-12-01', inspectorId: 'inspector-1' });
    await notifier.handle(waiting);
    await notifier.handle(waiting);
    await notifier.handle(confirmed);
    await notifier.handle(confirmed);
    expect(delivery.sentTo('chair-1').map((message) => message.text)).toEqual(['A price change request (request-7) is waiting for your decision.']);
    expect(delivery.sentTo('chair-2')).toHaveLength(1);
    expect(delivery.sentTo('attendant-1').map((message) => message.text)).toEqual(['Your deposit of 120 EGP for 2026-12-01 was confirmed.']);
    expect(await database.list(MESSAGES_TABLE)).toHaveLength(3);
  });

  it('sends the second Chair\'s message on the retry when the first delivery failed half way', async () => {
    const database = new MemoryTables();
    const delivery = new RecordingMessageDelivery();
    let failFor: string | undefined = 'chair-2';
    const flaky = { send: async (message: { to: string; text: string }) => { if (message.to === failFor) throw new Error('provider down'); await delivery.send(message); } };
    const notifier = createNotifier({ database, tickets: noTickets, delivery: flaky, chairs: async () => ['chair-1', 'chair-2'], clock: new FixedClock(NOW) });
    const waiting = event('event-1', REQUEST_AWAITING_CHAIR_TOPIC, { approvalRequestId: 'request-7', kind: 'price change' });
    await expect(notifier.handle(waiting)).rejects.toThrow('provider down');
    failFor = undefined;
    await notifier.handle(waiting);
    expect([delivery.sentTo('chair-1').length, delivery.sentTo('chair-2').length]).toEqual([1, 1]);
  });
});

describe('the Chair\'s alert through the entry point', () => {
  it('a member files a price request; after the outbox job the Chair reads the alert, and a suspended Chair gets none', async () => {
    const application = testApplication({ clock: new FixedClock(NOW) });
    await seedCommitteeAndSite(application.database);
    await createAccountsStores().people.add(application.database, { personId: 'chair-2', role: 'chair', status: 'suspended', erased: false });
    const filed = await application.handle(
      writeRequest('/approval-requests', 'member', 'request-alert-0001', { kind: 'price change', reason: 'Fuel costs went up', siteId: 'site-1', firstHourFee: 10, eachLaterHourFee: 5, dailyCap: 50 }),
    );
    expect(filed.status).toBe(201);
    expect((await application.outboxDelivery.run()).failed).toBe(0);
    const alerts = await application.handle(readRequest('/notifications', tokenFor('chair')));
    expect((alerts.body as { messages: { text: string }[] }).messages.map((message) => message.text)).toEqual([
      expect.stringMatching(/^A price change request \(.+\) is waiting for your decision\.$/),
    ]);
    expect(application.messageDeliveries.sentTo('chair-2')).toEqual([]);
  });
});
