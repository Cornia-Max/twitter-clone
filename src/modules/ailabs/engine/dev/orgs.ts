import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId, newToken } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { accountsOf, accountsState, currentAccount, useAccount } from '@/world/accounts';
import { deliverEmail, mailboxAt, notify } from '@/world/comms';
import { charge, usd } from '@/world/money';
import { playerName } from '@/world/player';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

export type Vendor = 'anthropic' | 'openai' | 'google';

export interface Tier {
  id: string;
  name: string;
  /** Total of credit purchases that gets an account there. */
  fromCents: Cents;
  /** Most that can be spent in a calendar month. */
  monthlyCents: Cents;
  requestsPerMinute: number;
  tokensPerMinute: number;
}

export interface VendorInfo {
  id: Vendor;
  labId: Id;
  /** Which login of the player it belongs to. */
  service: string;
  name: string;
  consoleHost: string;
  apiHost: string;
  merchant: string;
  mailFrom: string;
  tiers: Tier[];
  minimumCents: Cents;
}

const tier = (
  name: string,
  from: number,
  monthly: number,
  requestsPerMinute: number,
  tokensPerMinute: number
): Tier => ({
  id: name.toLowerCase().replace(/\s/g, '-'),
  name,
  fromCents: from * 100,
  monthlyCents: monthly * 100,
  requestsPerMinute,
  tokensPerMinute
});

/** Limits as the makers publish them in their documentation. */
export const VENDORS: Record<Vendor, VendorInfo> = {
  anthropic: {
    id: 'anthropic',
    labId: 'anthropic',
    service: 'claude',
    name: 'Claude Console',
    consoleHost: 'platform.claude.com',
    apiHost: 'api.anthropic.com',
    merchant: 'Anthropic',
    mailFrom: 'invoice+statements@mail.anthropic.com',
    minimumCents: 500,
    tiers: [
      tier('Start', 0, 500, 4_000, 2_000_000),
      tier('Build', 40, 1_000, 10_000, 5_000_000),
      tier('Scale', 400, 200_000, 13_000, 10_000_000)
    ]
  },
  openai: {
    id: 'openai',
    labId: 'openai',
    service: 'chatgpt',
    name: 'OpenAI API',
    consoleHost: 'platform.openai.com',
    apiHost: 'api.openai.com',
    merchant: 'OpenAI',
    mailFrom: 'noreply@tm.openai.com',
    minimumCents: 500,
    tiers: [
      tier('Free', 0, 100, 3, 40_000),
      tier('Build', 5, 500, 5_000, 1_000_000),
      tier('Launch', 100, 5_000, 10_000, 4_000_000),
      tier('Grow', 500, 200_000, 15_000, 40_000_000)
    ]
  },
  google: {
    id: 'google',
    labId: 'google',
    service: 'google',
    name: 'Google AI Studio',
    consoleHost: 'aistudio.google.com',
    apiHost: 'generativelanguage.googleapis.com',
    merchant: 'Google Cloud',
    mailFrom: 'payments-noreply@google.com',
    minimumCents: 500,
    tiers: [
      tier('Free', 0, 0, 10, 250_000),
      tier('Tier 1', 5, 250, 1_000, 4_000_000),
      tier('Tier 2', 100, 2_000, 2_000, 8_000_000),
      tier('Tier 3', 1_000, 20_000, 10_000, 30_000_000)
    ]
  }
};
export const VENDOR_LIST = Object.values(VENDORS);

export interface ApiKey {
  id: Id;
  name: string;
  /** Only the fingerprint is kept: the key itself is shown once. */
  hash: string;
  hint: string;
  /** Without one it belongs to the project every organisation starts with. */
  projectId?: Id;
  createdAt: Ms;
  lastUsedAt?: Ms;
  expiresAt?: Ms;
  disabled?: boolean;
}
/** Keys that belong together, with a budget of their own. Anthropic calls it a workspace. */
export interface Project {
  id: Id;
  name: string;
  createdAt: Ms;
  limitCents: Cents | null;
}
export interface Purchase {
  id: Id;
  at: Ms;
  cents: Cents;
  kind: 'purchase' | 'auto-reload' | 'grant';
  note: string;
}
/** One hour of one model through one key. */
export interface UsageRow {
  hour: Ms;
  keyId: Id;
  projectId?: Id;
  modelId: string;
  requests: number;
  errors: number;
  tokensIn: number;
  tokensOut: number;
  /** Millionths of a dollar. */
  micro: number;
}
export interface Call {
  id: Id;
  at: Ms;
  keyId: Id;
  modelId: string;
  status: number;
  tokensIn: number;
  tokensOut: number;
  micro: number;
  ms: number;
  error?: string;
}
export interface DevOrg {
  id: Id;
  vendor: Vendor;
  accountId: Id;
  name: string;
  createdAt: Ms;
  keys: ApiKey[];
  /** Those made by the player, next to the first one. */
  projects?: Project[];
  /** Millionths of a dollar left. */
  creditMicro: number;
  purchases: Purchase[];
  usage: UsageRow[];
  calls: Call[];
  /** A limit the player sets below the one of the tier. */
  ownLimitCents: Cents | null;
  autoReload: { belowCents: Cents; toCents: Cents; source: PaySource } | null;
  /** A tier granted by hand. */
  raisedTo?: string;
  warnedAt?: Ms;
}

