import type { EventPublisher } from '../../../shared/events/event';
import type { DistrictId } from '../../../shared/identifiers';
import { refuse, respond, type AuditDetail, type ReadOperation, type ReadOutcome, type WriteContext, type WriteOperation, type WriteOutcome } from '../../../shared/operation-contract';
import type { TableAccess, Transaction } from '../../../shared/unit-of-work';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import type { DecideDepositRefusal, Deposit, DepositLedger, DepositReads, RecordDepositRefusal } from './index';
import { SAMPLE_DEPOSIT } from './sample-rows';

export const RECORD_DEPOSIT_OPERATION = 'cashCustody.recordDeposit';
export const OWN_DEPOSITS_OPERATION = 'cashCustody.ownDeposits';
export const SITE_DEPOSITS_OPERATION = 'cashCustody.siteDeposits';
export const CONFIRM_DEPOSIT_OPERATION = 'cashCustody.confirmDeposit';
export const REJECT_DEPOSIT_OPERATION = 'cashCustody.rejectDeposit';

/** What the operations need from the module: the ledger bound to the write, the reads over the tables, the site's district. */
export interface CashCustodyModule {
  ledgerBoundTo(transaction: Transaction, events: EventPublisher): DepositLedger;
  readsOver(tables: TableAccess): DepositReads;
  readonly places: Pick<SiteRegistry, 'locateSite'>;
}

type SampleSeeder = (database: TableAccess) => Promise<void>;

const STATUS_BY_RECORD_REFUSAL: Readonly<Record<RecordDepositRefusal, number>> = {
  'not clocked in': 409,
  'amount must be a whole number of pounds above zero': 400,
  'request id reused for another deposit': 409,
};

const STATUS_BY_DECIDE_REFUSAL: Readonly<Record<DecideDepositRefusal, number>> = {
  'unknown deposit': 404,
  'not this zone': 403,
  'already decided': 409,
  'reason required': 400,
  'request id reused for another deposit': 409,
};

/**
 * POST /deposits: the attendant records the cash handed over for the shift and gets the numbered receipt (task C9). The
 * site is the one the session is bound to and the shift is today by the server clock: the body carries the amount only.
 */
export function recordDepositOperation(module: CashCustodyModule): WriteOperation {
  return {
    kind: 'write',
    name: RECORD_DEPOSIT_OPERATION,
    method: 'POST',
    path: '/deposits',
    allowedRoles: ['attendant'],
    bodySchema: { fields: { amount: 'number' } },
    examples: { valid: { amount: 45 }, invalid: { amount: 'forty-five' } },
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const recorded = await module.ledgerBoundTo(transaction, events).recordDeposit(
        requestId,
        { attendantId: actor.personId, ...(actor.boundSiteId === undefined ? {} : { boundSiteId: actor.boundSiteId }) },
        Number(body['amount']),
      );
      if (!recorded.ok) {
        return { response: refuse(STATUS_BY_RECORD_REFUSAL[recorded.error], recorded.error) };
      }
      return { response: respond(201, { deposit: recorded.value }), audit: await inDistrictOf(module, recorded.value) };
    },
  };
}

/** GET /own-deposits: the attendant's own deposits with their receipts, newest first. */
export function ownDepositsOperation(module: CashCustodyModule): ReadOperation {
  return {
    kind: 'read',
    name: OWN_DEPOSITS_OPERATION,
    method: 'GET',
    path: '/own-deposits',
    allowedRoles: ['attendant'],
    scope: 'own',
    async handle({ actor, database }): Promise<ReadOutcome> {
      return { response: respond(200, { deposits: await module.readsOver(database).depositsOfAttendant(actor.personId) }) };
    },
  };
}

/** GET /deposits?siteId=…: a site's deposits for whoever has scope over the site (the zone's inspector, the district's member, the Chair). */
export function siteDepositsOperation(module: CashCustodyModule): ReadOperation {
  return {
    kind: 'read',
    name: SITE_DEPOSITS_OPERATION,
    method: 'GET',
    path: '/deposits',
    allowedRoles: ['inspector', 'member', 'chair'],
    scope: 'staff-scoped',
    async handle({ query, database }): Promise<ReadOutcome> {
      const siteId = query['siteId'];
      if (siteId === undefined || siteId === '') {
        return { response: refuse(400, 'siteId is required') };
      }
      return { response: respond(200, { siteId, deposits: await module.readsOver(database).depositsAtSite(siteId) }) };
    },
  };
}

/**
 * POST /deposits/:depositId/confirmation: the inspector of the site's zone confirms the deposit against the record
 * (task C10, ADR-12) and "deposit confirmed" is published. The attendant is the entry's subject.
 */
export function confirmDepositOperation(module: CashCustodyModule, seedSampleDeposit: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: CONFIRM_DEPOSIT_OPERATION,
    method: 'POST',
    path: '/deposits/:depositId/confirmation',
    allowedRoles: ['inspector'],
    bodySchema: { fields: { depositId: 'string' } },
    examples: { valid: { depositId: SAMPLE_DEPOSIT }, invalid: {} },
    fixture: seedSampleDeposit,
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const confirmed = await module.ledgerBoundTo(transaction, events).confirmDeposit(requestId, String(body['depositId']), actor.personId);
      if (!confirmed.ok) {
        return { response: refuse(STATUS_BY_DECIDE_REFUSAL[confirmed.error], confirmed.error) };
      }
      return { response: respond(200, { deposit: confirmed.value }), audit: await inDistrictOf(module, confirmed.value, { subjectPersonIds: [confirmed.value.attendantId] }) };
    },
  };
}

/** POST /deposits/:depositId/rejection: the same inspector rejects, with a mandatory reason that goes on the audit entry. */
export function rejectDepositOperation(module: CashCustodyModule, seedSampleDeposit: SampleSeeder): WriteOperation {
  return {
    kind: 'write',
    name: REJECT_DEPOSIT_OPERATION,
    method: 'POST',
    path: '/deposits/:depositId/rejection',
    allowedRoles: ['inspector'],
    bodySchema: { fields: { depositId: 'string', reason: 'string' } },
    examples: { valid: { depositId: SAMPLE_DEPOSIT, reason: 'The envelope held 40 pounds, not 45' }, invalid: { depositId: SAMPLE_DEPOSIT } },
    fixture: seedSampleDeposit,
    async handle({ actor, requestId, body, transaction, events }: WriteContext): Promise<WriteOutcome> {
      const reason = String(body['reason']);
      const rejected = await module.ledgerBoundTo(transaction, events).rejectDeposit(requestId, String(body['depositId']), actor.personId, reason);
      if (!rejected.ok) {
        return { response: refuse(STATUS_BY_DECIDE_REFUSAL[rejected.error], rejected.error) };
      }
      return { response: respond(200, { deposit: rejected.value }), audit: await inDistrictOf(module, rejected.value, { reason, subjectPersonIds: [rejected.value.attendantId] }) };
    },
  };
}

/** The audit detail with the site's district, when the registry knows the site, so the district's members read the entry. */
async function inDistrictOf(module: CashCustodyModule, deposit: Deposit, detail: AuditDetail = {}): Promise<AuditDetail> {
  const districtId: DistrictId | undefined = (await module.places.locateSite(deposit.siteId))?.districtId;
  return districtId === undefined ? detail : { ...detail, districtId };
}
