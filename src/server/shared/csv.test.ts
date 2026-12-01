import { describe, expect, it } from 'vitest';
import { toCsv } from './csv';

describe('comma-separated values', () => {
  it('writes the header and one row per record in column order, with CR LF line ends', () => {
    expect(toCsv(['id', 'fee'], [{ fee: 10, id: 'ticket-1' }, { id: 'ticket-2', fee: 0 }])).toBe('id,fee\r\nticket-1,10\r\nticket-2,0\r\n');
  });

  it('quotes a field holding a comma, a quote or a line break, and doubles the quotes inside', () => {
    expect(toCsv(['reason'], [{ reason: 'late, by 2h' }, { reason: 'said "no"' }, { reason: 'two\nlines' }])).toBe(
      'reason\r\n"late, by 2h"\r\n"said ""no"""\r\n"two\nlines"\r\n',
    );
  });

  it('keeps a spreadsheet from running a text that starts like a formula, and leaves a negative number alone', () => {
    expect(toCsv(['reason', 'amount'], [{ reason: '=HYPERLINK("https://x")', amount: -5 }, { reason: '-5 pounds back', amount: 0 }])).toBe(
      "reason,amount\r\n\"'=HYPERLINK(\"\"https://x\"\")\",-5\r\n'-5 pounds back,0\r\n",
    );
  });

  it('writes a missing value as an empty field and a nested value as its JSON text', () => {
    expect(toCsv(['a', 'b', 'c'], [{ a: null, c: { siteId: 'site-1' } }])).toBe('a,b,c\r\n,,"{""siteId"":""site-1""}"\r\n');
  });
});
