import { CAIRO_TIME_ZONE, cairoCalendarMonth, type CalendarMonth } from '../../parking-and-prices/ticketing/index';

/** One calendar month of the committee, in Cairo time: from local midnight on its first day (inclusive) to the next month's (exclusive). */
export interface MonthPeriod extends CalendarMonth {
  readonly from: Date;
  readonly to: Date;
}

const MONTH_TEXT = /^(\d{4})-(\d{2})$/;

/** `YYYY-MM` as the committee writes it, or the current Cairo month when nothing is written; undefined for nonsense. */
export function monthPeriodFrom(text: string | undefined, now: Date): MonthPeriod | undefined {
  if (text === undefined) {
    const current = cairoCalendarMonth(now);
    return cairoMonthPeriod(current.year, current.month);
  }
  const match = MONTH_TEXT.exec(text);
  if (match === null) {
    return undefined;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? cairoMonthPeriod(year, month) : undefined;
}

export function cairoMonthPeriod(year: number, month: number): MonthPeriod {
  return { year, month, from: cairoLocalMidnight(year, month, 1), to: cairoLocalMidnight(year, month + 1, 1) };
}

export function monthText(period: CalendarMonth): string {
  return `${period.year}-${String(period.month).padStart(2, '0')}`;
}

const wallClockInCairo = new Intl.DateTimeFormat('en-US', {
  timeZone: CAIRO_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/**
 * The instant of local midnight in Cairo on the given day. The wall clock there is UTC plus two or three hours
 * depending on the season, so the offset is read from the calendar twice: once at a guess, once at the answer.
 */
function cairoLocalMidnight(year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month - 1, day);
  const firstPass = guess - cairoOffsetMilliseconds(new Date(guess));
  return new Date(guess - cairoOffsetMilliseconds(new Date(firstPass)));
}

function cairoOffsetMilliseconds(instant: Date): number {
  const parts = Object.fromEntries(wallClockInCairo.formatToParts(instant).map((part) => [part.type, Number(part.value)]));
  const wallClockAsUtc = Date.UTC(parts['year'] ?? 0, (parts['month'] ?? 1) - 1, parts['day'] ?? 1, parts['hour'] ?? 0, parts['minute'] ?? 0, parts['second'] ?? 0);
  return wallClockAsUtc - instant.getTime();
}
