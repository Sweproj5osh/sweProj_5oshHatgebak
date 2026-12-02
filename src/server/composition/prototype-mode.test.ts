import { describe, expect, it } from 'vitest';
import { prototypeMode } from './prototype-mode';

/** ADR-34: the switch is off unless set, and a hosted or production server refuses it at start-up. */
describe('ADR-34 the prototype-mode switch', () => {
  it('is off when absent, empty or false, and on when true', () => {
    expect(prototypeMode({})).toBe(false);
    expect(prototypeMode({ PROTOTYPE_MODE: '' })).toBe(false);
    expect(prototypeMode({ PROTOTYPE_MODE: 'false' })).toBe(false);
    expect(prototypeMode({ PROTOTYPE_MODE: 'true' })).toBe(true);
  });

  it('refuses any other value', () => {
    expect(() => prototypeMode({ PROTOTYPE_MODE: 'yes' })).toThrow('must be "true" or "false"');
  });

  it('refuses to start in prototype mode behind a host edge or with NODE_ENV=production', () => {
    expect(() => prototypeMode({ PROTOTYPE_MODE: 'true', TLS_ENDS_AT_HOST_EDGE: 'true' })).toThrow('development only');
    expect(() => prototypeMode({ PROTOTYPE_MODE: 'true', NODE_ENV: 'production' })).toThrow('development only');
  });
});
