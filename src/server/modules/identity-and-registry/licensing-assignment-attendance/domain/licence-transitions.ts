import type { LicenceState } from '../index';

/**
 * The only moves an approved request may order (task A11): a valid licence may be suspended or revoked, a suspended
 * one revoked. Revocation is final: a reinstate request issues a new licence instead (task C19), so revoked → valid is
 * not a move here. Nothing lifts a suspension (suspended → valid); that is an open question for the team.
 */
const PERMITTED_MOVES: Readonly<Record<LicenceState, readonly LicenceState[]>> = {
  valid: ['suspended', 'revoked'],
  suspended: ['revoked'],
  revoked: [],
};

export function isPermittedMove(from: LicenceState, to: LicenceState): boolean {
  return PERMITTED_MOVES[from].includes(to);
}
