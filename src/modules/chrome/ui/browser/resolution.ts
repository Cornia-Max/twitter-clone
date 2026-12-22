import { useEffect, useState } from 'react';
import { bus } from '@/kernel/bus';
import { tryService } from '@/kernel/services';
import { findSite, isOnline, os } from '@/os/api';
import { existsHere } from '@/world/sites';
import { findArticle } from '../../press';
import type { Resolution } from '@/contracts/web';

export type Destination = Resolution | { kind: 'press'; url: string } | { kind: 'customer'; url: string };

/** Where an address leads right now. */
export function destinationOf(url: string): Destination {
  const { hostname, host } = new URL(url);
  if (!isOnline()) return { kind: 'offline', host, reason: 'ERR_INTERNET_DISCONNECTED' };
  // Written about the player under the address of a real newspaper. Everything else there is the real site.
  const article = findArticle(url);
  if (article?.provenance === 'simulated') return { kind: 'press', url };
  // Where a company keeps something about the player, "Sign in" on its website leads to it.
  if (tryService('customerArea')?.at(url)) return { kind: 'customer', url };
  const web = tryService('web');
  const found = web?.resolve(url);
  if (found) return found.kind === 'nxdomain' && existsHere(url) ? { kind: 'external', url } : found;
  const site = findSite(hostname);
  return site ? { kind: 'site', ...site, url } : { kind: 'external', url };
}

const same = (a: Destination, b: Destination): boolean => {
  const key = (d: Destination): string =>
    [
      d.kind,
      'projectId' in d && d.projectId,
      'reason' in d && d.reason,
      'site' in d && d.site.hosts[0],
      'url' in d && d.url
    ].join();
  return key(a) === key(b);
};

const WAITING = new Set(['offline', 'parked', 'nxdomain']);

/** The same, kept up to date: a deployment goes live, DNS spreads, the plane mode ends. */
export function useDestination(url: string, turn: number): Destination {
  const { quick } = os.use((s) => ({ quick: s.quick }));
  const [state, setState] = useState(() => ({ url, found: destinationOf(url) }));
  const found = state.url === url ? state.found : destinationOf(url);

  useEffect(() => {
    let current = true;
    const look = (): void => {
      if (!current) return;
      const next = destinationOf(url);
      setState((s) => (s.url === url && same(s.found, next) ? s : { url, found: next }));
    };
    look();
    // The first answer comes from memory; whether a name is registered at all takes a moment.
    void tryService('web')
      ?.lookup(url)
      .then(look, () => undefined);
    const stops = [
      bus.on('site.deployed', look),
      bus.on('domain.registered', look),
      bus.on('press.published', look),
      bus.on('customer.changed', look)
    ];
    return () => {
      current = false;
      stops.forEach((stop) => stop());
    };
  }, [url, turn, quick]);

  const waits = WAITING.has(found.kind);
  useEffect(() => {
    if (!waits) return;
    const timer = setInterval(() => setState({ url, found: destinationOf(url) }), 5000);
    return () => clearInterval(timer);
  }, [waits, url]);
  return found;
}
