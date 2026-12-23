import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { searchWikidata, wikidataCompany } from '@/mirror/wikidata';
import { employerActor, hostOf, isAddress, SHELVES } from './employers';
import { ORGS } from './orgs';
import type { Id } from '@/contracts/common';

/** Any organisation there is, by its name: what the phone knows at once, and what the open registers of the world know. */

export interface Hit {
  key: string;
  name: string;
  detail: string;
  domain?: string;
  /** Finds out who that is. Null when nothing reliable came up. */
  pick: () => Id | null | Promise<Id | null>;
}

export const plainName = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const SHELF = SHELVES.flatMap(({ title, items }) => items.map((item) => ({ ...item, about: title })));

/** At once, from what the phone knows. */
export function near(query: string): Hit[] {
  const wanted = plainName(query);
  if (!wanted) return [];
  const all = [
    ...SHELF.map(({ name, domain, about }) => ({ name, domain, detail: about })),
    ...ORGS.map(({ name, domain }) => ({ name, domain, detail: domain }))
  ];
  return all
    .filter(({ domain }, i) => all.findIndex((one) => one.domain === domain) === i)
    .filter(({ name, domain }) => plainName(name).includes(wanted) || plainName(domain).startsWith(wanted))
    .sort(
      (a, b) => Number(plainName(b.name).startsWith(wanted)) - Number(plainName(a.name).startsWith(wanted))
    )
    .slice(0, 5)
    .map(({ name, domain, detail }) => ({
      key: domain,
      name,
      domain,
      detail,
      pick: () => employerActor({ name, domain }).id
    }));
}

/** 'replit' as somebody types it is Replit. */
const written = (name: string): string =>
  /\p{Lu}/u.test(name) ? name : name.replace(/(^|\s)\p{L}/gu, (letter) => letter.toUpperCase());

const siteOf = async (name: string): Promise<string | null> => {
  const base = plainName(name);
  const hit = (await mirror.webSearch(`${name} official website`)).find(({ url }) =>
    plainName(new URL(url).hostname).includes(base.slice(0, 12))
  );
  return hit ? hostOf(hit.url) : null;
};

/** Everything else that exists: an address, an entry in the open register of the world, a name on the web. */
export async function far(query: string): Promise<Hit[]> {
  if (isAddress(query)) {
    const domain = hostOf(query);
    const base = domain.split('.').at(-2) ?? domain;
    return [
      {
        key: domain,
        name: domain,
        domain,
        detail: 'Website',
        pick: async () =>
          (await tryService('agency')?.meet(domain))?.id ??
          employerActor({ name: base[0].toUpperCase() + base.slice(1), domain }).id
      }
    ];
  }
  const entries = await searchWikidata(query);
  const hits = entries.slice(0, 8).map((entry): Hit => ({
    key: entry.id,
    name: entry.name,
    detail: entry.about,
    pick: async () => {
      const domain = hostOf((await wikidataCompany(entry.id))?.website ?? '') || (await siteOf(entry.name));
      return domain ? employerActor({ name: entry.name, domain, about: entry.about }).id : null;
    }
  }));
  if (hits.length) return hits;
  const pages = await mirror.wikiSearch(query, 5);
  if (pages.length)
    return pages.map((page): Hit => ({
      key: page.title,
      name: page.title,
      detail: page.snippet,
      pick: async () => {
        const domain = await siteOf(page.title);
        return domain ? employerActor({ name: page.title, domain, about: page.snippet }).id : null;
      }
    }));
  return [
    {
      key: `web:${query}`,
      name: query,
      detail: 'Look for its website',
      pick: async () => {
        const met = await tryService('agency')?.meet(query);
        if (met?.kind === 'org') return met.id;
        const domain = await siteOf(query);
        return domain ? employerActor({ name: written(query), domain }).id : null;
      }
    }
  ];
}
