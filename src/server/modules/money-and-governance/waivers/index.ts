/**
 * Waivers — owner: Karim (Teammate B), following the team work plan (ADR-27). May-fail set.
 * A member waives a closed, unpaid or disputed ticket at a site in their district, the Chair any ticket, with a reason
 * (task C15). The payment status paths are Ticketing's own (task B9); this module only decides who may and records why.
 */
import type { Clock } from '../../../shared/clock';
import type { DistrictId, PersonId, Role, SiteId, TicketId } from '../../../shared/identifiers';
import type { Operation } from '../../../shared/operation-contract';
import type { Authorization } from '../../identity-and-registry/accounts-and-access-control/index';
import type { SiteRegistry } from '../../identity-and-registry/sites-and-areas/index';
import type { TicketStore } from '../../parking-and-prices/ticketing/index';
import { seedClosedUnpaidTicketInDistrictOne } from './sample-rows';
import { waiverReviewsOperation } from './waiver-reviews';
import { waiveTicketOperation } from './waivers-controller';

export interface WaiversDependencies {
  /** Lino's scope ladder: the Chair everywhere, a member in their district. */
  readonly authorization: Pick<Authorization, 'may'>;
  /** The district a site belongs to, for the audit entry the district's members read. */
  readonly places: Pick<SiteRegistry, 'locateSite'>;
  readonly tickets: TicketStore;
  readonly clock: Clock;
}

/** Who waived which ticket, when (server clock, Rule I) and why; kept for the Chair's monthly review (ADR-29). */
export interface WaiverRecord {
  readonly ticketId: TicketId;
  readonly siteId: SiteId;
  readonly districtId?: DistrictId;
  readonly waivedBy: PersonId;
  readonly role: Role;
  readonly reason: string;
  readonly waivedAt: string;
  /** True when the member waived by deciding a driver's dispute; it counts in the monthly review all the same. */
  readonly throughDispute?: boolean;
}

/** The operations this module registers with the entry point (P4), from the composition root's module dependencies. */
export function operations(dependencies: {
  readonly accounts: { readonly authorization: Pick<Authorization, 'may'> };
  readonly siteRegistry: Pick<SiteRegistry, 'locateSite'>;
  readonly tickets: TicketStore;
  readonly clock: Clock;
}): readonly Operation[] {
  const waivers: WaiversDependencies = {
    authorization: dependencies.accounts.authorization,
    places: dependencies.siteRegistry,
    tickets: dependencies.tickets,
    clock: dependencies.clock,
  };
  return [waiveTicketOperation(waivers, seedClosedUnpaidTicketInDistrictOne(dependencies.clock)), waiverReviewsOperation(waivers)];
}

export { WAIVE_TICKET_OPERATION, WAIVERS_TABLE } from './waivers-controller';
export { WAIVER_REVIEW_THRESHOLD, WAIVER_REVIEWS_OPERATION, type WaiverReview } from './waiver-reviews';
export { SAMPLE_WAIVER_TICKET } from './sample-rows';
