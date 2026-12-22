import { DAY, MINUTE, SECOND } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import type { DnsRecord, DomainRecord, DomainStage } from '@/contracts/web';
import type { Ms } from '@/contracts/common';
import type { StaleRecord } from './state';

/** Pure DNS: what resolvers answer at a moment in time, given a domain and its zone history. */
export interface Zone {
  domain: DomainRecord;
  stale: StaleRecord[];
}

export interface Answer {
  /** Fully qualified owner name. */
  name: string;
  type: DnsRecord['type'];
  value: string;
  ttl: number;
}

export const GRACE = 30 * DAY;
export const REDEMPTION = 30 * DAY;
const PENDING_DELETE = 5 * DAY;

export function stageAt(domain: DomainRecord, at: Ms): DomainStage {
  if (domain.releasedAt !== undefined && at >= domain.releasedAt) return 'released';
  const over = at - domain.expiresAt;
  if (over < 0) return 'active';
  if (over < GRACE) return 'expired';
  return over < GRACE + REDEMPTION + PENDING_DELETE ? 'redemption' : 'released';
}

/** '@', 'www', 'www.example.com.' or '' to a bare host inside the zone. */
export function ownerName(name: string, domain: string): string {
  const clean = name.trim().toLowerCase().replace(/\.$/, '');
  if (!clean || clean === '@' || clean === domain) return domain;
  return clean.endsWith(`.${domain}`) ? clean : `${clean}.${domain}`;
}

const normalizeValue = (record: DnsRecord): string =>
  record.type === 'TXT' ? record.value : record.value.trim().toLowerCase().replace(/\.$/, '');

const DNS_PROVIDERS =
  /(registrar-servers|cloudflare|vercel-dns|domaincontrol|awsdns-\d+|googledomains|name-services|dnsimple|nsone|digitalocean|hetzner|gandi|porkbun|squarespacedns|namebrightdns|bluehost|hostgator|dreamhost|afraid)\.(com|net|org|co\.uk|info|de)$/;

export const isVercelNameserver = (ns: string): boolean => /(^|\.)vercel-dns\.com$/.test(ns);

/** Which nameservers the registry points at right now. */
export function nameserversAt(domain: DomainRecord, at: Ms): string[] {
  const pending = domain.nameserversLiveAt !== undefined && at < domain.nameserversLiveAt;
  return pending ? (domain.previousNameservers ?? domain.nameservers) : domain.nameservers;
}

/** Every record resolvers would hand out at `at`. Nothing at all when the delegation points nowhere. */
export function zoneAt({ domain, stale }: Zone, at: Ms): Answer[] {
  if (stageAt(domain, at) !== 'active') return [];
  const servers = nameserversAt(domain, at).map((ns) => ns.toLowerCase().replace(/\.$/, ''));
  const answers = servers.map((value): Answer => ({ name: domain.name, type: 'NS', value, ttl: 172_800 }));
  if (!servers.some((ns) => DNS_PROVIDERS.test(ns))) return answers;
  if (servers.some(isVercelNameserver))
    answers.push(
      { name: domain.name, type: 'A', value: VERCEL_IP, ttl: 60 },
      { name: `*.${domain.name}`, type: 'CNAME', value: VERCEL_CNAME, ttl: 60 }
    );
  const records = [
    ...domain.dns.filter(({ liveAt }) => liveAt <= at),
    ...stale.filter(({ until }) => until > at).map(({ record }) => record)
  ];
  for (const record of records)
    answers.push({
      name: ownerName(record.name, domain.name),
      type: record.type,
      value: normalizeValue(record),
      ttl: record.ttl
    });
  return answers;
}

/** Records owned by a name; a wildcard answers only when nothing else has that name. */
export function recordsFor(answers: Answer[], host: string): Answer[] {
  const wanted = host.toLowerCase().replace(/\.$/, '');
  const exact = answers.filter(({ name }) => name === wanted);
  if (exact.length) return exact;
  const parent = wanted.slice(wanted.indexOf('.') + 1);
  return answers.filter(({ name }) => name === `*.${parent}`).map((answer) => ({ ...answer, name: wanted }));
}

/** Follows CNAMEs inside `zoneOf` and returns where the host ends up. */
export function follow(
  host: string,
  zoneOf: (host: string) => Answer[] | null
): { addresses: string[]; canonical: string; chain: string[] } {
  const chain: string[] = [];
  let current = host.toLowerCase();
  for (let hop = 0; hop < 8; hop++) {
    const zone = zoneOf(current);
    if (!zone) return { addresses: [], canonical: current, chain };
    const records = recordsFor(zone, current);
    const addresses = records.filter(({ type }) => type === 'A' || type === 'AAAA').map(({ value }) => value);
    if (addresses.length) return { addresses, canonical: current, chain };
    const alias = records.find(({ type }) => type === 'CNAME');
    if (!alias) return { addresses: [], canonical: '', chain };
    chain.push(alias.value);
    current = alias.value;
  }
  return { addresses: [], canonical: '', chain };
}

/* --------------------------------------------------- known targets ------------------------------------------------- */

export const VERCEL_IP = '76.76.21.21';
export const VERCEL_CNAME = 'cname.vercel-dns.com';
export const PARKING_IP = '192.64.119.254';
export const PARKING_CNAME = 'parkingpage.namecheap.com';

const VERCEL_ADDRESS = /^(76\.76\.21\.\d+|216\.198\.79\.\d+|216\.150\.\d+\.\d+|64\.29\.17\.\d+)$/;
const VERCEL_ALIAS = /(^|\.)(vercel-dns(-\d+)?\.com|vercel\.app)$/;

export const isVercelTarget = (target: {
  addresses: string[];
  canonical: string;
  chain?: string[];
}): boolean =>
  target.addresses.some((ip) => VERCEL_ADDRESS.test(ip)) ||
  [target.canonical, ...(target.chain ?? [])].some((name) => VERCEL_ALIAS.test(name));
export const isParkingTarget = (target: { addresses: string[]; canonical: string }): boolean =>
  target.addresses.includes(PARKING_IP) || target.canonical === PARKING_CNAME;

/* ---------------------------------------------------- propagation -------------------------------------------------- */

/**
 * How long until the world sees a change. A new name shows up as soon as the provider publishes it; a changed one hides
 * behind caches for up to its old TTL; a delegation waits for the registry's next zone push and long-lived NS caches.
 */
export function propagationDelay(kind: 'new' | 'changed' | 'nameservers', seed: string, oldTtl = 300): Ms {
  const r = rng(`propagation:${seed}`);
  if (kind === 'new') return r.int(12, 95) * SECOND;
  if (kind === 'nameservers') return r.int(6 * 60, 38 * 60) * SECOND;
  return Math.round(r.float(0.3, 1) * Math.min(Math.max(oldTtl, 60), 3600)) * SECOND + r.int(5, 40) * SECOND;
}

/** Let's Encrypt answers within a minute or so once the domain points at the host. */
export const certificateDelay = (host: string): Ms =>
  rng(`cert:${host}`).int(18, 75) * SECOND + (host.split('.').length > 2 ? 0 : MINUTE / 6);
