import { randomUUID } from 'node:crypto';
import type { EventPublisher } from '../../../shared/events/event';
import type { DepositId, PersonId, SiteId } from '../../../shared/identifiers';
import type { RequestId } from '../../../shared/request-id';
import { fail, succeed, type Result } from '../../../shared/result';
import type { TableAccess } from '../../../shared/unit-of-work';
import type { ClockedInAttendant } from '../../parking-and-prices/ticketing/index';
import { cairoDay } from '../payments/index';
import {
  DEPOSIT_CONFIRMED_TOPIC,
  type CashCustodyDependencies,
  type DecideDepositRefusal,
  type Deposit,
  type DepositConfirmedPayload,
  type DepositLedger,
  type DepositReads,
  type RecordDepositRefusal,
} from './index';

/** The deposits table. The name carries no module schema, so the records live in `foundation.records` (docs/setup/database.md). */
export const DEPOSITS_TABLE = 'cash_custody_deposits';

/** One row: the public deposit plus the request ids that created and decided it, for the module's own repeat guard (P19). */
export interface StoredDeposit extends Deposit {
  readonly requestId: RequestId;
  readonly decisionRequestId?: RequestId;
}

export interface DepositStore {
  add(deposit: StoredDeposit): Promise<void>;
  replace(deposit: StoredDeposit): Promise<void>;
  byId(depositId: DepositId): Promise<StoredDeposit | undefined>;
  byRequestId(requestId: RequestId): Promise<StoredDeposit | undefined>;
  byDecisionRequestId(requestId: RequestId): Promise<StoredDeposit | undefined>;
  all(): Promise<readonly StoredDeposit[]>;
}

/** The deposits over the unit of work's table access (ADR-13): rows commit with the audit entry, or not at all. */
export class TableAccessDepositStore implements DepositStore {
  constructor(private readonly tables: TableAccess) {}

  async add(deposit: StoredDeposit): Promise<void> {
    await this.tables.insert(DEPOSITS_TABLE, deposit.depositId, deposit);
  }

  async replace(deposit: StoredDeposit): Promise<void> {
    await this.tables.replace(DEPOSITS_TABLE, deposit.depositId, deposit);
  }

  byId(depositId: DepositId): Promise<StoredDeposit | undefined> {
    return this.tables.read<StoredDeposit>(DEPOSITS_TABLE, depositId);
  }

  async byRequestId(requestId: RequestId): Promise<StoredDeposit | undefined> {
    return (await this.all()).find((deposit) => deposit.requestId === requestId);
  }

  async byDecisionRequestId(requestId: RequestId): Promise<StoredDeposit | undefined> {
    return (await this.all()).find((deposit) => deposit.decisionRequestId === requestId);
  }

  all(): Promise<readonly StoredDeposit[]> {
    return this.tables.list<StoredDeposit>(DEPOSITS_TABLE);
  }
}

/** The operation name the zone check is asked about; the same ladder for confirming and rejecting. */
const DECIDE_DEPOSIT_OPERATION = 'cashCustody.decideDeposit';

/**
 * The deposit ledger for one unit of work (tasks C9 and C10). Recording: the attendant clocked in at a site hands the
 * cash over and the system issues the numbered receipt; nothing is photographed (ADR-12). Deciding: the inspector of the
 * site's zone confirms the deposit against the record, or rejects it with a reason; a decided deposit is never decided
 * again. Every write is repeatable: the same request id answers the same deposit (Rule H).
 */
export class DepositLedgerService implements DepositLedger {
  constructor(
    private readonly dependencies: CashCustodyDependencies,
    private readonly store: DepositStore,
    private readonly events: EventPublisher,
  ) {}

  async recordDeposit(requestId: RequestId, attendant: ClockedInAttendant, amount: number): Promise<Result<Deposit, RecordDepositRefusal>> {
    const alreadyRecorded = await this.store.byRequestId(requestId);
    if (alreadyRecorded !== undefined) {
      return alreadyRecorded.attendantId === attendant.attendantId && alreadyRecorded.amount === amount
        ? succeed(toDeposit(alreadyRecorded))
        : fail('request id reused for another deposit');
    }
    if (attendant.boundSiteId === undefined) {
      return fail('not clocked in');
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      return fail('amount must be a whole number of pounds above zero');
    }
    const now = this.dependencies.clock.now();
    const shiftDay = cairoDay(now);
    const siteId = attendant.boundSiteId;
    const receiptNumber = await this.nextReceiptNumber(siteId, shiftDay);
    const deposit: StoredDeposit = {
      depositId: `deposit-${randomUUID()}`,
      attendantId: attendant.attendantId,
      siteId,
      shiftDay,
      amount,
      state: 'recorded',
      receipt: { receiptNumber, text: receiptText(receiptNumber, attendant.attendantId, siteId, shiftDay, amount, now) },
      recordedAt: now.toISOString(),
      requestId,
    };
    await this.store.add(deposit);
    return succeed(toDeposit(deposit));
  }

  confirmDeposit(requestId: RequestId, depositId: DepositId, inspectorId: PersonId): Promise<Result<Deposit, DecideDepositRefusal>> {
    return this.decide(requestId, depositId, inspectorId, 'confirmed', undefined);
  }

