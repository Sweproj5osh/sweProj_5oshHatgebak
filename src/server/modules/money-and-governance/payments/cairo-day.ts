/**
 * The Cairo calendar day of a moment, as `YYYY-MM-DD`. An attendant works one shift a day at one site (task A12), so
 * the cash of a shift is the cash ticked on one Cairo day (task C8); the day comes from the server clock, never from
 * a phone (Rule I).
 */
const CAIRO_DAY_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });

const SHIFT_DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

export function cairoDay(moment: Date): string {
  return CAIRO_DAY_FORMAT.format(moment);
}

/** A shift day as a query names it: four digits, a hyphen, two digits, a hyphen, two digits. */
export function isShiftDay(candidate: unknown): candidate is string {
  return typeof candidate === 'string' && SHIFT_DAY_SHAPE.test(candidate);
}
