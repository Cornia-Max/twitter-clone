import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import {
  hashPassword,
  updateAccount,
  accountsState,
  signOut as leave,
  createAccount,
  switchAccount
} from '@/world/accounts';
import { mail } from '@/world/comms';
import { getPlayer } from '@/world/player';
import { receive } from '../engine/receive';
import { currentGoogle, google, GOOGLE, googleAccounts, recordEvent } from '../engine/state';
import { digitsOf } from './names';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { WorldEvents } from '@/kernel/bus';

export interface GoogleProfile {
  firstName?: string;
  lastName?: string;
  nickname?: string;
  birthday?: string;
  gender?: string;
  recoveryEmail?: string;
  passwordChangedAt?: number;
  removed?: boolean;
  organisation?: string;
  workspaceId?: Id;
  /** The account belongs to a company the player runs (src/world/inname). */
  companyId?: Id;
  /** Its IT chose the password. Google asks for another one at the first sign-in. */
  firstPassword?: boolean;
}
export const profileOf = (account: SimAccount): GoogleProfile => (account.data ?? {}) as GoogleProfile;
export const setProfile = (id: Id, patch: GoogleProfile): void =>
  updateAccount(id, { data: { ...accountsState.get().accounts[id]?.data, ...patch } });

export const DEVICE = 'Pixel 10';

export function findGoogleAccount(identifier: string): SimAccount | undefined {
  const wanted = identifier.trim().toLowerCase();
  const full = wanted.includes('@') ? wanted : `${wanted}@gmail.com`;
  const key = (email: string): string =>
    email.endsWith('@gmail.com') ? email.replace(/\./g, '').replace('@gmailcom', '@') : email;
  const byEmail = googleAccounts().find(({ email }) => email && key(email.toLowerCase()) === key(full));
  if (byEmail) return byEmail;
  const digits = digitsOf(wanted);
  return digits.length === 10 && /^[\d\s()+-]+$/.test(wanted)
    ? googleAccounts().find(({ phone }) => phone && digitsOf(phone) === digits)
    : undefined;
}

export const passwordMatches = async (account: SimAccount, password: string): Promise<boolean> =>
  !account.passwordHash || account.passwordHash === (await hashPassword(password, account.id));

export async function changePassword(account: SimAccount, password: string): Promise<void> {
  updateAccount(account.id, { passwordHash: await hashPassword(password, account.id) });
  setProfile(account.id, { passwordChangedAt: clock.now(), firstPassword: false });
  recordEvent(account.id, 'Password changed', clock.now());
  securityMail(
    account,
    'Your password was changed',
    `The password for your Google Account ${account.email} was changed. If you didn\u2019t change it, you should recover your account.`
  );
}

export function securityMail(account: SimAccount, title: string, text: string): void {
  if (!account.email) return;
  const letter = `${title}\n${account.email}\n\n${text}\n\nCheck activity\nhttps://myaccount.google.com/notifications\n\nYou can also see security activity at\nhttps://myaccount.google.com/notifications`;
  receive({
    from: { name: 'Google', email: 'no-reply@accounts.google.com' },
    brand: 'google',
    to: { name: account.displayName, email: account.email },
    subject: 'Security alert',
    text: letter,
    html: `<div style="font-family:Roboto,Helvetica,Arial,sans-serif;max-width:516px;margin:0 auto;border:1px solid #dadce0;border-radius:8px;padding:40px 20px;text-align:center;background:#ffffff"><div style="font-size:24px;letter-spacing:-1px"><span style="color:#4285f4">G</span><span style="color:#ea4335">o</span><span style="color:#fbbc05">o</span><span style="color:#4285f4">g</span><span style="color:#34a853">l</span><span style="color:#ea4335">e</span></div><div style="font-size:24px;line-height:32px;color:rgba(0,0,0,.87);padding:16px 0 12px">${title}</div><div style="display:inline-block;border:1px solid #dadce0;border-radius:16px;padding:5px 12px;font-size:13px;color:rgba(0,0,0,.75)">${account.email}</div><div style="border-top:1px solid #e8eaed;margin-top:20px;padding-top:20px;font-size:14px;line-height:20px;color:rgba(0,0,0,.87);text-align:left">${text}</div><div style="padding-top:28px"><a href="https://myaccount.google.com/notifications" style="display:inline-block;background:#4184f3;color:#ffffff;text-decoration:none;border-radius:5px;padding:10px 24px;font-size:14px">Check activity</a></div><div style="padding-top:20px;font-size:12px;line-height:16px;color:#5f6368">You can also see security activity at<br>https://myaccount.google.com/notifications</div></div>`,
    category: 'updates',
    important: true
  });
}

