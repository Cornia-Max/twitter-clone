import { useNow, clock, SECOND } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { registrableDomain } from '../tlds';
import { route } from '../domains';
import { dnsChanges } from '../resolve';
import { TERM } from './plans';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { DnsRecord } from '@/contracts/web';
import type { CentreId, Plan, Term } from './plans';

/** Shared hosting accounts: one Linux user on a server with cPanel, and everything set up in it. */

export interface HostedDomain {
  name: string;
  kind: 'main' | 'addon' | 'sub' | 'alias';
  /** Folder in the home directory, '/public_html'. */
  root: string;
  addedAt: Ms;
  forceHttps?: boolean;
  redirect?: { to: string; code: 301 | 302 };
}

export interface ZoneRecord extends DnsRecord {
  /** The domain the record's zone belongs to; `name` is written as in the zone editor, without that domain. */
  zone: string;
  priority?: number;
}

export interface CronJob {
  id: Id;
  spec: string;
  command: string;
}

export interface Certificate {
  id: Id;
  hosts: string[];
  issuer: string;
  issuedAt: Ms;
  expiresAt: Ms;
}

export interface HostingAccount {
  id: Id;
  plan: Plan['id'];
  term: Term;
  centre: CentreId;
  /** The main domain. */
  domain: string;
  username: string;
  passwordHash: string;
  server: string;
  ip: string;
  /** Everything below /home/<username>. */
  volume: string;
  createdAt: Ms;
  /** The server has finished setting it up. */
  readyAt: Ms;
  expiresAt: Ms;
  autoRenew: boolean;
  subscriptionId?: Id;
  orderId: Id;
  paidCents: Cents;
  suspended?: { at: Ms; reason: string };
  /** Refunded or deleted by the host: the files are gone. */
  closedAt?: Ms;
  domains: HostedDomain[];
  zone: ZoneRecord[];
  staleZone: { record: ZoneRecord; until: Ms }[];
  certificates: Certificate[];
  databases: { name: string; createdAt: Ms }[];
  databaseUsers: { name: string; passwordHash: string; on: string[] }[];
  cron: CronJob[];
  /** Permissions that differ from 0644 for files and 0755 for folders. */
  modes: Record<string, number>;
  php: string;
  /** What the folder of each site holds: changes with every upload. */
  sites: Record<string, { version: number; liveAt?: Ms; changedAt: Ms }>;
  backups: { id: Id; at: Ms; bytes: number; file: string }[];
  lastLogin?: { at: Ms };
}

export interface Hit {
  at: Ms;
  host: string;
  ip: string;
  method: string;
  path: string;
  status: number;
  bytes: number;
  referer: string;
  agent: string;
}

export const hosted = createSlice('hosted', () => ({
  accounts: {} as Record<Id, HostingAccount>,
  /** Which account's cPanel is open in the browser. */
  session: null as Id | null
}));

/** What the web server wrote down about each account, newest last. */
export const hostedLogs = createSlice(
  'hosted_logs',
  () => ({
    hits: {} as Record<Id, Hit[]>,
    errors: {} as Record<Id, { at: Ms; host: string; text: string }[]>
  }),
  {
    compact: (s) => ({
      hits: Object.fromEntries(Object.entries(s.hits).map(([id, list]) => [id, list.slice(-400)])),
      errors: Object.fromEntries(Object.entries(s.errors).map(([id, list]) => [id, list.slice(-300)]))
    })
  }
);

export const accounts = (): HostingAccount[] =>
  Object.values(hosted.get().accounts).filter(({ closedAt }) => !closedAt);
export const accountOf = (id: Id): HostingAccount | undefined => hosted.get().accounts[id];
export const editAccount = (id: Id, change: (account: HostingAccount) => void): void =>
  hosted.set((s) => {
    if (s.accounts[id]) change(s.accounts[id]);
  });

export const useHostingAccounts = (): HostingAccount[] =>
  hosted.use((s) =>
    Object.values(s.accounts)
      .filter(({ closedAt }) => !closedAt)
      .sort((a, b) => b.createdAt - a.createdAt)
  );

