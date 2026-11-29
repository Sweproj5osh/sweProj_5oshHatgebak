/**
 * The Driver App's view of sign-in and cars. The real adapter calls the main system over HTTP
 * (`http-driver-auth-api.ts`); tests that need no server use the in-memory stand-in in `src/apps/test-support`.
 *
 * The refusal names are Lino's, copied from `SignInRefusal` and `CarRefusal` in the accounts module's public
 * interface. The app only carries them to the screen; it never decides them (Rule A). The token is an opaque string
 * the server issued: the app stores it and sends it back, and never reads what is inside.
 */
import type { Role } from '../../../server/shared/identifiers';
import type { RequestId } from '../../../server/shared/request-id';

export interface SignInSuccess {
  readonly role?: Role;
  readonly token: string;
}

/**
 * Lino's `SignInRefusal`: "wrong code" also answers an unknown phone, so the screen never reveals who is registered;
 * the last three belong to the committee's second step (task A15) and a driver never sees them, but the app carries
 * whatever word the server chose.
 */
export type SignInRefusal =
  | 'wrong code'
  | 'locked'
  | 'code expired'
  | 'account not live'
  | 'second step required'
  | 'wrong password'
  | 'password not set';
export type SaveCarRefusal = 'invalid plate' | 'not a driver';
/** "not signed in": the server did not accept the token, so the app must show the sign-in screen again. */
export type DriverAuthRefusal = SignInRefusal | SaveCarRefusal | 'not signed in';

export const SIGN_IN_REFUSALS: readonly SignInRefusal[] = [
  'wrong code',
  'locked',
  'code expired',
  'account not live',
  'second step required',
  'wrong password',
  'password not set',
];
export const SAVE_CAR_REFUSALS: readonly SaveCarRefusal[] = ['invalid plate', 'not a driver'];

export function isSignInRefusal(candidate: unknown): candidate is SignInRefusal {
  return typeof candidate === 'string' && (SIGN_IN_REFUSALS as readonly string[]).includes(candidate);
}

export function isSaveCarRefusal(candidate: unknown): candidate is SaveCarRefusal {
  return typeof candidate === 'string' && (SAVE_CAR_REFUSALS as readonly string[]).includes(candidate);
}

/** The server answered and said no. Nothing was changed. */
export class DriverAuthRefusedError extends Error {
  readonly refusal: DriverAuthRefusal;

  constructor(refusal: DriverAuthRefusal) {
    super(refusal);
    this.name = 'DriverAuthRefusedError';
    this.refusal = refusal;
  }
}

export interface DriverAuthApi {
  requestCode(phone: string, requestId: RequestId): Promise<void>;
  signIn(phone: string, code: string, requestId: RequestId, password?: string): Promise<SignInSuccess>;
  /** Saves the plate, then returns the driver's plates exactly as the server stores them. */
  saveCar(plate: string, requestId: RequestId): Promise<readonly string[]>;
  listCars(): Promise<readonly string[]>;
}
