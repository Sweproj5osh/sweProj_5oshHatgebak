/**
 * The driver's routes beyond sign-in, the map, scanning and paying (which have their own `*-routes.ts`): the badge
 * scan, photo evidence, the misconduct report, the rating and one's own notifications. See docs/architecture/rest-routes.md.
 */
export const DRIVER_CARS_PATH = '/cars';
export const DRIVER_TICKETS_PATH = '/tickets';
export const DRIVER_ERASURE_PATH = '/erasures';
export const DRIVER_BADGE_PATH = '/attendant-badges';
export const DRIVER_PHOTOS_PATH = '/photos';
export const DRIVER_MISCONDUCT_REPORTS_PATH = '/misconduct-reports';
export const DRIVER_RATING_PATH = '/tickets/:ticketId/rating';
export const DRIVER_NOTIFICATIONS_PATH = '/notifications';
