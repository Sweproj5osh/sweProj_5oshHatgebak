import type { SiteId } from '../../../shared/identifiers';
import { succeed, type Result } from '../../../shared/result';
import type { SiteCodeRefusal, SiteCodes } from './index';
import type { SiteCodeSigner } from './domain/site-code-signer';

/**
 * Issues and checks the signed entry and exit codes printed at each site (task A7). In prototype mode (development
 * only, ADR-34) any typed text counts as the code of the site the action expects, so a presentation needs no printed code.
 */
export class SiteCodesService implements SiteCodes {
  constructor(
    private readonly signer: SiteCodeSigner,
    private readonly acceptAnyCode = false,
  ) {}

  async issueEntryAndExitCodes(siteId: SiteId): Promise<{ entryCode: string; exitCode: string }> {
    return { entryCode: this.signer.sign(siteId, 'entry'), exitCode: this.signer.sign(siteId, 'exit') };
  }

  async verifyEntryCode(code: string, siteId: SiteId): Promise<Result<SiteId, SiteCodeRefusal>> {
    return this.acceptAnyCode ? succeed(siteId) : this.signer.verify(code, siteId, 'entry');
  }

  async verifyExitCode(code: string, siteId: SiteId): Promise<Result<SiteId, SiteCodeRefusal>> {
    return this.acceptAnyCode ? succeed(siteId) : this.signer.verify(code, siteId, 'exit');
  }
}
