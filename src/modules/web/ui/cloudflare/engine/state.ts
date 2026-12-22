import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { currentAccount, useAccount } from '@/world/accounts';
import type { DnsRecord } from '@/contracts/web';
import type { Id, Ms } from '@/contracts/common';

export const SERVICE = 'cloudflare';
export const REGISTRAR = 'Cloudflare';

export interface ZoneRecord {
  id: Id;
  type: DnsRecord['type'];
  /** '@' or the part before the domain. */
  name: string;
  content: string;
  proxied: boolean;
  /** Seconds; 1 means automatic, as in the API. */
  ttl: number;
  comment: string;
  priority?: number;
  editedAt: Ms;
}

export type SslMode = 'off' | 'flexible' | 'full' | 'strict';

export interface Site {
  id: Id;
  owner: Id;
  name: string;
  plan: 'free' | 'pro';
  subscriptionId?: Id;
  status: 'setup' | 'pending' | 'active' | 'moved';
  addedAt: Ms;
  activatedAt?: Ms;
  /** Tells the registrar's nameservers to look at us. */
  nameservers: string[];
  before: string[];
  /** The zone at the old provider, for the day the domain goes back. */
  oldZone?: DnsRecord[];
  records: ZoneRecord[];
  ssl: SslMode;
  starred: boolean;
  purgedAt?: Ms;
  alwaysHttps?: boolean;
  /** Under Attack mode: every visitor is checked first. */
  underAttack?: boolean;
  /** Requests one visitor may make to this path in ten seconds. */
  rateLimit?: { path: string; requests: number };
}

export interface AuditEntry {
  id: Id;
  at: Ms;
  owner: Id;
  action: string;
  target: string;
}

export const cloudflare = createSlice(
  'cloudflare',
  () => ({ sites: {} as Record<Id, Site>, audit: [] as AuditEntry[] }),
  { compact: (s) => ({ ...s, audit: s.audit.slice(0, 300) }) }
);

export const useSites = (): Site[] => {
  const owner = useAccount(SERVICE)?.id;
  return cloudflare.use((s) =>
    Object.values(s.sites)
      .filter((site) => site.owner === owner)
      .sort((a, b) => Number(b.starred) - Number(a.starred) || b.addedAt - a.addedAt)
  );
};

export const siteNamed = (name: string): Site | undefined => {
  const owner = currentAccount(SERVICE)?.id;
  return Object.values(cloudflare.get().sites).find((s) => s.name === name && s.owner === owner);
};

export const useAudit = (): AuditEntry[] => {
  const owner = useAccount(SERVICE)?.id;
  return cloudflare.use((s) => s.audit.filter((entry) => entry.owner === owner));
};

export function writeAudit(owner: Id, action: string, target: string, at = clock.now()): void {
  cloudflare.set((s) => void s.audit.unshift({ id: newId('aud'), at, owner, action, target }));
}

export const RECORD_LIMIT = { free: 200, pro: 3500 };
export const AUTO = 1;

/** 'www' in example.com becomes www.example.com. */
export const fullName = (name: string, zone: string): string => (name === '@' ? zone : `${name}.${zone}`);

/** The part before the domain, whatever way it was typed. */
export function shortName(input: string, zone: string): string {
  const clean = input.trim().toLowerCase().replace(/\.$/, '');
  if (!clean || clean === '@' || clean === zone) return '@';
  return clean.endsWith(`.${zone}`) ? clean.slice(0, -zone.length - 1) : clean;
}

export const canProxy = (type: ZoneRecord['type']): boolean =>
  type === 'A' || type === 'AAAA' || type === 'CNAME';