export const dev = createSlice('ailabs_dev', () => ({ orgs: {} as Record<Id, DevOrg> }), {
  compact: (s) => ({
    orgs: Object.fromEntries(
      Object.entries(s.orgs).map(([id, org]) => [
        id,
        {
          ...org,
          calls: org.calls.slice(0, 120),
          usage: org.usage.filter(({ hour }) => hour > clock.now() - 100 * DAY)
        }
      ])
    )
  })
});

const idOf = (vendor: Vendor, accountId: Id): Id => `${vendor}:${accountId}`;
export const edit = (id: Id, change: (org: DevOrg) => void): void =>
  dev.set((s) => {
    if (s.orgs[id]) change(s.orgs[id]);
  });

/** The organisation of whoever is signed in. It is made the first time its console is opened. */
export function openOrg(vendor: Vendor): DevOrg | null {
  const account = currentAccount(VENDORS[vendor].service);
  if (!account) return null;
  const id = idOf(vendor, account.id);
  if (!dev.get().orgs[id])
    dev.set((s) => {
      s.orgs[id] = {
        id,
        vendor,
        accountId: account.id,
        name:
          vendor === 'openai'
            ? 'Personal'
            : vendor === 'google'
              ? 'Default Gemini Project'
              : `${account.displayName.split(' ')[0] || playerName()}’s Individual Org`,
        createdAt: clock.now(),
        keys: [],
        creditMicro: 0,
        purchases: [],
        usage: [],
        calls: [],
        ownLimitCents: null,
        autoReload: null
      };
    });
  return dev.get().orgs[id];
}
export function useOrg(vendor: Vendor): DevOrg | null {
  const account = useAccount(VENDORS[vendor].service);
  return dev.use((s) => ({ org: account ? (s.orgs[idOf(vendor, account.id)] ?? null) : null })).org;
}
export const orgOfAccount = (vendor: Vendor, accountId: Id | undefined): DevOrg | undefined =>
  accountId ? dev.get().orgs[idOf(vendor, accountId)] : undefined;

/* ------------------------------------------------------- keys ----------------------------------------------------- */

