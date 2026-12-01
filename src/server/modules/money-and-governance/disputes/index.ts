/**
 * Disputes — owner: Karim (Teammate B), following the team work plan (ADR-27, step 6). May-fail set.
 * A driver disputes their own closed, unpaid ticket once, with a reason; a member of the ticket's district (or the
 * Chair) decides, with a reason: waive (the ticket becomes waived, and the waiver counts in the member's monthly review)
 * or uphold (the ticket is unpaid again and the driver owes the fee). The owner's decisions are recorded in ADR-29.
 */
import type { Clock } from '../../../shared/clock';
import type { DistrictId, PersonId, SiteId, TicketId } from '../../../shared/identifiers';
import type { Operation } from '../../../shared/operation-contract';
import type { Authorization } from '../../identity-and-registry/accounts-and-access-control/index';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import type { TicketStore } from '../../parking-and-prices/ticketing/index';
import { decideDisputeOperation, disputeOfTicketOperation, disputesListOperation, disputeTicketOperation } from './disputes-controller';
import { seedClosedUnpaidSampleTicket, seedOpenSampleDispute } from './sample-rows';

export type DisputeState = 'open' | 'waived' | 'upheld';
export type DisputeDecision = 'waive' | 'uphold';

/** One dispute per ticket: the driver's reason, then the decision with who, why and when (server clock, Rule I). */
export interface DisputeRecord {
  readonly ticketId: TicketId;
  readonly siteId: SiteId;
  readonly districtId?: DistrictId;
  readonly driverRef: PersonId;
  readonly reason: string;
  readonly disputedAt: string;
  readonly state: DisputeState;
  readonly decidedBy?: PersonId;
  readonly decisionReason?: string;
  readonly decidedAt?: string;
}

export interface DisputesDependencies {
  /** Lino's scope ladder: the Chair everywhere, a member in their district. */
  readonly authorization: Pick<Authorization, 'may'>;
  /** The district a site belongs to, for the audit entry and the record. */
  readonly places: Pick<SiteRegistry, 'locateSite'>;
  readonly tickets: TicketStore;
  readonly clock: Clock;
}

/** The operations this module registers with the entry point (P4), from the composition root's module dependencies. */
export function operations(dependencies: {
  readonly accounts: { readonly authorization: Pick<Authorization, 'may'> };
  readonly siteRegistry: Pick<SiteRegistry, 'locateSite'>;
  readonly tickets: TicketStore;
  readonly clock: Clock;
}): readonly Operation[] {
  const disputes: DisputesDependencies = {
    authorization: dependencies.accounts.authorization,
    places: dependencies.siteRegistry,
    tickets: dependencies.tickets,
    clock: dependencies.clock,
  };
  return [
    disputeTicketOperation(disputes, seedClosedUnpaidSampleTicket(dependencies.clock)),
    decideDisputeOperation(disputes, seedOpenSampleDispute(dependencies.clock)),
    disputeOfTicketOperation(disputes),
    disputesListOperation(disputes),
  ];
}

export {
  DECIDE_DISPUTE_OPERATION,
  DISPUTE_OF_TICKET_OPERATION,
  DISPUTE_TICKET_OPERATION,
  DISPUTES_LIST_OPERATION,
  DISPUTES_TABLE,
} from './disputes-controller';
export { SAMPLE_DISPUTED_TICKET, SAMPLE_UNPAID_TICKET } from './sample-rows';
