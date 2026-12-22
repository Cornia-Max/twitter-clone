import { ownedDomain, removeDns, setDns } from '../domains';
import { handle } from '../handlers';
import { names } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** Namecheap's redirect server. A host that points here is sent on to wherever its owner said. */
const SERVER = '162.255.119.254';

const labelOf = (host: string, domain: string): string =>
  host === domain ? '@' : host.slice(0, -domain.length - 1);

/** Sends `host` on to an address, with the record that makes it so. Returns what is wrong with it, or null. */
export function redirectTo(host: string, to: string, permanent: boolean): string | null {
  const domain = ownedDomain(host);
  if (!domain) return 'This domain is not in your account.';
  const target = /^https?:\/\//i.test(to.trim()) ? to.trim() : `https://${to.trim()}`;
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return 'Enter an address such as https://example.com.';
  }
  if (!url.hostname.includes('.')) return 'Enter an address such as https://example.com.';
  if (url.hostname === host) return 'A domain cannot be sent to itself.';
  const label = labelOf(host, domain.name);
  for (const record of domain.dns)
    if (record.name === label && ['A', 'AAAA', 'CNAME'].includes(record.type))
      removeDns(domain.id, record.id);
  setDns(domain.id, { type: 'A', name: label, value: SERVER, ttl: 300 });
  names.set((s) => {
    s.redirects ??= {};
    s.redirects[host] = { to: url.href, permanent };
  });
  return null;
}

export function stopRedirect(host: string): void {
  const domain = ownedDomain(host);
  const record = domain?.dns.find(
    ({ name, value }) => value === SERVER && name === labelOf(host, domain.name)
  );
  if (domain && record) removeDns(domain.id, record.id);
  names.set((s) => void delete s.redirects?.[host]);
}

export const startRedirects = (): Unsubscribe =>
  handle(SERVER, (request) => {
    const url = new URL(request.url);
    const target = names.get().redirects?.[url.hostname];
    const headers: Record<string, string> = { server: 'namecheap-nginx', 'content-type': 'text/plain' };
    if (!target) return Promise.resolve({ status: 404, headers, body: 'Not found\n' });
    // The path goes along when the target is a bare address, as on the real server.
    const bare = new URL(target.to).pathname === '/' && url.pathname !== '/';
    headers.location = bare ? new URL(url.pathname + url.search, target.to).href : target.to;
    return Promise.resolve({ status: target.permanent ? 301 : 302, headers, body: '' });
  });
