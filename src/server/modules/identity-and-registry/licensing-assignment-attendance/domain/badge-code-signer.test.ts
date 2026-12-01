import { describe, expect, it } from 'vitest';
import { BadgeCodeSigner } from './badge-code-signer';

const SECRET = 'badge-secret-long-enough-for-tests';

describe('BadgeCodeSigner', () => {
  it('signs an attendant id into a code that verifies back to the same id', () => {
    const signer = new BadgeCodeSigner(SECRET);
    const code = signer.sign('attendant-1');
    expect(code.startsWith('SAYESB1.')).toBe(true);
    expect(signer.verify(code)).toEqual({ ok: true, value: 'attendant-1' });
  });

  it('calls a code forged when any character changed, when another secret signed it, or when it is not a badge at all', () => {
    const signer = new BadgeCodeSigner(SECRET);
    const code = signer.sign('attendant-1');
    expect(signer.verify(code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A'))).toEqual({ ok: false, error: 'forged' });
    expect(signer.verify(new BadgeCodeSigner('another-secret-long-enough').sign('attendant-1'))).toEqual({ ok: false, error: 'forged' });
    expect(signer.verify('SAYES1.entry.c2l0ZS0x.signature')).toEqual({ ok: false, error: 'forged' });
    expect(signer.verify('')).toEqual({ ok: false, error: 'forged' });
  });

  it('refuses a short secret', () => {
    expect(() => new BadgeCodeSigner('short')).toThrow('at least 16 characters');
  });
});
