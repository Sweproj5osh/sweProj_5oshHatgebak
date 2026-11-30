/**
 * HTTP routes the committee dashboard uses, as the operation files declare them on main (ADR-22; the transport fills
 * each `:name` from the query). Zeyad's slice of the team work plan: the money check, its site drill-down and the
 * audit-log view.
 */
export const COMMITTEE_MONEY_CHECK_PATH = '/money-check';
export const COMMITTEE_SITE_MONEY_CHECK_PATH = '/sites/:siteId/money-check';
export const COMMITTEE_AUDIT_LOG_PATH = '/audit-log';
export const COMMITTEE_AUDIT_VERIFICATION_PATH = '/audit-log/verification';
export const COMMITTEE_OCCUPANCY_PATH = '/sites/:siteId/occupancy';
