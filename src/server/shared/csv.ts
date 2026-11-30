/**
 * Comma-separated values as RFC 4180 writes them: one header row of column names, one row per record in the order the
 * columns are given, fields quoted when they hold a comma, a quote or a line break, lines ended with CR LF. A value
 * that is an object or a list is written as its JSON text, so a reader never loses a nested field. A text that starts
 * with a formula character (=, +, -, @, tab, carriage return) is prefixed with an apostrophe, so a spreadsheet opening
 * the file shows it instead of running it; a number is never prefixed.
 */
export function toCsv(columns: readonly string[], records: readonly object[]): string {
  const lines = [columns.map(quoteIfNeeded), ...records.map((record) => columns.map((column) => quoteIfNeeded(cellText(fieldOf(record, column)))))];
  return lines.map((fields) => fields.join(',')).join('\r\n') + '\r\n';
}

function fieldOf(record: object, column: string): unknown {
  return (record as Readonly<Record<string, unknown>>)[column];
}

function cellText(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return neutralizeFormula(typeof value === 'object' ? JSON.stringify(value) : String(value));
}

const FORMULA_START = /^[=+\-@\t\r]/;

function neutralizeFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function quoteIfNeeded(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
