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

/** Karim's slice of the team work plan (screens 9 to 11): sites, prices and approvals, attendants and tickets. */
export const COMMITTEE_SITES_PATH = '/committee/sites';
export const COMMITTEE_CREATE_DISTRICT_PATH = '/districts';
export const COMMITTEE_CREATE_ZONE_PATH = '/zones';
export const COMMITTEE_CREATE_SITE_PATH = '/sites';
export const COMMITTEE_CAPACITY_CHANGE_PATH = '/sites/:siteId/capacity-changes';
export const COMMITTEE_SPECIAL_EVENT_PATH = '/sites/:siteId/special-events';
export const COMMITTEE_OPENING_HOURS_PATH = '/sites/:siteId/opening-hours';
export const COMMITTEE_PRICE_HISTORY_PATH = '/sites/:siteId/prices';
export const COMMITTEE_APPROVAL_REQUESTS_PATH = '/approval-requests';
export const COMMITTEE_APPROVE_PATH = '/approval-requests/:approvalRequestId/approval';
export const COMMITTEE_REJECT_PATH = '/approval-requests/:approvalRequestId/rejection';
export const COMMITTEE_ATTENDANTS_PATH = '/committee/attendants';
export const COMMITTEE_LICENCE_EXPIRY_PATH = '/licence-expiry-flags';
export const COMMITTEE_WAIVER_PATH = '/tickets/:ticketId/waiver';
export const COMMITTEE_DISPUTES_PATH = '/committee/disputes';
export const COMMITTEE_DISPUTE_DECISION_PATH = '/tickets/:ticketId/dispute-decision';
export const COMMITTEE_WAIVER_REVIEWS_PATH = '/committee/waiver-reviews';

/** Marcelino's slice of the team work plan (ADR-32): complaints and their handling, the staff reports, SR9 and SR11. */
export const COMMITTEE_COMPLAINTS_PATH = '/complaints';
export const COMMITTEE_COMPLAINT_ASSIGNMENT_PATH = '/complaints/:complaintId/assignment';
export const COMMITTEE_COMPLAINT_ESCALATION_PATH = '/complaints/:complaintId/escalation';
export const COMMITTEE_COMPLAINT_DECISION_PATH = '/complaints/:complaintId/decision';
export const COMMITTEE_INSPECTION_REPORTS_PATH = '/inspection-reports';
export const COMMITTEE_ROAD_BLOCK_REPORTS_PATH = '/road-block-reports';
export const COMMITTEE_ROAD_BLOCK_CLEARANCE_PATH = '/road-block-reports/:reportId/clearance';
export const COMMITTEE_MISMATCH_REPORTS_PATH = '/mismatch-reports';
export const COMMITTEE_REFUSED_SCANS_PATH = '/refused-scans';
export const COMMITTEE_SITE_RANKING_PATH = '/site-ranking';
export const COMMITTEE_ATTENDANT_RATING_PATH = '/attendants/:attendantId/rating';
