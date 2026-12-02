import { describe, expect, it } from 'vitest';
import type { RateLimiter } from '../shared/rate-limiter';
import { PUBLIC_ATTEMPTS_KEY_PREFIX, PUBLIC_ATTEMPTS_PER_KEY, TELEMETRY_READINGS_PER_PERSON, withoutPublicLimits } from './rate-limits';

/** ADR-34: prototype mode lifts the public operations' limits and keeps every other one. */
describe('ADR-34 prototype mode, rate limits', () => {
  const alwaysOver: RateLimiter = { attempt: async () => 'over limit' };

  it('admits every public attempt, whatever the limiter underneath says', async () => {
    const lifted = withoutPublicLimits(alwaysOver);
    expect(await lifted.attempt(`${PUBLIC_ATTEMPTS_KEY_PREFIX}phone/+201000000001`, PUBLIC_ATTEMPTS_PER_KEY)).toBe('admitted');
    expect(await lifted.attempt(`${PUBLIC_ATTEMPTS_KEY_PREFIX}address/127.0.0.1`, PUBLIC_ATTEMPTS_PER_KEY)).toBe('admitted');
  });

  it('still asks the limiter for any other key', async () => {
    expect(await withoutPublicLimits(alwaysOver).attempt('telemetry/person-1', TELEMETRY_READINGS_PER_PERSON)).toBe('over limit');
  });
});
