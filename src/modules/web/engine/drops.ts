import { bus } from '@/kernel/bus';
import { MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { releaseTime } from './dns';
import { giveAway, ownedDomain } from './domains';
import { appraise } from './names/appraise';
import { registrations, traffic, web } from './state';
import type {} from '@/contracts/events';
import type { DomainRecord } from '@/contracts/web';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/**
 * Names the player let go. Traders have programs that wait for the second in which the registry deletes a name: one that
 * is worth something, or that people still type in, is gone at once. The others stay free for anybody, the player too.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.domain.drop': { domainId: Id };
  }
}

const visitsTo = (name: string): number =>
  Object.values(web.get().projects)
    .filter(({ domains }) => domains.some((d) => d.name === name || d.name.endsWith(`.${name}`)))
    .flatMap(({ id }) => Object.values(traffic.get().byProject[id]?.buckets ?? {}))
    .reduce((sum, { visitors }) => sum + visitors, 0);

/** 0..1: how surely somebody is waiting for this name. */
export function wantedAt(domain: DomainRecord, at: Ms): number {
  const [worth, visits] = [appraise(domain.name, domain.registeredAt, at), visitsTo(domain.name)];
  return 1 - (1 - (0.97 * worth) / (worth + 700)) * (1 - (0.9 * visits) / (visits + 4000));
}

const expectDrop = (domain: DomainRecord): void => {
  if (domain.releasedAt === undefined)
    schedule(
      'web.domain.drop',
      { domainId: domain.id },
      { at: releaseTime(domain) + MINUTE, key: `web.domain.drop:${domain.id}` }
    );
};

export function startDrops(): Unsubscribe[] {
  return [
    bus.on('world.booted', () => Object.values(web.get().domains).forEach(expectDrop)),
    bus.on('domain.registered', expectDrop),
    onTask('web.domain.drop', ({ domainId }, { at }) => {
      const domain = web.get().domains[domainId];
      if (!domain || domain.releasedAt !== undefined) return;
      // Renewed since: another day.
      if (releaseTime(domain) > at) return expectDrop(domain);
      if (ownedDomain(domain.name)) return;
      const r = rng(`drop:${domainId}:${domain.expiresAt}`);
      if (!r.chance(wantedAt(domain, at))) return;
      giveAway(domainId, undefined, at);
      registrations.set((s) => {
        s.names[domain.name] = {
          registered: true,
          registrar: r.pick(['DropCatch.com', 'NameBright', 'SnapNames']),
          createdAt: at,
          nameservers: r.pick([
            ['ns1.afternic.com', 'ns2.afternic.com'],
            ['ns1.namebrightdns.com', 'ns2.namebrightdns.com'],
            ['ns1.sedoparking.com', 'ns2.sedoparking.com']
          ]),
          at
        };
      });
    })
  ];
}