export type AccountStage = 'installing' | 'active' | 'expired' | 'suspended' | 'closed';

/** Hosting keeps running a few days past its last day before the site goes dark. */
export const GRACE: Ms = 3 * 24 * 60 * 60 * SECOND;

export function stageOf(account: HostingAccount, at: Ms = clock.now()): AccountStage {
  if (account.closedAt) return 'closed';
  if (at < account.readyAt) return 'installing';
  if (account.suspended) return 'suspended';
  return at > account.expiresAt + GRACE ? 'expired' : 'active';
}
export const useStage = (account: HostingAccount): AccountStage => stageOf(account, useNow(2000));

/** End of the money-back period, or null for later terms. */
export const termStart = (account: HostingAccount): Ms => account.expiresAt - TERM[account.term].ms;

/* ------------------------------------------------------ websites -------------------------------------------------- */

/** The site of an account a host name belongs to, with and without www. */
export function siteOf(account: HostingAccount, host: string): HostedDomain | undefined {
  const bare = host.toLowerCase().replace(/^www\./, '');
  return (
    account.domains.find(({ name }) => name === host.toLowerCase()) ??
    account.domains.find(({ name }) => name === bare)
  );
}

export const accountAt = (host: string, addresses: string[]): HostingAccount | undefined =>
  accounts().find((account) => addresses.includes(account.ip) && siteOf(account, host));

/** Since when a host leads to this server, or null while it does not. */
export function pointedSince(host: string, ip: string, at: Ms): Ms | null {
  const here = (moment: Ms): boolean => !!route(host, moment)?.addresses.includes(ip);
  if (!here(at)) return null;
  const { zone, stale } = zoneChanges(registrableDomain(host));
  const moments = [...dnsChanges(host), ...zone, ...stale].sort((a, b) => a - b);
  return moments.findLast((m) => m <= at && here(m) && !here(m - 1)) ?? 0;
}

const zoneChanges = (domain: string): { zone: Ms[]; stale: Ms[] } => {
  const list = accounts();
  return {
    zone: list.flatMap((a) => a.zone.filter((r) => r.zone === domain).map((r) => r.liveAt)),
    stale: list.flatMap((a) => a.staleZone.map(({ until }) => until))
  };
};

/** The free certificate that is ordered by itself once a name leads to the server. */
export const autoSslDelay = (host: string): Ms => rng(`autossl:${host}`).int(25, 80) * SECOND;

export type CertificateState =
  | { kind: 'valid'; certificate: Certificate }
  | { kind: 'expired'; certificate: Certificate }
  | { kind: 'pending'; readyAt: Ms }
  /** The name does not lead here, so nobody can prove that it belongs to this account. */
  | { kind: 'none' };

export function certificateOf(account: HostingAccount, host: string, at: Ms = clock.now()): CertificateState {
  const own = account.certificates
    .filter((c) => c.hosts.some((name) => covers(name, host)))
    .sort((a, b) => b.expiresAt - a.expiresAt)[0];
  if (own && own.expiresAt > at) return { kind: 'valid', certificate: own };
  const since = pointedSince(host, account.ip, at);
  const site = siteOf(account, host);
  if (since === null || !site) return own ? { kind: 'expired', certificate: own } : { kind: 'none' };
  const readyAt = Math.max(since, site.addedAt, account.readyAt) + autoSslDelay(site.name);
  if (at < readyAt) return { kind: 'pending', readyAt };
  const YEAR = TERM.year.ms;
  const turn = Math.floor((at - readyAt) / YEAR);
  return {
    kind: 'valid',
    certificate: {
      id: `auto:${site.name}`,
      hosts: [site.name, `www.${site.name}`],
      issuer: 'Sectigo RSA Domain Validation Secure Server CA',
      issuedAt: readyAt + turn * YEAR,
      expiresAt: readyAt + (turn + 1) * YEAR
    }
  };
}

const covers = (pattern: string, host: string): boolean =>
  pattern === host || (pattern.startsWith('*.') && host.slice(host.indexOf('.') + 1) === pattern.slice(2));
