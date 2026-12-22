import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { accountsOf, accountsState, currentAccount, useAccount } from '@/world/accounts';
import { DAY } from '@/kernel/clock';
import type { Id, Ms } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';
import type { MailPrefs, Workspace, WorkspacePlan } from './types';

export const GOOGLE = 'google';

const defaults = (): MailPrefs => ({
  labels: [],
  signature: '',
  signatureOn: false,
  vacation: { on: false, from: 0, until: null, subject: '', body: '', contactsOnly: false },
  undoSeconds: 5,
  swipeLeft: 'archive',
  swipeRight: 'archive',
  replyAll: false,
  notify: 'all',
  autofill: true,
  tabs: { promotions: true, social: true, updates: true, forums: false },
  density: 'default',
  sendAs: [],
  blocked: [],
  filters: []
});

export const gmail = createSlice(
  'gmail',
  () => ({
    prefs: {} as Record<Id, Partial<MailPrefs>>,
    muted: [] as Id[],
    /** Conversations that already got an automatic confirmation of receipt, and out-of-office answers by address. */
    acknowledged: {} as Record<string, Ms>,
    recentSearches: [] as string[],
    workspaces: {} as Record<Id, Workspace>,
    /** Last few reasons for mail out of the blue, so nothing is written about twice. */
    toldPress: [] as Id[],
    /** Spam written ahead in one batch, let in one at a time. */
    spamStock: [] as {
      from: { name: string; email: string };
      subject: string;
      text: string;
      phishing: boolean;
    }[],
    nextSpamAt: 0 as Ms,
    nextColdAt: 0 as Ms,
    /** When the mails that already waited were looked at for papers to fill out. */
    fillsSince: 0 as Ms,
    sendingLimits: [] as Ms[]
  }),
  {
    compact: (s) => ({
      ...s,
      muted: s.muted.slice(-500),
      toldPress: s.toldPress.slice(-100),
      acknowledged: Object.fromEntries(
        Object.entries(s.acknowledged)
          .sort(([, a], [, b]) => b - a)
          .slice(0, 500)
      )
    })
  }
);

/** The same mailbox settings object comes back until something changes, so React selectors stay stable. */
const cache = new WeakMap<object, MailPrefs>();
const fallback = defaults();
function withDefaults(stored: Partial<MailPrefs> | undefined): MailPrefs {
  if (!stored) return fallback;
  let full = cache.get(stored);
  if (!full) cache.set(stored, (full = { ...defaults(), ...stored }));
  return full;
}
export const prefsOf = (accountId: Id | undefined): MailPrefs =>
  withDefaults(gmail.get().prefs[accountId ?? '']);
export const usePrefs = (accountId: Id | undefined): MailPrefs =>
  gmail.use((s) => ({ prefs: withDefaults(s.prefs[accountId ?? '']) })).prefs;
export const setPrefs = (accountId: Id, patch: Partial<MailPrefs>): void =>
  gmail.set((s) => void (s.prefs[accountId] = { ...s.prefs[accountId], ...patch }));

export const googleAccounts = (): SimAccount[] => accountsOf(GOOGLE);
/** The accounts on this phone: without those the player removed from it. */
export const useGoogleAccounts = (): SimAccount[] =>
  accountsState.use((s) => Object.values(s.accounts).filter((a) => a.service === GOOGLE && !isRemoved(a)));
const isRemoved = (account: SimAccount): boolean => !!account.data?.removed;

export const currentGoogle = (): SimAccount | null => currentAccount(GOOGLE);
export const useGoogle = (): SimAccount | null => useAccount(GOOGLE);

/** Every address that lands in this account's mailbox. */
export const addressesOf = (account: SimAccount | null | undefined): string[] =>
  account
    ? [
        account.email ?? '',
        ...((account.data?.aliases as string[] | undefined) ?? []),
        ...prefsOf(account.id).sendAs.map(({ email }) => email)
      ]
        .filter(Boolean)
        .map((a) => a.toLowerCase())
    : [];
export const allMyAddresses = (): string[] => googleAccounts().flatMap(addressesOf);

/* --------------------------------------------- Google account history --------------------------------------------- */

export interface GoogleEvent {
  id: Id;
  at: Ms;
  what: string;
}
/** An app the player used "Continue with Google" for. */
export interface GoogleGrant {
  appName: string;
  service: string;
  at: Ms;
}

export const google = createSlice(
  'google_account',
  () => ({
    events: {} as Record<Id, GoogleEvent[]>,
    grants: {} as Record<Id, GoogleGrant[]>,
    /** "Don't ask again on this device" after 2-Step Verification. */
    trusted: [] as Id[],
    /** Still listed in the account chooser, but asking for the password. */
    signedOut: [] as Id[]
  }),
  {
    compact: (s) => ({
      ...s,
      events: Object.fromEntries(Object.entries(s.events).map(([id, list]) => [id, list.slice(0, 60)]))
    })
  }
);

export const recordEvent = (accountId: Id, what: string, at: Ms): void =>
  google.set(
    (s) => void (s.events[accountId] = [{ id: newId('gev'), at, what }, ...(s.events[accountId] ?? [])])
  );

export const recentEvents = (events: GoogleEvent[], now: Ms): GoogleEvent[] =>
  events.filter(({ at }) => now - at < 28 * DAY);

/* ----------------------------------------------------- Workspace -------------------------------------------------- */

export const WORKSPACE_PLANS: WorkspacePlan[] = [
  {
    id: 'starter',
    name: 'Business Starter',
    monthlyCents: 840,
    storageGb: 30,
    perks: [
      'Secure custom business email',
      '30 GB pooled storage per user',
      '100-participant video meetings',
      'Security and management controls',
      'Standard support'
    ]
  },
  {
    id: 'standard',
    name: 'Business Standard',
    monthlyCents: 1680,
    storageGb: 2000,
    perks: [
      'Secure custom business email',
      '2 TB pooled storage per user',
      '150-participant video meetings + recording',
      'eSignature with Docs and PDFs',
      'Security and management controls',
      'Standard support'
    ]
  },
  {
    id: 'plus',
    name: 'Business Plus',
    monthlyCents: 2640,
    storageGb: 5000,
    perks: [
      'Secure custom business email + eDiscovery, retention',
      '5 TB pooled storage per user',
      '500-participant video meetings + recording, attendance tracking',
      'Enhanced security and management controls, including Vault',
      'Standard support'
    ]
  }
];
export const planOf = (workspace: Workspace): WorkspacePlan =>
  WORKSPACE_PLANS.find(({ id }) => id === workspace.plan)!;
export const workspaceFor = (domain: string): Workspace | undefined =>
  Object.values(gmail.get().workspaces).find((w) => w.domain === domain.toLowerCase());
/** 15 GB for everyone, or what the company pays for. */
export function storageLimit(account: SimAccount | null): number {
  const workspace = Object.values(gmail.get().workspaces).find((w) => w.accountId === account?.id);
  return (workspace ? planOf(workspace).storageGb : 15) * 1e9;
}
