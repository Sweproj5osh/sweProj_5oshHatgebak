import type { PersonId } from '../../../../shared/identifiers';
import { fail, succeed, type Result } from '../../../../shared/result';
import { sameSignature, signatureOf } from '../../../../shared/signed-text';

/**
 * The text in the QR code on an attendant's badge (FR2.7): "SAYESB1" . base64url(attendant id) . base64url(HMAC-SHA256
 * of the first two parts), signed with the same secret as the site codes, so a badge printed by anyone else is "forged".
 * The badge names the attendant only; what the driver sees (licence state, site, zone, name) is read live at the scan.
 */
const BADGE_PREFIX = 'SAYESB1';
const SEPARATOR = '.';
const PART_COUNT = 3;
const MINIMUM_SECRET_LENGTH = 16;

export class BadgeCodeSigner {
  constructor(private readonly secret: string) {
    if (secret.length < MINIMUM_SECRET_LENGTH) {
      throw new Error(`The badge-code secret must be at least ${MINIMUM_SECRET_LENGTH} characters long`);
    }
  }

  sign(attendantId: PersonId): string {
    const signedPart = [BADGE_PREFIX, Buffer.from(attendantId, 'utf8').toString('base64url')].join(SEPARATOR);
    return `${signedPart}${SEPARATOR}${signatureOf(this.secret, signedPart)}`;
  }

  verify(code: string): Result<PersonId, 'forged'> {
    const parts = code.split(SEPARATOR);
    const [prefix, encodedAttendantId, providedSignature] = parts;
    if (parts.length !== PART_COUNT || prefix !== BADGE_PREFIX || encodedAttendantId === undefined || providedSignature === undefined) {
      return fail('forged');
    }
    const signedPart = [prefix, encodedAttendantId].join(SEPARATOR);
    if (!sameSignature(providedSignature, signatureOf(this.secret, signedPart))) {
      return fail('forged');
    }
    return succeed(Buffer.from(encodedAttendantId, 'base64url').toString('utf8'));
  }
}
