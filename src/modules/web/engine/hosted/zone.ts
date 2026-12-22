import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { ownerName, propagationDelay } from '../dns';
import { accounts, editAccount } from './state';
import type { Answer } from '../dns';
import type { HostingAccount, ZoneRecord } from './state';
import type { Id, Ms } from '@/contracts/common';

/** The zones on the hosting company's own nameservers, which cPanel's Zone Editor changes. */

export const HOSTING_NS = ['dns1.namecheaphosting.com', 'dns2.namecheaphosting.com'];
export const isHostingNs = (ns: string): boolean => /^dns[12]\.namecheaphosting\.com\.?$/i.test(ns);

const TTL = 14_400;

/** Looks like a real public key: the same one for as long as the domain is on the account. */
export function dkimKey(seed: string): string {
  const r = rng(`dkim:${seed}`);
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'];
  return `v=DKIM1; k=rsa; p=MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA${Array.from({ length: 320 }, () => r.pick(letters)).join('')}IDAQAB`;
}

/** What cPanel writes into a new zone. */
export function defaultZone(domain: string, ip: string, at: Ms): ZoneRecord[] {
  const row = (type: ZoneRecord['type'], name: string, value: string, priority?: number): ZoneRecord => ({
    id: newId('zr'),
    zone: domain,
    type,
    name,
    value,
    ttl: TTL,
    liveAt: at,
    ...(priority !== undefined && { priority })
  });
  return [
    row('A', '@', ip),
    row('CNAME', 'www', domain),
    row('CNAME', 'mail', domain),
    row('A', 'ftp', ip),
    row('A', 'cpanel', ip),
    row('A', 'webmail', ip),
    row('MX', '@', 'mx1-hosting.jellyfish.systems', 5),
    row('MX', '@', 'mx2-hosting.jellyfish.systems', 10),
    row('MX', '@', 'mx3-hosting.jellyfish.systems', 20),
    row('TXT', '@', `v=spf1 +a +mx +ip4:${ip} include:spf.web-hosting.com ~all`),
    row('TXT', 'default._domainkey', dkimKey(domain))
  ];
}

const answer = (record: ZoneRecord): Answer => ({
  name: ownerName(record.name, record.zone),
  type: record.type,
  value:
    record.type === 'TXT'
      ? record.value
      : `${record.type === 'MX' ? `${record.priority ?? 0} ` : ''}${record.value.trim().toLowerCase().replace(/\.$/, '')}`,
  ttl: record.ttl
});

/** What the hosting nameservers answer: nothing for a domain no account here has. */
export function zoneRecords(domain: string, nameservers: string[], at: Ms): Answer[] {
  if (!nameservers.some(isHostingNs)) return [];
  const account = accounts().find((a) => a.zone.some((r) => r.zone === domain) && at >= a.readyAt);
  if (!account) return [];
  return [
    ...account.zone.filter((r) => r.zone === domain && r.liveAt <= at),
    ...account.staleZone.filter((s) => s.record.zone === domain && s.until > at).map((s) => s.record)
  ].map(answer);
}

/** Adds or changes a record. Resolvers keep the old answer until its time to live is over. */
export function saveRecord(accountId: Id, input: Omit<ZoneRecord, 'id' | 'liveAt'> & { id?: Id }): void {
  const now = clock.now();
  editAccount(accountId, (account) => {
    const before = account.zone.find(({ id }) => id === input.id);
    const id = before?.id ?? newId('zr');
    const seen = !!before && before.liveAt <= now;
    const record: ZoneRecord = {
      ...input,
      id,
      name: input.name.trim().replace(/\.$/, '') || '@',
      value: input.value.trim(),
      liveAt:
        now + propagationDelay(seen ? 'changed' : 'new', `${id}:${now}`, Math.min(before?.ttl ?? 300, 900))
    };
    if (seen) account.staleZone.push({ record: { ...before }, until: record.liveAt });
    account.zone = before ? account.zone.map((r) => (r.id === id ? record : r)) : [...account.zone, record];
    account.staleZone = account.staleZone.filter(({ until }) => until > now);
  });
}

export function deleteRecord(accountId: Id, recordId: Id): void {
  const now = clock.now();
  editAccount(accountId, (account) => {
    const record = account.zone.find(({ id }) => id === recordId);
    if (!record) return;
    account.zone = account.zone.filter(({ id }) => id !== recordId);
    if (record.liveAt <= now)
      account.staleZone.push({
        record: { ...record },
        until: now + propagationDelay('changed', `${recordId}:${now}`, Math.min(record.ttl, 900))
      });
  });
}

/** "Reset Zone": everything as on the first day. */
export function resetZone(account: HostingAccount, domain: string): void {
  editAccount(account.id, (a) => {
    a.zone = [
      ...a.zone.filter((r) => r.zone !== domain),
      ...defaultZone(domain, account.ip, clock.now() + 20_000)
    ];
  });
}

/** The address a server is known by. */
export const serverFor = (seed: string): { server: string; ip: string } => {
  const r = rng(`server:${seed}`);
  const n = 100 + (hash(seed) % 800);
  return {
    server: `server${n}.web-hosting.com`,
    ip: `198.54.${114 + (n % 13)}.${r.int(12, 249)}`
  };
};