export async function fingerprint(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
const SECRETS: Record<Vendor, () => string> = {
  anthropic: () => `${newToken('sk-ant-api03-', 86)}-${newToken('', 6)}AA`,
  openai: () => newToken('sk-proj-', 156),
  google: () => newToken('AIzaSy', 33)
};
const hintOf = (secret: string): string =>
  `${secret.slice(0, secret.startsWith('sk-ant') ? 17 : 11)}...${secret.slice(-4)}`;

/** Makes a key and hands it out, once. */
export async function createKey(orgId: Id, name: string, expiresAt?: Ms, projectId?: Id): Promise<string> {
  const secret = SECRETS[dev.get().orgs[orgId].vendor]();
  const hash = await fingerprint(secret);
  edit(orgId, ({ keys }) => {
    keys.unshift({
      id: newId('key'),
      name: name.trim() || 'My key',
      hash,
      hint: hintOf(secret),
      projectId: projectId === FIRST ? undefined : projectId,
      createdAt: clock.now(),
      expiresAt
    });
  });
  return secret;
}
export async function findKey(vendor: Vendor, secret: string): Promise<{ org: DevOrg; key: ApiKey } | null> {
  if (!secret) return null;
  const hash = await fingerprint(secret.trim());
  for (const org of Object.values(dev.get().orgs)) {
    const key = org.vendor === vendor && org.keys.find((entry) => entry.hash === hash);
    if (key) return { org, key };
  }
  return null;
}

/** Calls from the console itself, which needs no key. */
export const PLAYGROUND: ApiKey = { id: 'playground', name: 'Playground', hash: '', hint: '', createdAt: 0 };
export const keyName = (org: DevOrg, keyId: Id): string =>
  (keyId === PLAYGROUND.id ? PLAYGROUND : org.keys.find(({ id }) => id === keyId))?.name ?? 'Deleted key';
export const isDead = ({ disabled, expiresAt }: ApiKey): boolean =>
  Boolean(disabled || (expiresAt && expiresAt <= clock.now()));

/* ----------------------------------------------------- projects --------------------------------------------------- */

const FIRST = 'default';
const FIRST_NAME: Record<Vendor, string> = {
  anthropic: 'Default',
  openai: 'Default project',
  google: 'Default Gemini Project'
};
const PROJECT_IDS: Record<Vendor, () => Id> = {
  anthropic: () => newToken('wrkspc_01', 22),
  openai: () => newToken('proj_', 24),
  google: () => newToken('gen-lang-client-', 10)
};
/** The one everybody has, then those the player made. */
export const projectsOf = (org: DevOrg): Project[] => [
  { id: FIRST, name: FIRST_NAME[org.vendor], createdAt: org.createdAt, limitCents: null },
  ...(org.projects ?? [])
];
export const isFirst = ({ id }: Project): boolean => id === FIRST;
export const keysOf = (org: DevOrg, projectId: Id): ApiKey[] =>
  org.keys.filter((key) => (key.projectId ?? FIRST) === projectId);

export function saveProject(orgId: Id, { id, name, limitCents }: Omit<Project, 'createdAt'>): void {
  edit(orgId, (org) => {
    org.projects ??= [];
    const project = org.projects.find((entry) => entry.id === id);
    if (project) Object.assign(project, { name, limitCents });
    else org.projects.push({ id: PROJECT_IDS[org.vendor](), name, limitCents, createdAt: clock.now() });
  });
}
/** Its keys stop working at once. What it has used stays in the bill. */
export const archiveProject = (orgId: Id, projectId: Id): void =>
  edit(orgId, (org) => {
    org.projects = org.projects?.filter(({ id }) => id !== projectId);
    org.keys = org.keys.filter((key) => key.projectId !== projectId);
  });

/* ------------------------------------------------------ money ----------------------------------------------------- */

export const paidCents = (org: DevOrg): Cents =>
  org.purchases.reduce((sum, { kind, cents }) => sum + (kind === 'grant' ? 0 : cents), 0);

export function tierOf(org: DevOrg): Tier {
  const { tiers } = VENDORS[org.vendor];
  const paid = paidCents(org);
  const earned = tiers.filter(({ fromCents }) => paid >= fromCents).length - 1;
  return tiers[
    Math.max(
      earned,
      tiers.findIndex(({ id }) => id === org.raisedTo)
    )
  ];
}
export const nextTier = (org: DevOrg): Tier | undefined => {
  const { tiers } = VENDORS[org.vendor];
  return tiers[tiers.indexOf(tierOf(org)) + 1];
};

/** UTC, as all three bill. */
export const monthStart = (at: Ms = clock.now()): Ms => {
  const date = new Date(at);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
};
export const nextMonth = (at: Ms = clock.now()): Ms => {
  const date = new Date(at);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
};
export const spentMicro = (
  org: DevOrg,
  from: Ms,
  { to = Infinity, projectId }: { to?: Ms; projectId?: Id } = {}
): number =>
  org.usage
    .filter(({ hour }) => hour >= from && hour < to)
    .filter((row) => !projectId || (row.projectId ?? FIRST) === projectId)
    .reduce((sum, { micro }) => sum + micro, 0);
export const dollars = (micro: number): string => {
  const value = micro / 1e6;
  const digits = Math.abs(value) >= 0.0001 && Math.abs(value) < 0.01 ? 4 : 2;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
};

export function buyCredits(
  orgId: Id,
  cents: Cents,
  source: PaySource,
  kind: 'purchase' | 'auto-reload' = 'purchase'
): { ok: true } | { ok: false; message: string } {
  const org = dev.get().orgs[orgId];
  const vendor = VENDORS[org.vendor];
  if (cents < vendor.minimumCents)
    return { ok: false, message: `The minimum is ${usd(vendor.minimumCents)}.` };
  const paid = charge({
    source,
    amountCents: cents,
    merchant: vendor.merchant,
    memo: `${vendor.name} credits`,
    category: 'software',
    ref: `ailabs-credits:${org.vendor}`
  });
  if (!paid.ok) return { ok: false, message: paid.message };
  edit(orgId, (draft) => {
    draft.creditMicro += cents * 10_000;
    draft.purchases.unshift({
      id: newId('inv'),
      at: clock.now(),
      cents,
      kind,
      note: kind === 'purchase' ? 'Credit purchase' : 'Automatic reload'
    });
    draft.warnedAt = undefined;
  });
  const account = accountsState.get().accounts[org.accountId];
  deliverEmail({
    from: { name: vendor.merchant, email: vendor.mailFrom },
    to: mailboxAt(account?.email) ?? undefined,
    brand: org.vendor,
    subject: `Your receipt from ${vendor.merchant}`,
    text: `Thank you for your payment.\n\nAmount paid: ${usd(cents)}\nDate paid: ${new Date(clock.now()).toLocaleDateString('en-US', { dateStyle: 'long' })}\nFor: prepaid API credits of ${org.name}. Credits expire one year after the purchase and cannot be refunded.`,
    category: 'updates'
  });
  return { ok: true };
}

/** Credits given for free: a billing error put right, a grant. */
export function grantCredits(orgId: Id, cents: Cents, note: string): void {
  edit(orgId, (org) => {
    org.creditMicro += cents * 10_000;
    org.purchases.unshift({ id: newId('inv'), at: clock.now(), cents, kind: 'grant', note });
  });
}

/* ------------------------------------------------------ usage ----------------------------------------------------- */

export function book(orgId: Id, call: Omit<Call, 'id' | 'at'>): void {
  const now = clock.now();
  const hour = Math.floor(now / HOUR) * HOUR;
  edit(orgId, (org) => {
    org.creditMicro -= call.micro;
    org.calls.unshift({ ...call, id: newId('call'), at: now });
    if (org.calls.length > 160) org.calls.length = 120;
    const key = org.keys.find(({ id }) => id === call.keyId);
    if (key) key.lastUsedAt = now;
    let row = org.usage.find((r) => r.hour === hour && r.keyId === call.keyId && r.modelId === call.modelId);
    if (!row) {
      row = {
        hour,
        keyId: call.keyId,
        projectId: key?.projectId,
        modelId: call.modelId,
        requests: 0,
        errors: 0,
        tokensIn: 0,
        tokensOut: 0,
        micro: 0
      };
      org.usage.push(row);
    }
    row.requests++;
    row.errors += call.status >= 400 ? 1 : 0;
    row.tokensIn += call.tokensIn;
    row.tokensOut += call.tokensOut;
    row.micro += call.micro;
  });
  afterwards(orgId);
}

/** Low on credits: reload when the player set that up, else say so once. */
function afterwards(orgId: Id): void {
  const org = dev.get().orgs[orgId];
  const vendor = VENDORS[org.vendor];
  const cents = org.creditMicro / 10_000;
  if (org.autoReload && cents < org.autoReload.belowCents) {
    const { toCents, source } = org.autoReload;
    const amount = Math.max(vendor.minimumCents, Math.ceil(toCents - cents));
    const result = buyCredits(orgId, amount, source, 'auto-reload');
    if (result.ok) return;
    edit(orgId, (draft) => void (draft.autoReload = null));
    notify({
      appId: 'gmail',
      title: vendor.merchant,
      body: `Automatic reload failed and was switched off: ${result.message}`
    });
    return;
  }
  if (cents > 100 || !org.purchases.length || org.warnedAt) return;
  edit(orgId, (draft) => void (draft.warnedAt = clock.now()));
  const account = accountsState.get().accounts[org.accountId];
  deliverEmail({
    from: { name: vendor.merchant, email: vendor.mailFrom },
    to: mailboxAt(account?.email) ?? undefined,
    brand: org.vendor,
    subject: `Your ${vendor.name} credit balance is low`,
    text: `${org.name} has ${dollars(Math.max(0, org.creditMicro))} in credits left. Requests fail once it reaches zero. Add credits at https://${vendor.consoleHost} to keep your applications running.`,
    category: 'updates',
    important: true
  });
}

/** What somebody at the maker's desk sees about an account. */
export function orgFacts(vendor: Vendor, accountId = accountsOf(VENDORS[vendor].service)[0]?.id): string {
  const org = orgOfAccount(vendor, accountId);
  if (!org) return 'No API organisation.';
  const { name } = tierOf(org);
  return [
    `API organisation "${org.name}", usage tier ${name}, ${dollars(org.creditMicro)} in credits, ${usd(paidCents(org))} bought in total, ${dollars(spentMicro(org, monthStart()))} used this month, ${org.keys.filter(({ disabled }) => !disabled).length} active key(s).`,
    ...org.purchases
      .slice(0, 5)
      .map(({ at, cents, note }) => `${new Date(at).toUTCString()}: ${note} ${usd(cents)}`),
    ...org.calls
      .slice(0, 6)
      .map(
        ({ at, modelId, status, error }) =>
          `${new Date(at).toUTCString()}: ${modelId} → ${status}${error ? ` ${error}` : ''}`
      )
  ].join('\n');
}
