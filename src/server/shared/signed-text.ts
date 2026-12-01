import { createHmac, timingSafeEqual } from 'node:crypto';

/** The HMAC-SHA256 of the text under the secret, as base64url, for a code whose every character is covered. */
export function signatureOf(secret: string, text: string): string {
  return createHmac('sha256', secret).update(text).digest('base64url');
}

/** Constant-time comparison, so a timing difference never reveals how much of a presented signature was right. */
export function sameSignature(provided: string, expected: string): boolean {
  const providedBytes = Buffer.from(provided, 'utf8');
  const expectedBytes = Buffer.from(expected, 'utf8');
  return providedBytes.length === expectedBytes.length && timingSafeEqual(providedBytes, expectedBytes);
}
