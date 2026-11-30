/**
 * Comma-separated values as RFC 4180 writes them: one header row of column names, one row per record in the order the
 * columns are given, fields quoted when they hold a comma, a quote or a line break, lines ended with CR LF. A value
 * that is an object or a list is written as its JSON text, so a reader never loses a nested field.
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
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

function quoteIfNeeded(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
