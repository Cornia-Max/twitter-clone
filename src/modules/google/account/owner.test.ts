import { beforeEach, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { accountsState, createAccount, currentAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { signOutOfGoogle, startAccounts } from './engine';
import type { Email } from '@/contracts/comms';

const open = (path: string, asked = true): void => bus.emit('os.appOpened', { appId: 'gmail', path, asked });
let ids: string[];

beforeEach(async () => {
  accountsState.set((s) => {
    s.accounts = {};
    s.current = {};
  });
  const make = (name: string): ReturnType<typeof createAccount> =>
    createAccount({ service: 'google', displayName: name, email: `${name}@gmail.com` });
  ids = [(await make('first')).id, (await make('second')).id];
  mail.set((s) => {
    s.items = ids.map(
      (accountId, i) => ({ id: `m${i}`, threadId: `t${i}`, accountId, folder: 'inbox' }) as Email
    );
  });
  const stops = startAccounts();
  return () => stops.forEach((stop) => stop());
});

it('changes to the account whose mail a notification points to', () => {
  expect(currentAccount('google')?.id).toBe(ids[1]);
  open('/thread/t0');
  expect(currentAccount('google')?.id).toBe(ids[0]);
  open('/thread/unknown');
  open('/');
  expect(currentAccount('google')?.id).toBe(ids[0]);
});

it('stays when Gmail is only opened again, or the other account is signed out', () => {
  open('/thread/t0', false);
  expect(currentAccount('google')?.id).toBe(ids[1]);
  signOutOfGoogle(ids[0]);
  open('/thread/t0');
  expect(currentAccount('google')?.id).toBe(ids[1]);
});
