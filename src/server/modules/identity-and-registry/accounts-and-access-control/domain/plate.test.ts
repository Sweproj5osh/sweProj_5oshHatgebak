import { describe, expect, it } from 'vitest';
import { normalisePlate } from './person';

describe('normalisePlate', () => {
  it('keeps a Latin plate in capitals without spaces or hyphens', () => {
    expect(normalisePlate('abc 123')).toEqual({ ok: true, value: 'ABC123' });
    expect(normalisePlate('ABC-123')).toEqual({ ok: true, value: 'ABC123' });
  });

  it('accepts an Egyptian plate typed in Arabic, with Eastern Arabic digits made Western and every alef bare', () => {
    expect(normalisePlate('ب ج د ١٢٣')).toEqual({ ok: true, value: 'بجد123' });
    expect(normalisePlate('١٢٣ ب ج د')).toEqual({ ok: true, value: '123بجد' });
    expect(normalisePlate('أ ب ٧')).toEqual({ ok: true, value: 'اب7' });
    expect(normalisePlate('بجد123')).toEqual({ ok: true, value: 'بجد123' });
  });

  it('refuses an empty plate, a plate over ten characters, mixed scripts and other symbols', () => {
    expect(normalisePlate('')).toEqual({ ok: false, error: 'invalid plate' });
    expect(normalisePlate('ABCDEFGHIJK')).toEqual({ ok: false, error: 'invalid plate' });
    expect(normalisePlate('AB ج 12')).toEqual({ ok: false, error: 'invalid plate' });
    expect(normalisePlate('ب.ج.د')).toEqual({ ok: false, error: 'invalid plate' });
  });
});
