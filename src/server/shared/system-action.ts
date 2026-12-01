import type { EventPublisher } from './events/event';
import type { AuditedOutcome, HttpResponse } from './operation-contract';
import type { Transaction } from './unit-of-work';

/**
 * A write no person triggers: a scheduled job's run, the bootstrap of the first Chair. It goes through the same
 * audited unit of work as a request (one audit entry by the pipeline, events to the outbox, commit) with the system
 * as the actor. The port lives here so that a job in a module can ask for it without importing the entry point.
 */
export interface SystemAction {
  readonly operationName: string;
  /** Names the run, so one due time is one audited action: a repeat for the same moment is told apart in the log. */
  readonly requestId: string;
  /** What the audit entry keeps as the input; never personal data. */
  readonly input: Readonly<Record<string, unknown>>;
  run(transaction: Transaction, events: EventPublisher): Promise<AuditedOutcome>;
}

export interface SystemActions {
  /** A refusal (status 400 or above) or a thrown error leaves no entry and no change, as for every write. */
  run(action: SystemAction): Promise<HttpResponse>;
}
