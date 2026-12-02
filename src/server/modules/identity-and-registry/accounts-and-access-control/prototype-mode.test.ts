import { describe, expect, it } from 'vitest';
import { createAccountsWorld, NO_SITES, FAKE_TOKEN_ISSUER } from './testing/accounts-world';

/** ADR-34: prototype mode lets any one-time code through and a committee member with no password yet in; nothing more. */
const DRIVER_PHONE = '010 1234 5678';
const CHAIR_PHONE = '+201000000000';
const PASSWORD = 'correct horse battery staple';

describe('ADR-34 prototype mode, sign-in', () => {
  it('signs a driver in with an empty code and with any code, once the phone asked for one', async () => {
    const world = createAccountsWorld(NO_SITES, FAKE_TOKEN_ISSUER, true);
    await world.accounts.signIn.requestSignInCode(DRIVER_PHONE);
    expect((await world.accounts.signIn.signIn(world.database, DRIVER_PHONE, '')).ok).toBe(true);
    await world.accounts.signIn.requestSignInCode(DRIVER_PHONE);
    expect((await world.accounts.signIn.signIn(world.database, DRIVER_PHONE, 'not the code')).ok).toBe(true);
  });

  it('still refuses a phone that never asked for a code', async () => {
    const world = createAccountsWorld(NO_SITES, FAKE_TOKEN_ISSUER, true);
    expect(await world.accounts.signIn.signIn(world.database, DRIVER_PHONE, '')).toEqual({ ok: false, error: 'wrong code' });
  });

  it('signs a Chair with no password yet in without one, and checks a password once one is set', async () => {
    const world = createAccountsWorld(NO_SITES, FAKE_TOKEN_ISSUER, true);
    const chair = await world.accounts.bootstrapChair(CHAIR_PHONE, 'The Chair');
    if (!chair.ok) throw new Error(chair.error);
    await world.accounts.signIn.requestSignInCode(CHAIR_PHONE);
    expect((await world.accounts.signIn.signInWithSecondStep(world.database, CHAIR_PHONE, '', '')).ok).toBe(true);

    await world.accounts.signIn.setCommitteePassword(chair.value, chair.value, PASSWORD);
    await world.accounts.signIn.requestSignInCode(CHAIR_PHONE);
    expect(await world.accounts.signIn.signInWithSecondStep(world.database, CHAIR_PHONE, '', 'a wrong password')).toEqual({ ok: false, error: 'wrong password' });
    expect((await world.accounts.signIn.signInWithSecondStep(world.database, CHAIR_PHONE, '', PASSWORD)).ok).toBe(true);
  });

  it('refuses an empty code and a Chair with no password when prototype mode is off', async () => {
    const world = createAccountsWorld();
    await world.accounts.signIn.requestSignInCode(DRIVER_PHONE);
    expect(await world.accounts.signIn.signIn(world.database, DRIVER_PHONE, '')).toEqual({ ok: false, error: 'wrong code' });
    const chair = await world.accounts.bootstrapChair(CHAIR_PHONE, 'The Chair');
    if (!chair.ok) throw new Error(chair.error);
    await world.accounts.signIn.requestSignInCode(CHAIR_PHONE);
    const code = world.codeSender.lastCodeSentTo(CHAIR_PHONE) ?? '';
    expect(await world.accounts.signIn.signInWithSecondStep(world.database, CHAIR_PHONE, code, '')).toEqual({ ok: false, error: 'second step required' });
  });
});
