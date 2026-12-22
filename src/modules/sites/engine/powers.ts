import { clock, DAY } from '@/kernel/clock';
import { inventedOwner, mayChange, siteOf, sites } from '@/world/sites';
import { announce, change } from './orders';
import type { Actor } from '@/contracts/actors';
import type { AbilityArgs } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { SitePage } from '@/contracts/sites';
import type { Power } from '@/world/powers';

/** Nobody rebuilds their website all day. Contracts do not count: what was signed gets done. */
const PER_DAY = 2;

export function spentToday(actorId: Id): number {
  const since = clock.now() - DAY;
  const { changes, pages } = sites.get();
  return (
    changes.filter(
      ({ byId, at, agreementId, pageUrl }) => byId === actorId && at > since && !agreementId && !pageUrl
    ).length +
    Object.values(pages).filter(({ byId, publishedAt }) => byId === actorId && publishedAt > since).length
  );
}

const short = (text: string): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 180 ? `${clean.slice(0, 180).trimEnd()}…` : clean;
};

const kindOf = (text: string): SitePage['kind'] =>
  /outage|incident|status|apolog|breach|recall/i.test(text)
    ? 'notice'
    : /terms|policy|legal|lawsuit|privacy/i.test(text)
      ? 'legal'
      : 'announcement';

/** An organisation with a website can change it, and say something on it. Theirs only: `mayChange` decides. */
export function websitePowers(actor: Actor): Power[] {
  if (!actor.simulatable || (actor.kind !== 'org' && actor.kind !== 'service')) return [];
  const host = siteOf(actor.id);
  if (!host || mayChange(actor.id, host) !== true) return [];
  const allow = ({ text }: AbilityArgs): true | string => {
    if (!text || text.trim().length < 12) return 'the web team needs to know what to change';
    return spentToday(actor.id) < PER_DAY ? true : 'the web team is busy with what was ordered today';
  };
  return [
    {
      id: 'change_website',
      what: `change your own website ${host}: put a partner, product, price, notice or correction on it, or take something off. Most things need no change. text: what should be different and on which page if not the home page ('/pricing: ...'), with every name, number and address that has to appear`,
      public: true,
      weight: 0.35,
      announces: true,
      allow,
      run: async ({ text = '' }, moment) => {
        const [, path] = /^\s*(\/[\w/-]*)\s*:/.exec(text) ?? [];
        const allowed = path && mayChange(actor.id, host, path) === true ? path : '/';
        const done = await change({
          host,
          path: allowed,
          byId: actor.id,
          brief: text,
          lane: 'ambient',
          at: moment?.at
        });
        return done ? `${actor.name} changed ${done.host}: ${short(done.summary)}` : '';
      }
    },
    {
      id: 'publish_page',
      what: `publish a page in the news section of your own website ${host}${inventedOwner(host) ? '' : ', in the layout of your real announcements'}: for what deserves an official statement. text: what the page has to say, with every fact, name and number; nothing that did not happen`,
      public: true,
      weight: 0.4,
      announces: true,
      allow,
      run: async ({ text = '' }, moment) => {
        const page = await announce({
          host,
          byId: actor.id,
          brief: text,
          kind: kindOf(text),
          lane: 'ambient',
          at: moment?.at
        });
        return page ? `${actor.name} published "${page.title}" on ${host}.` : '';
      }
    }
  ];
}
