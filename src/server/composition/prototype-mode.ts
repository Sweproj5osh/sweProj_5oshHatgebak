import { tlsEndsAtHostEdge } from '../http/server';

export const PROTOTYPE_MODE_VARIABLE = 'PROTOTYPE_MODE';

/**
 * Prototype mode (ADR-34), for development and presentations only: any one-time code passes (the empty one too), a
 * committee member with no password yet signs in without one, any typed entry, exit or site code counts as the code of
 * the site the action expects, and a web page on this computer may call the server from its own port.
 * `PROTOTYPE_MODE=true` turns it on; absent or `false`, it is off.
 *
 * Where the server is hosted (behind a host edge that ends HTTPS, ADR-31) or with `NODE_ENV=production`, the switch is
 * refused and the server does not start, so a deployed server can never run in prototype mode.
 */
export function prototypeMode(environment: NodeJS.ProcessEnv): boolean {
  const value = environment[PROTOTYPE_MODE_VARIABLE];
  if (value === undefined || value === '' || value === 'false') {
    return false;
  }
  if (value !== 'true') {
    throw new Error(`${PROTOTYPE_MODE_VARIABLE} must be "true" or "false", not "${value}"`);
  }
  if (environment['NODE_ENV'] === 'production' || tlsEndsAtHostEdge(environment)) {
    throw new Error(`${PROTOTYPE_MODE_VARIABLE}=true is for development only and refused on a hosted or production server: remove it`);
  }
  return true;
}
