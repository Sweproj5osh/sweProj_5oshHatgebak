import { describe, expect, it } from 'vitest';
import { SiteCodeSigner } from './domain/site-code-signer';
import { SiteCodesService } from './site-codes-service';

const TEST_SITE_CODE_SECRET = 'site-code-secret-for-tests';

/** ADR-34: in prototype mode any typed text is the expected site's code; off, a typed text is still forged. */
describe('ADR-34 prototype mode, site codes', () => {
  it('accepts any typed text, the empty one too, as the expected site\'s entry and exit code', async () => {
    const codes = new SiteCodesService(new SiteCodeSigner(TEST_SITE_CODE_SECRET), true);
    expect(await codes.verifyEntryCode('anything at all', 'site-1')).toEqual({ ok: true, value: 'site-1' });
    expect(await codes.verifyExitCode('', 'site-1')).toEqual({ ok: true, value: 'site-1' });
  });

  it('refuses a typed text as forged when prototype mode is off', async () => {
    const codes = new SiteCodesService(new SiteCodeSigner(TEST_SITE_CODE_SECRET));
    expect(await codes.verifyEntryCode('anything at all', 'site-1')).toEqual({ ok: false, error: 'forged' });
    expect(await codes.verifyExitCode('', 'site-1')).toEqual({ ok: false, error: 'forged' });
  });
});
