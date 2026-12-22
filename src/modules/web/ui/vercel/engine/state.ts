import { createSlice } from '@/kernel/slice';
import { currentAccount, useAccount } from '@/world/accounts';
import { userName } from '../../shared/sign-in';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';
import type { Removal } from '@/world/published';

export const SERVICE = 'vercel';

/** The GitHub repository a project is built from. Pushes to `branch` become production deployments. */
export interface RepoLink {
  fullName: string;
  branch: string;
  volume: string;
  /** The last commit that was deployed. */
  head?: string;
}

/** Why a project answers nobody although it is deployed. */
export interface Offline {
  cause: 'paused' | 'limits' | Removal['reason'];
  by?: string;
  noticeUrl?: string;
  at: Ms;
  /** What production pointed at, for the way back. */
  productionId?: Id;
}

/** Only one rule of this kind is part of every plan: how often one visitor may ask, for paths that begin with `path`. */
export interface RateLimit {
  path: string;
  requests: number;
  windowS: number;
}

export interface Firewall {
  /** Attack Challenge Mode: every visitor is checked first, until then. */
  challengeUntil?: Ms;
  limit?: RateLimit;
}

export interface TeamInvite {
  id: Id;
  email: string;
  role: 'Member' | 'Developer' | 'Billing' | 'Viewer';
  at: Ms;
}

export interface TeamMember {
  actorId: Id;
  name: string;
  email: string;
  role: TeamInvite['role'];
  at: Ms;
}

/** An access token for the command line and the API. */
export interface VercelToken {
  id: Id;
  name: string;
  hash: string;
  /** The last four characters, to tell them apart. */
  end: string;
  createdAt: Ms;
  expiresAt?: Ms;
  lastUsedAt?: Ms;
  deletedAt?: Ms;
}

export const vercel = createSlice('vercel', () => ({
  theme: 'system' as 'system' | 'light' | 'dark',
  teamName: null as string | null,
  slug: null as string | null,
  subscriptionId: null as Id | null,
  /** The first day of the running billing period; Hobby counts by calendar month. */
  proSince: null as Ms | null,
  trialUsed: false,
  repos: {} as Record<Id, RepoLink>,
  /** What the host itself does not keep: which values may never be shown again, and when they were set. */
  env: {} as Record<Id, Record<string, { sensitive: boolean; at: Ms }>>,
  offline: {} as Record<Id, Offline>,
  firewall: {} as Record<Id, Firewall>,
  invites: [] as TeamInvite[],
  members: [] as TeamMember[],
  /** Taken out by the player although they work for the company. */
  barred: [] as Id[],
  tokens: [] as VercelToken[],
  seen: 0 as Ms,
  /** Warnings about usage that went out, each with the start of its billing period. */
  warned: [] as string[],
  recentSearches: [] as string[]
}));

/** Function invocations per project and day ('2026-12-22'), counted from the runtime log. */
export const invocations = createSlice(
  'vercel_invocations',
  () => ({ days: {} as Record<Id, Record<string, number>>, lastId: {} as Record<Id, Id> }),
  {
    compact: (s) => ({
      ...s,
      days: Object.fromEntries(
        Object.entries(s.days).map(([id, days]) => [
          id,
          Object.fromEntries(Object.entries(days).sort().slice(-70))
        ])
      )
    })
  }
);

export interface Scope {
  slug: string;
  name: string;
  account: SimAccount;
}

export function scopeOf(
  account: SimAccount | null,
  { teamName, slug }: { teamName: string | null; slug: string | null }
): Scope | null {
  if (!account) return null;
  const user = account.username ?? userName(account.email ?? account.displayName);
  return {
    account,
    name: teamName ?? `${account.displayName}'s projects`,
    slug: slug ?? `${user}s-projects`
  };
}

export const currentScope = (): Scope | null => scopeOf(currentAccount(SERVICE), vercel.get());
export function useScope(): Scope | null {
  const account = useAccount(SERVICE);
  const names = vercel.use(({ teamName, slug }) => ({ teamName, slug }));
  return scopeOf(account, names);
}
