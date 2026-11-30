/**
 * HTTP routes the Staff App uses in attendant and inspector mode, as the owners' operation files declare them on main
 * (ADR-22; the transport fills each `:name` from the body or query). The last four are the contract the staff report
 * screens expect from Marcelino's messages-and-complaints slice (complaints, inspections and road blocks); until his
 * operations land, the server answers them with 404 and the screen says the action is unavailable.
 */
export const STAFF_CLOCK_IN_PATH = '/attendances';
export const STAFF_CLOCK_OUT_PATH = '/attendances/current';
export const STAFF_CASH_LIST_PATH = '/sites/:siteId/cash-list';
export const STAFF_CASH_TICK_PATH = '/cash-ticks';
export const STAFF_CASH_DUE_PATH = '/cash-due';
export const STAFF_WALK_IN_CARS_PATH = '/walk-in-cars';
export const STAFF_ASSISTED_TICKETS_PATH = '/assisted-tickets';
export const STAFF_ASSISTED_CLOSURE_PATH = '/assisted-tickets/:ticketId/closure';
export const STAFF_DEPOSITS_PATH = '/deposits';
export const STAFF_OWN_DEPOSITS_PATH = '/own-deposits';
export const STAFF_DEPOSIT_CONFIRMATION_PATH = '/deposits/:depositId/confirmation';
export const STAFF_DEPOSIT_REJECTION_PATH = '/deposits/:depositId/rejection';
export const STAFF_OFF_SITE_FLAGS_PATH = '/off-site-flags';
export const STAFF_PRICE_HISTORY_PATH = '/sites/:siteId/prices';

/** Expected from the messages-and-complaints slice; not on main yet. */
export const STAFF_COMPLAINTS_PATH = '/complaints';
export const STAFF_INSPECTION_REPORTS_PATH = '/inspection-reports';
export const STAFF_ROAD_BLOCK_CONFIRMATION_PATH = '/road-block-reports/:reportId/confirmation';
export const STAFF_ROAD_BLOCK_REJECTION_PATH = '/road-block-reports/:reportId/rejection';