export async function openGoogleAccount(input: {
  firstName: string;
  lastName: string;
  birthday: string;
  gender: string;
  username: string;
  password: string;
  phone: string;
  recoveryEmail?: string;
}): Promise<SimAccount> {
  const { firstName, lastName, birthday, gender, recoveryEmail } = input;
  const account = await createAccount({
    service: GOOGLE,
    displayName: `${firstName} ${lastName}`.trim(),
    username: input.username,
    email: `${input.username}@gmail.com`,
    phone: input.phone,
    password: input.password,
    avatarUrl: getPlayer()?.avatarUrl,
    data: { firstName, lastName, birthday, gender, recoveryEmail } satisfies GoogleProfile
  });
  recordEvent(account.id, 'Google Account created', clock.now());
  receive({
    from: { name: 'Google Community Team', email: 'googlecommunityteam-noreply@google.com' },
    brand: 'google',
    to: { name: account.displayName, email: account.email! },
    subject: `${firstName}, finish setting up your new Google Account`,
    text: `Hi ${firstName},\n\nWelcome to Google. Your new account comes with access to Google products, apps, and services.\n\nHere are a few tips to get you started.\n\nGet the most out of your Google Account: tell us a little more about yourself and review your settings.\nhttps://myaccount.google.com\n\nStay in the know with the Google app, and find out more about what you can do with Google.\n\nThe Google Community Team\n\nReplies to this email aren\u2019t monitored. If you have a question about your new account, the Help Center likely has the answer you\u2019re looking for.`,
    category: 'updates'
  });
  return account;
}

/** The last step of every sign-in, after the password and the second step. */
export function enter(account: SimAccount, options: { trust?: boolean } = {}): void {
  setProfile(account.id, { removed: false });
  if (options.trust) google.set((s) => void (s.trusted.includes(account.id) || s.trusted.push(account.id)));
  switchAccount(account.id);
  recordEvent(account.id, `New sign-in on ${DEVICE}`, clock.now());
  // A mailbox at another provider is no Google Account.
  if (account.data?.provider) return;
  securityMail(
    account,
    `A new sign-in on ${DEVICE}`,
    `We noticed a new sign-in to your Google Account on a ${DEVICE} device. If this was you, you don\u2019t need to do anything. If not, we\u2019ll help you secure your account.`
  );
}
export const needsSecondStep = (account: SimAccount): boolean =>
  account.twoFactor && !google.get().trusted.includes(account.id);

/** Accounts on this phone; the one in use first. Signed-out ones stay in the chooser, as in reality. */
export const isSignedIn = (account: SimAccount): boolean =>
  currentGoogle()?.id === account.id || !google.get().signedOut.includes(account.id);

export function signOutOfGoogle(id: Id): void {
  google.set((s) => void (s.signedOut.includes(id) || s.signedOut.push(id)));
  if (currentGoogle()?.id !== id) return;
  const next = googleAccounts().find(
    (a) => a.id !== id && !profileOf(a).removed && !google.get().signedOut.includes(a.id)
  );
  leave(GOOGLE);
  if (next) switchAccount(next.id);
}
export function removeFromPhone(id: Id): void {
  signOutOfGoogle(id);
  setProfile(id, { removed: true });
}

/** Whose mail a link or notification points to: Gmail then changes to that account, as the real one does. */
function changeToOwner({ appId, path, asked }: WorldEvents['os.appOpened']): void {
  const id = asked && appId === 'gmail' && /^\/thread\/([^/?]+)/.exec(path)?.[1];
  const item = id && mail.get().items.find((m) => m.threadId === id && m.accountId);
  const owner = item && googleAccounts().find((account) => account.id === item.accountId);
  if (!owner || owner.id === currentGoogle()?.id || !isSignedIn(owner) || profileOf(owner).removed) return;
  switchAccount(owner.id);
}

export const startAccounts = (): Unsubscribe[] => [
  bus.on('os.appOpened', changeToOwner),
  bus.on('account.signedOut', ({ id, service }) => {
    if (service === GOOGLE) google.set((s) => void (s.signedOut.includes(id) || s.signedOut.push(id)));
  }),
  bus.on('account.signedIn', ({ id, service }) => {
    if (service === GOOGLE && google.get().signedOut.includes(id))
      google.set((s) => void (s.signedOut = s.signedOut.filter((other) => other !== id)));
  }),
  bus.on('account.restored', (account) => {
    if (account.service === GOOGLE)
      securityMail(
        account,
        'Your account is active again',
        'After a review, your Google Account works again. Thank you for your patience.'
      );
  })
];

export const grantAccess = (accountId: Id, appName: string, service: string): void =>
  google.set((s) => {
    const others = (s.grants[accountId] ?? []).filter((g) => g.service !== service);
    s.grants[accountId] = [{ appName, service, at: clock.now() }, ...others];
  });
export const revokeAccess = (accountId: Id, service: string): void =>
  google.set(
    (s) => void (s.grants[accountId] = (s.grants[accountId] ?? []).filter((g) => g.service !== service))
  );
