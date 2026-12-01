import type { Clock } from '../../shared/clock';
import type { PersonId, SiteId, TicketId } from '../../shared/identifiers';
import { fail, succeed, type Result } from '../../shared/result';
import type { TableAccess } from '../../shared/unit-of-work';
import type { TicketStore } from '../parking-and-prices/ticketing/index';
import { RATINGS_TABLE } from './tables';

/**
 * A driver rates the attendant after paying (FR2.16): one rating per paid ticket, kept against the ticket and its site,
 * never against the driver. The average per attendant (task D15) follows from the site's ratings over the attendant's shifts.
 */
export interface Rating {
  readonly ticketId: TicketId;
  readonly siteId: SiteId;
  readonly stars: number;
  readonly ratedAt: string;
}

export type RatingRefusal = 'unknown ticket' | 'ticket not paid' | 'already rated' | 'stars out of range';

export interface RateTicket {
  readonly driverRef: PersonId;
  readonly ticketId: TicketId;
  readonly stars: number;
}

export interface RatingDependencies {
  readonly tickets: Pick<TicketStore, 'findById'>;
  readonly clock: Clock;
}

export const MINIMUM_STARS = 1;
export const MAXIMUM_STARS = 5;

export class RatingDesk {
  constructor(private readonly dependencies: RatingDependencies) {}

  async rate(tables: TableAccess, request: RateTicket): Promise<Result<Rating, RatingRefusal>> {
    if (!Number.isInteger(request.stars) || request.stars < MINIMUM_STARS || request.stars > MAXIMUM_STARS) {
      return fail('stars out of range');
    }
    const ticket = await this.dependencies.tickets.findById(tables, request.ticketId);
    if (ticket === undefined || ticket.driverRef !== request.driverRef) {
      return fail('unknown ticket');
    }
    if (ticket.paymentStatus !== 'paid') {
      return fail('ticket not paid');
    }
    if ((await tables.read(RATINGS_TABLE, ticket.ticketId)) !== undefined) {
      return fail('already rated');
    }
    const rating: Rating = { ticketId: ticket.ticketId, siteId: ticket.siteId, stars: request.stars, ratedAt: this.dependencies.clock.now().toISOString() };
    await tables.insert(RATINGS_TABLE, rating.ticketId, rating);
    return succeed(rating);
  }

  /** The mean of a site's ratings, or nothing when the site has none. */
  async averageOfSite(tables: TableAccess, siteId: SiteId): Promise<number | undefined> {
    const stars = (await tables.list<Rating>(RATINGS_TABLE)).filter((rating) => rating.siteId === siteId).map((rating) => rating.stars);
    return stars.length === 0 ? undefined : stars.reduce((sum, value) => sum + value, 0) / stars.length;
  }
}
