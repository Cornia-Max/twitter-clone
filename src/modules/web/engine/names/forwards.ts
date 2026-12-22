import { accountsState } from '@/world/accounts';
import { dig, ownedDomain, removeDns, setDns } from '../domains';
import { names } from './state';
import type { DnsRecord, DomainRecord } from '@/contracts/web';

/* Free email forwarding at Namecheap: its servers take the mail of a domain and send it on to an address elsewhere. */

const SERVERS = [10, 10, 10, 15, 20].map(
  (priority, i) => `${priority} eforward${i + 1}.registrar-servers.com`
);
const SPF = 'v=spf1 include:spf.efwd.registrar-servers.com ~all';
const isForwarder = (value: string): boolean => /eforward\d\.registrar-servers\.com\.?$/i.test(value);
/** Everything about mail at the top of a domain: only one provider can take it. */
const isMail = ({ type, name, value }: DnsRecord): boolean =>
  name === '@' && (type === 'MX' || (type === 'TXT' && /spf1/i.test(value)));

export const forwardsOf = (domain: string): [address: string, to: string][] =>
  Object.entries(names.get().forwards ?? {}).filter(([address]) => address.endsWith(`@${domain}`));

/** Another mail service that would stop working. */
export const otherMail = ({ dns }: DomainRecord): boolean =>
  dns.some((r) => r.type === 'MX' && isMail(r) && !isForwarder(r.value));

/** `alias` may be `*`, for every name that has no forwarder of its own. Returns what is wrong with it, or null. */
export function forwardMail(domain: DomainRecord, alias: string, to: string): string | null {
  const name = alias.trim().toLowerCase().split('@')[0];
  const target = to.trim().toLowerCase();
  if (!/^([a-z0-9]+([._+-][a-z0-9]+)*|\*)$/.test(name)) return 'Enter an alias such as hello.';
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(target)) return 'Enter the full address the mail should go to.';
  const address = `${name}@${domain.name}`;
  if (target === address) return 'An address cannot be forwarded to itself.';
  if (!domain.dns.some(({ value }) => isForwarder(value))) {
    for (const old of domain.dns) if (isMail(old)) removeDns(domain.id, old.id);
    for (const value of SERVERS) setDns(domain.id, { type: 'MX', name: '@', value, ttl: 1800 });
    setDns(domain.id, { type: 'TXT', name: '@', value: SPF, ttl: 1800 });
  }
  names.set((s) => void ((s.forwards ??= {})[address] = target));
  return null;
}

export function stopForward(address: string): void {
  names.set((s) => void delete s.forwards?.[address]);
  const domain = ownedDomain(address.split('@')[1]);
  if (!domain || forwardsOf(domain.name).length) return;
  for (const record of domain.dns)
    if (isForwarder(record.value) || record.value === SPF) removeDns(domain.id, record.id);
}

/** Whether the forwarding servers have nowhere of the player's to send the mail for an address. */
export function isLost(address: string): boolean {
  const wanted = address.toLowerCase();
  const domain = wanted.split('@')[1] ?? '';
  if (!ownedDomain(domain) || !dig(domain, 'MX').some(({ value }) => isForwarder(value))) return false;
  const { forwards = {} } = names.get();
  const to = forwards[wanted] ?? forwards[`*@${domain}`];
  return !Object.values(accountsState.get().accounts).some(
    ({ service, email }) => service === 'google' && !!to && email?.toLowerCase() === to
  );
}
