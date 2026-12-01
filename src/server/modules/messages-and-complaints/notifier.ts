import type { Clock } from '../../shared/clock';
import type { StoredEvent } from '../../shared/events/event';
import type { PersonId } from '../../shared/identifiers';
import type { TableAccess } from '../../shared/unit-of-work';
import { TICKET_CLOSED_TOPIC, type TicketStore } from '../parking-and-prices/ticketing/index';
import { TICKET_PAID_TOPIC } from '../money-and-governance/payments/index';
import { REQUEST_AWAITING_CHAIR_TOPIC } from '../money-and-governance/approvals/index';
import { DEPOSIT_CONFIRMED_TOPIC } from '../money-and-governance/cash-custody/index';
import type { Message, MessageDelivery, Notifier } from './notifications';
import { MESSAGES_TABLE } from './tables';

/**
 * The notifications of task D10: the driver hears of a closed ticket with its fee and of a recorded payment; every live
 * Chair hears of a request waiting for their decision; the attendant hears that the inspector confirmed their deposit.
 * Each message is kept under the event's id (and, for the Chairs, the Chair's id) before it is sent, so a repeat
 * delivery of the same event (at least once, ADR-07) sends nothing twice; a delivery that fails leaves the row unsent and
 * lets the outbox try again (task D11). Nothing here ever fails the action: the notifier runs after its commit, in the
 * outbox job.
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
  /** The live Chairs, asked when a request waits for the Chair (Lino's `Authorization.activeChairs`). */
  readonly chairs: () => Promise<readonly PersonId[]>;
  readonly clock: Clock;
}

export const NOTIFIER_NAME = 'notifications';

/** One message to send for an event, under the key it is kept by. */
interface KeyedMessage extends Message {
  readonly messageId: string;
}

export function createNotifier({ database, tickets, delivery, chairs, clock }: NotifierDependencies): Notifier {
  async function messagesFor(event: StoredEvent): Promise<readonly KeyedMessage[]> {
    const payload = asRecord(event.payload);
    if (event.topic === TICKET_CLOSED_TOPIC && typeof payload['driverRef'] === 'string') {
      return [{ messageId: event.id, to: payload['driverRef'], text: `Your ticket ${String(payload['ticketId'])} is closed. Fee: ${String(payload['fee'])} EGP.` }];
    }
    if (event.topic === TICKET_PAID_TOPIC && typeof payload['ticketId'] === 'string') {
      const ticket = await tickets.findById(database, payload['ticketId']);
      return ticket === undefined ? [] : [{ messageId: event.id, to: ticket.driverRef, text: `Payment of ${String(payload['amount'])} EGP recorded for ticket ${ticket.ticketId}.` }];
    }
    if (event.topic === DEPOSIT_CONFIRMED_TOPIC && typeof payload['attendantId'] === 'string') {
      return [{ messageId: event.id, to: payload['attendantId'], text: `Your deposit of ${String(payload['amount'])} EGP for ${String(payload['shiftDay'])} was confirmed.` }];
    }
    if (event.topic === REQUEST_AWAITING_CHAIR_TOPIC && typeof payload['approvalRequestId'] === 'string') {
      const text = `A ${String(payload['kind'])} request (${payload['approvalRequestId']}) is waiting for your decision.`;
      return (await chairs()).map((chairId) => ({ messageId: `${event.id}:${chairId}`, to: chairId, text }));
    }
    return [];
  }

  async function send(stored: StoredMessage): Promise<void> {
    await delivery.send({ to: stored.to, text: stored.text });
    await database.replace(MESSAGES_TABLE, stored.messageId, { ...stored, sentAt: clock.now().toISOString() });
  }

  return {
    name: NOTIFIER_NAME,
    async handle(event) {
      for (const message of await messagesFor(event)) {
        const known = await database.read<StoredMessage>(MESSAGES_TABLE, message.messageId);
        if (known?.sentAt !== undefined) {
          continue;
        }
        const stored: StoredMessage = known ?? { ...message, createdAt: clock.now().toISOString() };
        if (known === undefined) {
          await database.insert(MESSAGES_TABLE, stored.messageId, stored);
        }
        await send(stored);
      }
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
