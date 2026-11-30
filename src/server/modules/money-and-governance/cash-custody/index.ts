/**
 * Cash Custody — owner: Amina (Area 4, Teammate C). May-fail set.
 * A cash deposit recorded with a system-issued, numbered receipt the attendant can print or show (no photo, ADR-12);
 * the inspector of the site's zone confirms or rejects it against the record. Needs Authorization (the zone check) and
 * the site registry (the district the audit entry belongs to). The audit entry of every write is appended by the entry
 * point; the ledger never calls the audit log.
 */
import type { Clock } from '../../../shared/clock';
import type { EventPublisher } from '../../../shared/events/event';
import type { DepositId, PersonId, SiteId } from '../../../shared/identifiers';
import type { Operation } from '../../../shared/operation-contract';
import type { RequestId } from '../../../shared/request-id';
import type { Result } from '../../../shared/result';
import type { TableAccess, Transaction } from '../../../shared/unit-of-work';
import type { Authorization } from '../../identity-and-registry/accounts-and-access-control/index';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import type { ClockedInAttendant } from '../../parking-and-prices/ticketing/index';
import { DepositLedgerService, DepositReadsService, TableAccessDepositStore } from './deposit-ledger';
import { confirmDepositOperation, ownDepositsOperation, recordDepositOperation, rejectDepositOperation, siteDepositsOperation } from './deposits-controller';
import { seedRecordedSampleDeposit } from './sample-rows';

export type DepositState = 'recorded' | 'confirmed' | 'rejected';

/** The receipt the system issues when the deposit is recorded: a number, and the text the attendant prints or shows. */
export interface DepositReceipt {
  readonly receiptNumber: string;
  readonly text: string;
}

export interface Deposit {
  readonly depositId: DepositId;
  readonly attendantId: PersonId;
  readonly siteId: SiteId;
  /** The Cairo calendar day of the shift the cash belongs to, `YYYY-MM-DD`, set by the server clock. */
  readonly shiftDay: string;
  /** Whole pounds. */
  readonly amount: number;
  readonly state: DepositState;
  readonly receipt: DepositReceipt;
  /** Server time (Rule I). */
  readonly recordedAt: string;
  /** The inspector who confirmed or rejected, and when; absent while the deposit is only recorded. */
  readonly decidedBy?: PersonId;
  readonly decidedAt?: string;
  /** The inspector's reason for a rejection; absent otherwise. */
  readonly reason?: string;
}

export type RecordDepositRefusal = 'not clocked in' | 'amount must be a whole number of pounds above zero' | 'request id reused for another deposit';

/**
 * Why a decision was refused: "not this zone" is the inspector's scope (the zone's inspector, the Chair excepted by
 * design: ADR-12 names the inspector), "already decided" keeps a confirmed or rejected deposit as it is.
 */
export type DecideDepositRefusal = 'unknown deposit' | 'not this zone' | 'already decided' | 'reason required' | 'request id reused for another deposit';

/** The writes, each bound to one unit of work so the row, the audit entry and the event commit together (Rule E). */
export interface DepositLedger {
  recordDeposit(requestId: RequestId, attendant: ClockedInAttendant, amount: number): Promise<Result<Deposit, RecordDepositRefusal>>;
  confirmDeposit(requestId: RequestId, depositId: DepositId, inspectorId: PersonId): Promise<Result<Deposit, DecideDepositRefusal>>;
  rejectDeposit(requestId: RequestId, depositId: DepositId, inspectorId: PersonId, reason: string): Promise<Result<Deposit, DecideDepositRefusal>>;
}

/** The reads; the money check (task C16) reads the confirmed sum through them. */
export interface DepositReads {
  /** Newest first. */
  depositsOfAttendant(attendantId: PersonId): Promise<readonly Deposit[]>;
  /** Newest first. */
  depositsAtSite(siteId: SiteId): Promise<readonly Deposit[]>;
  /** The site's deposits recorded from `from` (inclusive) to `to` (exclusive), oldest first. */
  depositsFor(siteId: SiteId, from: Date, to: Date): Promise<readonly Deposit[]>;
  /** The sum of the confirmed deposits recorded in the window. */
  confirmedDepositsBetween(siteId: SiteId, from: Date, to: Date): Promise<number>;
}

/** Published when the zone's inspector confirms a deposit (ADR-07), for Notifications and the money check. */
export const DEPOSIT_CONFIRMED_TOPIC = 'DepositConfirmed';

export interface DepositConfirmedPayload {
  readonly depositId: DepositId;
  readonly siteId: SiteId;
  readonly attendantId: PersonId;
  readonly amount: number;
  readonly shiftDay: string;
  readonly inspectorId: PersonId;
}

/** What this module needs from the others; the composition root fills it from `ModuleDependencies` (P4). */
export interface CashCustodyDependencies {
  /** Lino's scope ladder: may this inspector act on this site (their zone)? */
  readonly authorization: Pick<Authorization, 'may'>;
  /** The district a site belongs to, for the audit entry members read. */
  readonly places: Pick<SiteRegistry, 'locateSite'>;
  readonly clock: Clock;
}

export interface CashCustody {
  ledgerBoundTo(transaction: Transaction, events: EventPublisher): DepositLedger;
  readsOver(tables: TableAccess): DepositReads;
  readonly operations: readonly Operation[];
}

/** The composition root builds this module through this one function; nothing else constructs its internals. */
export function createCashCustody(dependencies: CashCustodyDependencies): CashCustody {
  const ledgerBoundTo: CashCustody['ledgerBoundTo'] = (transaction, events) =>
    new DepositLedgerService(dependencies, new TableAccessDepositStore(transaction), events);
  const readsOver: CashCustody['readsOver'] = (tables) => new DepositReadsService(new TableAccessDepositStore(tables));
  const module = { ledgerBoundTo, readsOver, places: dependencies.places };
  const operations: readonly Operation[] = [
    recordDepositOperation(module),
    ownDepositsOperation(module),
    siteDepositsOperation(module),
    confirmDepositOperation(module, seedRecordedSampleDeposit(dependencies.clock)),
    rejectDepositOperation(module, seedRecordedSampleDeposit(dependencies.clock)),
  ];
  return { ledgerBoundTo, readsOver, operations };
}

/** The operations this module registers with the entry point (P4); the root builds the module once and hands it in. */
export function operations(dependencies: { readonly cashCustody: CashCustody }): readonly Operation[] {
  return dependencies.cashCustody.operations;
}

export { DEPOSITS_TABLE } from './deposit-ledger';
