import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import {
  accountsOf,
  checkCode,
  createAccount,
  currentAccount,
  sendCode,
  switchAccount,
  updateAccount,
  useAccount
} from '@/world/accounts';
import { deliverEmail } from '@/world/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';

export const SERVICE = 'spheron';
export const DOCS = 'https://docs.spheron.network';
export const FROM = { name: 'Spheron', email: 'noreply@spheron.ai' };

export type Role = 'owner' | 'admin' | 'member';
export interface Member {
  id: Id;
  /** Missing for the player. */
  actorId?: Id;
  name: string;
  email: string;
  avatarUrl?: string;
  role: Role;
  joinedAt: Ms;
}
export interface Invitation {
  id: Id;
  email: string;
  role: Exclude<Role, 'owner'>;
  sentAt: Ms;
  expiresAt: Ms;
}

/** The one team of the account that pays for everything in the compute engine. */
export const team = createSlice('spheron_team', () => ({
  id: '' as Id,
  accountId: '' as Id,
  name: '',
  createdAt: 0 as Ms,
  members: [] as Member[],
  invitations: [] as Invitation[]
}));

export const useMe = (): SimAccount | null => useAccount(SERVICE);
export const me = (): SimAccount | null => currentAccount(SERVICE);
export const companyOf = (account: SimAccount): string =>
  typeof account.data?.company === 'string' ? account.data.company : '';

type Login = { ok: true } | { ok: false; message: string };

/** Lets somebody in whose e-mail address is proven, and makes the account on their first visit. */
export async function enter(person: {
  name: string;
  email: string;
  avatarUrl?: string;
  via: 'google' | 'password';
}): Promise<Login> {
  const email = person.email.trim().toLowerCase();
  const [known] = accountsOf(SERVICE);
  if (known) {
    if (known.email?.toLowerCase() !== email)
      return {
        ok: false,
        message: `You already have a Spheron account. Sign in with ${known.email}.`
      };
    switchAccount(known.id);
    return { ok: true };
  }
  await createAccount({
    service: SERVICE,
    displayName: person.name,
    email,
    avatarUrl: person.avatarUrl,
    via: person.via
  });
  return { ok: true };
}

export const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(text.trim());

export const mailCode = (): void =>
  void sendCode(SERVICE, { label: 'Spheron AI', channel: 'email', digits: 6 });
export function confirmCode(code: string): string | null {
  const result = checkCode(SERVICE, code);
  if (result === 'ok') return null;
  return result === 'expired'
    ? 'This code has expired. Request a new one.'
    : 'That code is not right. Check the email and try again.';
}

export function createTeam(name: string): void {
  const account = me();
  if (!account) return;
  const now = clock.now();
  team.set((s) => ({
    ...s,
    id: newId('team'),
    accountId: account.id,
    name: name.trim(),
    createdAt: now,
    members: [
      {
        id: newId('member'),
        name: account.displayName,
        email: account.email ?? '',
        avatarUrl: account.avatarUrl,
        role: 'owner',
        joinedAt: now
      }
    ]
  }));
  deliverEmail({
    from: FROM,
    brand: 'spheron',
    subject: 'Welcome to Spheron AI',
    text: `Hi ${account.displayName.split(' ')[0]},\n\nYour team ${name.trim()} is ready. Three steps to your first GPU:\n\n1. Add credits (from $15): https://app.spheron.ai/billing\n2. Save your SSH public key: https://app.spheron.ai/settings/ssh-keys\n3. Pick a GPU and deploy: https://app.spheron.ai/deploy\n\nThe guide walks through connecting to your instance: ${DOCS}/quick-start\n\nThe Spheron team`,
    category: 'updates',
    provenance: 'system'
  });
}
export const renameTeam = (name: string): void => team.set((s) => void (s.name = name.trim()));

export function saveProfile(patch: { name: string; company: string }): void {
  const account = me();
  if (!account) return;
  updateAccount(account.id, {
    displayName: patch.name.trim(),
    data: { ...account.data, company: patch.company.trim() }
  });
  team.set((s) => {
    const owner = s.members.find((m) => !m.actorId);
    if (owner) owner.name = patch.name.trim();
  });
}

export const INVITE_DAYS = 7 * DAY;
