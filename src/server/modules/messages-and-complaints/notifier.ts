import type { Clock } from '../../shared/clock';
import type { StoredEvent } from '../../shared/events/event';
import type { PersonId } from '../../shared/identifiers';
import type { TableAccess } from '../../shared/unit-of-work';
import { TICKET_CLOSED_TOPIC, type TicketStore } from '../parking-and-prices/ticketing/index';
import { TICKET_PAID_TOPIC } from '../money-and-governance/payments/index';
import type { Message, MessageDelivery, Notifier } from './notifications';
import { MESSAGES_TABLE } from './tables';

/**
 * The notifications a driver gets (task D10): a closed ticket with its fee, and a recorded payment. Each one is kept
 * under the event's id before it is sent, so a repeat delivery of the same event (at least once, ADR-07) sends nothing
 * twice; a delivery that fails leaves the row unsent and lets the outbox try again (task D11). Nothing here ever fails
 * the close or the payment: the notifier runs after their commit, in the outbox job.
 */
export interface StoredMessage extends Message {
  readonly messageId: string;
  readonly createdAt: string;
  readonly sentAt?: string;
}

export interface NotifierDependencies {
  readonly database: TableAccess;
  readonly tickets: Pick<TicketStore, 'findById'>;
  readonly delivery: MessageDelivery;
  readonly clock: Clock;
}

export const NOTIFIER_NAME = 'notifications';

export function createNotifier({ database, tickets, delivery, clock }: NotifierDependencies): Notifier {
  async function messageFor(event: StoredEvent): Promise<Message | undefined> {
    const payload = asRecord(event.payload);
    if (event.topic === TICKET_CLOSED_TOPIC && typeof payload['driverRef'] === 'string') {
      return { to: payload['driverRef'], text: `Your ticket ${String(payload['ticketId'])} is closed. Fee: ${String(payload['fee'])} EGP.` };
    }
    if (event.topic === TICKET_PAID_TOPIC && typeof payload['ticketId'] === 'string') {
      const ticket = await tickets.findById(database, payload['ticketId']);
      return ticket === undefined ? undefined : { to: ticket.driverRef, text: `Payment of ${String(payload['amount'])} EGP recorded for ticket ${ticket.ticketId}.` };
    }
    return undefined;
  }

  async function send(stored: StoredMessage): Promise<void> {
    await delivery.send({ to: stored.to, text: stored.text });
    await database.replace(MESSAGES_TABLE, stored.messageId, { ...stored, sentAt: clock.now().toISOString() });
  }

  return {
    name: NOTIFIER_NAME,
    async handle(event) {
      const message = await messageFor(event);
      if (message === undefined) {
        return;
      }
      const known = await database.read<StoredMessage>(MESSAGES_TABLE, event.id);
      if (known?.sentAt !== undefined) {
        return;
      }
      const stored: StoredMessage = known ?? { messageId: event.id, ...message, createdAt: clock.now().toISOString() };
      if (known === undefined) {
        await database.insert(MESSAGES_TABLE, stored.messageId, stored);
      }
      await send(stored);
    },
    async retryFailedDeliveries() {
      const unsent = (await database.list<StoredMessage>(MESSAGES_TABLE)).filter((stored) => stored.sentAt === undefined);
      let sent = 0;
      for (const stored of unsent) {
        await send(stored).then(() => (sent += 1), () => undefined);
      }
      return sent;
    },
  };
}

/** A person's own messages, newest first, as the app's notifications screen lists them. */
export async function messagesTo(database: TableAccess, personId: PersonId): Promise<readonly StoredMessage[]> {
  return (await database.list<StoredMessage>(MESSAGES_TABLE))
    .filter((stored) => stored.to === personId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

/** No push or text-message provider is chosen yet (Rule B): the server and the tests record what would have been sent. */
export class RecordingMessageDelivery implements MessageDelivery {
  private readonly sent: Message[] = [];

  async send(message: Message): Promise<void> {
    this.sent.push(message);
  }

  sentTo(personId: PersonId): readonly Message[] {
    return this.sent.filter((message) => message.to === personId);
  }

  count(): number {
    return this.sent.length;
  }
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
