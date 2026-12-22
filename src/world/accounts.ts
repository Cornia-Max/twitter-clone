import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { accountsState } from './accounts-state';
import { deliverEmail, receiveSms } from './comms';
import { getPlayer } from './player';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    'account.created': SimAccount;
    'account.signedIn': SimAccount;
    'account.signedOut': SimAccount;
  }
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'accounts.code': { service: string; label: string; channel: 'sms' | 'email'; code: string };
  }
}

export { accountsState };

export const accountsOf = (service: string): SimAccount[] =>
  Object.values(accountsState.get().accounts).filter((a) => a.service === service);

export function currentAccount(service: string): SimAccount | null {
  const { accounts, current } = accountsState.get();
  return accounts[current[service] ?? ''] ?? null;
}

export const useAccount = (service: string): SimAccount | null =>
  accountsState.use(({ accounts, current }) => ({ account: accounts[current[service] ?? ''] ?? null }))
    .account;

/** Passwords exist only as salted hashes, only in this browser. */
export async function hashPassword(password: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createAccount(input: {
  service: string;
  displayName: string;
  username?: string;
  email?: string;
  phone?: string;
  avatarUrl?: string;
  password?: string;
  via?: SimAccount['via'];
  twoFactor?: boolean;
  data?: Record<string, unknown>;
}): Promise<SimAccount> {
  const { password, ...rest } = input;
  const id = newId('acc');
  const account: SimAccount = {
    via: password ? 'password' : 'system',
    twoFactor: false,
    ...rest,
    id,
    createdAt: clock.now(),
    passwordHash: password ? await hashPassword(password, id) : undefined
  };
  accountsState.set((s) => {
    s.accounts[id] = account;
    s.current[account.service] = id;
  });
  bus.emit('account.created', account);
  return account;
}

export function updateAccount(id: Id, patch: Partial<Omit<SimAccount, 'id' | 'service'>>): void {
  accountsState.set((s) => {
    if (s.accounts[id]) Object.assign(s.accounts[id], patch);
  });
}

/** Signs in with email, username or phone plus password. */
export async function signIn(
  service: string,
  identifier: string,
  password: string
): Promise<{ ok: true; account: SimAccount } | { ok: false; error: 'unknown' | 'password' }> {
  const wanted = identifier.trim().toLowerCase().replace(/^@/, '');
  const digits = wanted.replace(/\D/g, '');
  const account = accountsOf(service).find(
    (a) =>
      [a.email, a.username, a.email?.split('@')[0]].some((v) => v?.toLowerCase() === wanted) ||
      (digits.length >= 10 && a.phone?.replace(/\D/g, '').endsWith(digits.slice(-10)))
  );
  if (!account) return { ok: false, error: 'unknown' };
  if (account.passwordHash && account.passwordHash !== (await hashPassword(password, account.id)))
    return { ok: false, error: 'password' };
  switchAccount(account.id);
  return { ok: true, account };
}

export function switchAccount(id: Id): void {
  const account = accountsState.get().accounts[id];
  if (!account) return;
  accountsState.set((s) => void (s.current[account.service] = id));
  bus.emit('account.signedIn', account);
}

export function signOut(service: string): void {
  const account = currentAccount(service);
  accountsState.set((s) => void delete s.current[service]);
  if (account) bus.emit('account.signedOut', account);
}

/* ------------------------------------------------ verification codes ---------------------------------------------- */

const codes = createSlice('codes', () => ({
  byService: {} as Record<string, { code: string; expiresAt: Ms; attempts: number }>
}));

/** Texts or emails a one-time code; it lands a few seconds later in Messages or Gmail, like the real thing. */
export function sendCode(
  service: string,
  options: { label: string; channel?: 'sms' | 'email'; digits?: number }
): void {
  const { label, channel = 'sms', digits = 6 } = options;
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0])
    .padStart(10, '0')
    .slice(-digits);
  codes.set((s) => void (s.byService[service] = { code, expiresAt: clock.now() + 10 * MINUTE, attempts: 0 }));
  schedule('accounts.code', { service, label, channel, code }, { in: 2.5 * SECOND, key: `code:${service}` });
}

export function checkCode(service: string, attempt: string): 'ok' | 'wrong' | 'expired' {
  const issued = codes.get().byService[service];
  if (!issued || issued.expiresAt < clock.now() || issued.attempts >= 5) return 'expired';
  if (issued.code !== attempt.replace(/\D/g, '')) {
    codes.set((s) => void s.byService[service].attempts++);
    return 'wrong';
  }
  codes.set((s) => void delete s.byService[service]);
  return 'ok';
}

const SENDERS: Record<string, string> = {
  google: '22000',
  x: '40404',
  discord: '222-73',
  paypal: '729725',
  amazon: '262966',
  stripe: '828-27'
};

onTask('accounts.code', ({ service, label, channel, code }) => {
  const shown = service === 'google' ? `G-${code}` : code;
  if (channel === 'sms' && getPlayer())
    receiveSms({
      thread: SENDERS[service] ?? '78836',
      threadName: SENDERS[service] ?? '78836',
      body: `${shown} is your ${label} verification code. Don't share it with anyone.`
    });
  else
    deliverEmail({
      from: { name: label, email: `no-reply@${service.replace(/[^a-z0-9]/g, '')}.com` },
      brand: service,
      subject: `${shown} is your ${label} verification code`,
      text: `Enter this code to continue:\n\n${shown}\n\nIt expires in 10 minutes. If you did not request it, you can ignore this email.`,
      category: 'updates'
    });
});