  rejectDeposit(requestId: RequestId, depositId: DepositId, inspectorId: PersonId, reason: string): Promise<Result<Deposit, DecideDepositRefusal>> {
    if (reason.trim() === '') {
      return Promise.resolve(fail('reason required'));
    }
    return this.decide(requestId, depositId, inspectorId, 'rejected', reason);
  }

  private async decide(
    requestId: RequestId,
    depositId: DepositId,
    inspectorId: PersonId,
    state: 'confirmed' | 'rejected',
    reason: string | undefined,
  ): Promise<Result<Deposit, DecideDepositRefusal>> {
    const alreadyDecided = await this.store.byDecisionRequestId(requestId);
    if (alreadyDecided !== undefined) {
      return alreadyDecided.depositId === depositId && alreadyDecided.state === state ? succeed(toDeposit(alreadyDecided)) : fail('request id reused for another deposit');
    }
    const deposit = await this.store.byId(depositId);
    if (deposit === undefined) {
      return fail('unknown deposit');
    }
    if (!(await this.dependencies.authorization.may(inspectorId, DECIDE_DEPOSIT_OPERATION, { siteId: deposit.siteId }))) {
      return fail('not this zone');
    }
    if (deposit.state !== 'recorded') {
      return fail('already decided');
    }
    const decided: StoredDeposit = {
      ...deposit,
      state,
      decidedBy: inspectorId,
      decidedAt: this.dependencies.clock.now().toISOString(),
      ...(reason === undefined ? {} : { reason }),
      decisionRequestId: requestId,
    };
    await this.store.replace(decided);
    if (state === 'confirmed') {
      const payload: DepositConfirmedPayload = {
        depositId: decided.depositId,
        siteId: decided.siteId,
        attendantId: decided.attendantId,
        amount: decided.amount,
        shiftDay: decided.shiftDay,
        inspectorId,
      };
      this.events.publish({ topic: DEPOSIT_CONFIRMED_TOPIC, payload });
    }
    return succeed(toDeposit(decided));
  }

  /** `DEP-<day>-<site>-<sequence>`: the sequence counts the site's deposits of the day as this unit of work sees them. */
  private async nextReceiptNumber(siteId: SiteId, shiftDay: string): Promise<string> {
    const sameDay = (await this.store.all()).filter((deposit) => deposit.siteId === siteId && deposit.shiftDay === shiftDay);
    return `DEP-${shiftDay.replaceAll('-', '')}-${siteId}-${String(sameDay.length + 1).padStart(3, '0')}`;
  }
}

/** The reads over whatever tables they are handed; sums are derived every time, never stored (Rule G). */
export class DepositReadsService implements DepositReads {
  constructor(private readonly store: DepositStore) {}

  async depositsOfAttendant(attendantId: PersonId): Promise<readonly Deposit[]> {
    return newestFirst((await this.store.all()).filter((deposit) => deposit.attendantId === attendantId));
  }

  async depositsAtSite(siteId: SiteId): Promise<readonly Deposit[]> {
    return newestFirst((await this.store.all()).filter((deposit) => deposit.siteId === siteId));
  }

  async depositsFor(siteId: SiteId, from: Date, to: Date): Promise<readonly Deposit[]> {
    return (await this.store.all())
      .filter((deposit) => deposit.siteId === siteId && within(deposit.recordedAt, from, to))
      .map(toDeposit);
  }

  async confirmedDepositsBetween(siteId: SiteId, from: Date, to: Date): Promise<number> {
    return (await this.depositsFor(siteId, from, to)).filter((deposit) => deposit.state === 'confirmed').reduce((total, deposit) => total + deposit.amount, 0);
  }
}

function newestFirst(deposits: readonly StoredDeposit[]): readonly Deposit[] {
  return deposits
    .map((deposit, index) => ({ deposit, index }))
    .sort((a, b) => b.deposit.recordedAt.localeCompare(a.deposit.recordedAt) || b.index - a.index)
    .map(({ deposit }) => toDeposit(deposit));
}

function within(moment: string, from: Date, to: Date): boolean {
  const at = Date.parse(moment);
  return at >= from.getTime() && at < to.getTime();
}

/** The public deposit: the row without the module's own request-id bookkeeping. */
export function toDeposit(deposit: StoredDeposit): Deposit {
  const { requestId: _requestId, decisionRequestId: _decisionRequestId, ...record } = deposit;
  return record;
}

/** The receipt's text, in plain English, with references only: no name, phone or plate (Rule F). */
function receiptText(receiptNumber: string, attendantId: PersonId, siteId: SiteId, shiftDay: string, amount: number, recordedAt: Date): string {
  return [
    'Cash deposit receipt',
    `Receipt number: ${receiptNumber}`,
    `Site: ${siteId}`,
    `Attendant: ${attendantId}`,
    `Shift: ${shiftDay}`,
    `Amount: ${amount} EGP`,
    `Recorded at: ${recordedAt.toISOString()} (server time)`,
    "State: recorded, awaiting the zone inspector's confirmation",
  ].join('\n');
}
