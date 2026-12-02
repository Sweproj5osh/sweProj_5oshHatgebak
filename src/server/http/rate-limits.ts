import type { RateLimit, RateLimiter } from '../shared/rate-limiter';

const TEN_MINUTES = 10 * 60 * 1000;

/** Public operations (ADR-15): a phone, or whatever body field the operation names, may try five times in ten minutes. */
export const PUBLIC_ATTEMPTS_PER_KEY: RateLimit = { maximumAttempts: 5, windowMilliseconds: TEN_MINUTES };

/** Public operations (ADR-15): one client address may try thirty times in ten minutes, whatever the phones. */
export const PUBLIC_ATTEMPTS_PER_ADDRESS: RateLimit = { maximumAttempts: 30, windowMilliseconds: TEN_MINUTES };

const ONE_MINUTE = 60 * 1000;

/** Telemetry (P7): one reading per person per minute keeps a flood of measurements off the server. */
export const TELEMETRY_READINGS_PER_PERSON: RateLimit = { maximumAttempts: 1, windowMilliseconds: ONE_MINUTE };

export const TOO_MANY_ATTEMPTS = 'too many attempts; wait a few minutes and try again';

/** Every key the public operations count attempts under starts with this. */
export const PUBLIC_ATTEMPTS_KEY_PREFIX = 'public/';

/**
 * Prototype mode, development only (ADR-34): a presenter signs in again and again from one simulator, so the public
 * operations' limits are lifted; every other limit (the telemetry one) still counts.
 */
export function withoutPublicLimits(limiter: RateLimiter): RateLimiter {
  return {
    attempt: (key, limit) => (key.startsWith(PUBLIC_ATTEMPTS_KEY_PREFIX) ? Promise.resolve('admitted') : limiter.attempt(key, limit)),
  };
}
