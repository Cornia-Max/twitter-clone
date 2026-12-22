import { beforeEach, describe, expect, it } from 'vitest';
import { accountsState, createAccount, restrictAccount, setPassword, signIn, signOut } from './accounts';
import { deliverEmail, mail, playerEmail } from './comms';

const letter = () =>
  deliverEmail({
    from: { name: 'Court', email: 'clerk@court.example' },
    subject: 'Summons',
    text: 'Appear.'
  });

beforeEach(() => {
  accountsState.reset();
  mail.reset();
});

describe('the mailbox', () => {
  it('receives while the player is signed out of Google', async () => {
    expect(letter()).toBeNull();
    await createAccount({ service: 'google', displayName: 'Ada', email: 'ada@gmail.com' });
    signOut('google');
    expect(letter()?.to).toEqual([{ name: 'Ada', email: 'ada@gmail.com' }]);
    expect(mail.get().items).toHaveLength(1);
  });

  it('is the one the account was made with when there are two', async () => {
    await createAccount({ service: 'google', displayName: 'Ada', email: 'ada@gmail.com' });
    const x = await createAccount({ service: 'x', displayName: 'Ada', email: 'ada@gmail.com' });
    await createAccount({ service: 'google', displayName: 'Ada Work', email: 'work@gmail.com' });
    expect(playerEmail()?.email).toBe('work@gmail.com');
    restrictAccount(x.id, { kind: 'suspended', reason: 'Spam.', label: 'X' });
    expect(mail.get().items[0].to[0].email).toBe('ada@gmail.com');
  });
});

it('lets nobody in with a password when the account has none', async () => {
  const { id } = await createAccount({
    service: 'x',
    displayName: 'Ada',
    username: 'ada',
    via: 'google'
  });
  await createAccount({ service: 'x', displayName: 'Bob', username: 'bob', password: 'right' });
  signOut('x');
  expect(await signIn('x', 'ada', 'whatever')).toEqual({ ok: false, error: 'password' });
  expect(await signIn('x', 'bob', 'wrong')).toEqual({ ok: false, error: 'password' });
  expect(await signIn('x', 'bob', 'right')).toMatchObject({ ok: true });
  await setPassword(id, 'chosen later');
  expect(await signIn('x', 'ada', 'chosen later')).toMatchObject({ ok: true });
});
