/**
 * HTTP routes the inspector's priority list uses, as the operation files declare them on main (ADR-22; the transport
 * fills each `:name` from the query). Zeyad's slice of the team work plan.
 */
export const INSPECTOR_OFF_SITE_FLAGS_PATH = '/off-site-flags';
export const INSPECTOR_FAR_AWAY_SCAN_FLAGS_PATH = '/far-away-scan-flags';
export const INSPECTOR_LICENCE_EXPIRY_FLAGS_PATH = '/licence-expiry-flags';
export const INSPECTOR_PLATE_PATH = '/cars/:carRef/plate';
