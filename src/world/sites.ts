import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { actors, getActor } from './actors';
import { companies } from './company';
import { ownHost } from './desks';
import { controls } from './holdings';
import { findOrg, orgOf } from './orgs';
import type {} from '@/contracts/events';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { InventedSite, PageEdit, SiteChange, SiteFront, SitePage } from '@/contracts/sites';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The browser found that nothing of a change fits the real page any more, because that was rebuilt. */
    'site.outdated': { changeId: Id };
    /** The browser has laid a change over the real page, and it is to be seen there. */
    'site.fits': { changeId: Id };
  }
}

/** What organisations changed on their websites in this world, and the pages they added. */
export const sites = createSlice(
  'sites',
  () => ({
    /** Newest first. Ended ones stay as history. */
    changes: [] as SiteChange[],
    pages: {} as Record<string, SitePage>,
    /** Where a site really lives when its address forwards to another host: { 'spacexsi.com': 'x.ai' }. */
    moved: {} as Record<string, string>,
    /** Front pages that stand in for real ones which cannot be shown. Only kept while something is changed on them. */
    fronts: {} as Record<string, SiteFront>
  }),
  {
    compact: (s) => {
      const running = s.changes.filter(({ endedAt }) => !endedAt).slice(0, 200);
      const ended = s.changes.filter(({ endedAt }) => endedAt).slice(0, 80);
      return {
        ...s,
        changes: s.changes.filter((change) => running.includes(change) || ended.includes(change)),
        fronts: Object.fromEntries(
          Object.entries(s.fronts).filter(([host]) => running.some((change) => change.host === host))
        ),
        pages: Object.fromEntries(
          Object.entries(s.pages)
            .sort(([, a], [, b]) => b.publishedAt - a.publishedAt)
            .slice(0, 300)
        )
      };
    }
  }
);

/* ---------------------------------------------------- addresses --------------------------------------------------- */

const bareHost = (host: string): string => host.toLowerCase().replace(/^www\./, '');

/**
 * 'https://www.DeepSeek.com/news/?utm=1#top' → { host: 'deepseek.com', path: '/news' }. The English edition of a site is
 * the site: '/en' and '/en-us/' are its home page.
 */
export function placeOf(url: string): { host: string; path: string } {
  try {
    const { hostname, pathname } = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);
    const host = bareHost(hostname);
    const path = pathname
      .replace(/^\/en(?:[-_](?:us|gb))?(?=\/|$)/i, '')
      .replace(/\/(?:index\.html?)?\/*$/i, '');
    return { host: sites.get().moved[host] ?? host, path: path || '/' };
  } catch {
    return { host: '', path: '/' };
  }
}

const keyOf = (url: string): string => {
  const { host, path } = placeOf(url);
  return `${host}${path}`;
};

/** Remembers that `from` (the home page of an organisation) forwards to the host of `to`. */
export function noteForward(from: string, to: string): void {
  const landed = bareHost(new URL(to).hostname);
  const { host, path } = placeOf(from);
  // Short links and pages that lead to a stranger do not make the stranger theirs.
  if (path !== '/' || !(findOrg(host) ?? ownerOf(host)) || findOrg(landed) || ownerOf(landed)) return;
  if (!host || landed === host || landed.endsWith(`.${host}`) || host.endsWith(`.${landed}`)) return;
  if (sites.get().moved[landed] !== host) sites.set((s) => void (s.moved[landed] = host));
}

/* ------------------------------------------------- who may change what -------------------------------------------- */

/** Information people rely on: never altered, by nobody. */
const AUTHORITY =
  /(^|\.)(gov|mil|int|gouv|gob|govt|go|gc)(\.[a-z]{2})?$|(^|\.)(europa\.eu|un\.org|bund\.de|admin\.ch|canada\.ca|bundesregierung\.de|elysee\.fr|uscourts\.gov|who\.int|redcross\.org)$/i;
const REFERENCE =
  /(^|\.)(wikipedia|wikimedia|wikidata|wiktionary|wikinews|britannica|merriam-webster|dictionary|archive|snopes|factcheck|politifact|webmd|mayoclinic|medlineplus|arxiv|nature|science|pubmed|scholar\.google)\.[a-z.]{2,6}$/i;
const PRESS =
  /(^|\.)(bbc|cnn|nytimes|washingtonpost|wsj|ft|economist|reuters|apnews|bloomberg|theguardian|guardian|independent|telegraph|times|thetimes|dailymail|mirror|npr|pbs|abcnews|cbsnews|nbcnews|foxnews|msnbc|cnbc|usatoday|latimes|politico|axios|theatlantic|newyorker|time|newsweek|forbes|fortune|businessinsider|techcrunch|theverge|wired|arstechnica|engadget|zdnet|cnet|404media|theinformation|semafor|lemonde|lefigaro|liberation|spiegel|zeit|faz|sueddeutsche|welt|bild|tagesschau|heise|golem|elpais|elmundo|corriere|repubblica|nzz|derstandard|aljazeera|scmp|nikkei|asahi|jamaica-gleaner|jamaicaobserver)\.[a-z.]{2,6}$/i;
const PRESS_WORDS = /\b(newspaper|magazine|news (?:site|agency|outlet|channel)|broadcaster|encyclop\w+)\b/i;

/** Sites that mostly consist of what other people put there. Their owner may change the front and the brochure only. */
const PLATFORM =
  /(^|\.)(github\.com|gitlab\.com|huggingface\.co|x\.com|twitter\.com|reddit\.com|youtube\.com|tiktok\.com|instagram\.com|facebook\.com|linkedin\.com|medium\.com|substack\.com|gofundme\.com|amazon\.com|ebay\.com|etsy\.com|ycombinator\.com|producthunt\.com|stackoverflow\.com|spotify\.com|pinterest\.com|tumblr\.com|twitch\.tv|patreon\.com|kickstarter\.com)$/i;
const BROCHURE =
  /^\/(about|pricing|prices|enterprise|features?|products?|solutions|company|newsroom|news|blog|careers|jobs|press|security|customers|business|premium|mobile|download|partners|sponsors|compute|inference-endpoints|learn|contact)(\/|$)/i;
const ARTICLE =
  /^\/(?:[\w-]+\/)?(news|blog|newsroom|press|press-releases?|stories|articles?|posts?|announcements?|research|engineering|index)\/[^/]+/i;

/** Somebody's own words, with their name on it, are not a company's to rewrite. */
export const isArticlePath = (path: string): boolean => ARTICLE.test(path);

/** The organisation or invented person a host belongs to, as far as this world knows them. */
export function ownerOf(host: string): Actor | undefined {
  const wanted = placeOf(host).host;
  const org = findOrg(wanted);
  const all = Object.values(actors.get().byId);
  if (org) return all.find((actor) => isInstitution(actor) && orgOf(actor)?.domain === org.domain);
  const owns = (actor: Actor): boolean => {
    const site = actor.website && ownHost(actor.website);
    return !!site && (wanted === site || wanted.endsWith(`.${site}`));
  };
  const writesFrom = (actor: Actor): boolean => {
    const site = siteOf(actor.id);
    return !!site && (wanted === site || wanted.endsWith(`.${site}`));
  };
  return (
    all.find((actor) => isInstitution(actor) && owns(actor)) ??
    all.find((a) => !a.real && owns(a)) ??
    all.find((a) => (isOwnStage(a, wanted) || (isInstitution(a) && a.real)) && writesFrom(a))
  );
}

/** A star's own site carries their name and is run like a business. What else a profile links to is somebody else's. */
export function isOwnStage({ kind, simulatable, name }: Actor, host: string): boolean {
  if (kind !== 'public_figure' || !simulatable) return false;
  const called = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const [base] = placeOf(host)
    .host.replace(/[^a-z0-9.]/g, '')
    .split('.')
    .slice(-2);
  return called.length > 3 && base.length > 3 && (base.includes(called) || called.includes(base));
}

const isInstitution = ({ kind }: Actor): boolean => kind === 'org' || kind === 'service';

/**
 * Only whoever owns a site may change it, and only what is theirs to change. `true`, or the reason why not.
 * `byId` is the organisation's actor, or 'player' (or one of their companies) for a company the player controls.
 */
export function mayChange(byId: Id, host: string, path = '/'): true | string {
  const place = placeOf(host);
  if (!place.host.includes('.')) return 'that is not a website';
  const org = findOrg(place.host);
  if (AUTHORITY.test(place.host) || org?.sector === 'government' || org?.sector === 'regulator')
    return 'official information of an authority stays as it is';
  if (REFERENCE.test(place.host)) return 'a work of reference stays as it is';
  if (org?.sector === 'media' || PRESS.test(place.host)) return 'a newspaper stays as it is';

  const owner = ownerOf(place.host);
  if (owner?.real && PRESS_WORDS.test(`${owner.bio ?? ''} ${owner.headline ?? ''}`))
    return 'a newspaper stays as it is';
  const by = getActor(byId);
  if (by?.real && !isInstitution(by) && !isOwnStage(by, place.host))
    return 'the page of a private person stays as it is';
  const own =
    byId === `org:${place.host}` || (!!org && byId === `org:${org.domain}`) || (!!owner && owner.id === byId);
  const byPlayer = byId === 'player' || byId in companies.get().items;
  const bought = byPlayer && ((!!owner && controls(owner.id)) || (!!org && controls(`org:${org.domain}`)));
  if (!own && !bought) return `${place.host} belongs to somebody else`;

  if (owner && !owner.real) return true;
  if (PLATFORM.test(place.host) && path !== '/' && !BROCHURE.test(path))
    return 'what other people published there is not theirs to change';
  if (path !== '*' && isArticlePath(path) && !sites.get().pages[`${place.host}${path}`])
    return 'a published article stays as it was written';
  return true;
}

/* ------------------------------------------------------ changes --------------------------------------------------- */

/** Throws when `byId` may not change this page (see `mayChange`). */
export function saveSiteChange(input: Omit<SiteChange, 'id' | 'at'> & { id?: Id; at?: Ms }): SiteChange {
  const allowed = mayChange(input.byId, input.host, input.path);
  if (allowed !== true) throw new Error(`${input.byId} cannot change ${input.host}${input.path}: ${allowed}`);
  const change: SiteChange = {
    ...input,
    host: placeOf(input.host).host,
    id: input.id ?? newId('site'),
    at: input.at ?? clock.now()
  };
  sites.set((s) => void (s.changes = [change, ...s.changes.filter(({ id }) => id !== change.id)]));
  bus.emit('site.changed', { host: change.host, change });
  return change;
}

/** Takes a change down again. It stays in the site's history. */
export function undoSiteChange(id: Id): void {
  const change = sites.get().changes.find((c) => c.id === id && !c.endedAt);
  if (!change) return;
  sites.set((s) => {
    const item = s.changes.find((c) => c.id === id);
    if (item) item.endedAt = clock.now();
  });
  bus.emit('site.changed', { host: change.host });
}

/** Takes down everything a contract had put up, there and nowhere else. */
export function undoForAgreement(agreementId: Id): SiteChange[] {
  const affected = sites.get().changes.filter((c) => c.agreementId === agreementId && !c.endedAt);
  for (const { id } of affected) undoSiteChange(id);
  return affected;
}

export function publishPage(input: Omit<SitePage, 'publishedAt'> & { publishedAt?: Ms }): SitePage {
  const page: SitePage = { ...input, publishedAt: input.publishedAt ?? clock.now() };
  const { host, path } = placeOf(page.url);
  // A page of their own does not exist yet, so the rule about finished articles does not apply to it.
  const allowed = mayChange(page.byId, host, isArticlePath(path) ? '/' : path);
  if (allowed !== true) throw new Error(`${page.byId} cannot publish on ${host}: ${allowed}`);
  sites.set((s) => void (s.pages[keyOf(page.url)] = page));
  bus.emit('site.changed', { host, page });
  return page;
}

/** A page of theirs that is gone again. */
export function removePage(url: string): void {
  if (!pageAt(url)) return;
  sites.set((s) => void delete s.pages[keyOf(url)]);
  bus.emit('site.changed', { host: placeOf(url).host });
}

/** What stands in for the front page of a real site that cannot be shown. */
export const frontOf = (host: string): SiteFront | undefined => sites.get().fronts[placeOf(host).host];
export const keepFront = (host: string, front: SiteFront): void =>
  sites.set((s) => void (s.fronts[placeOf(host).host] = front));

export const pageAt = (url: string): SitePage | undefined => sites.get().pages[keyOf(url)];
/** Pages an organisation added, its news and documentation hosts included. Newest first. */
export function pagesOn(host: string): SitePage[] {
  const wanted = placeOf(host).host;
  return Object.values(sites.get().pages)
    .filter(({ url }) => {
      const there = placeOf(url).host;
      return there === wanted || there.endsWith(`.${wanted}`);
    })
    .sort((a, b) => b.publishedAt - a.publishedAt);
}

const live = (change: SiteChange, at: Ms): boolean =>
  change.at <= at && (!change.until || change.until > at) && (!change.endedAt || change.endedAt > at);

/** Oldest first: later changes build on earlier ones. `at` looks at an earlier version of the page. */
export function changesOn(url: string, all: SiteChange[] = sites.get().changes, at?: Ms): SiteChange[] {
  const { host, path } = placeOf(url);
  const when = at ?? clock.now();
  return all
    .filter(
      (change) => change.host === host && (change.path === '*' || change.path === path) && live(change, when)
    )
    .reverse();
}

/** Everything that ever changed on a site in this world, newest first, with whether it is still up. */
export function versionsOf(host: string): { change: SiteChange; live: boolean }[] {
  const wanted = placeOf(host).host;
  const now = clock.now();
  return sites
    .get()
    .changes.filter((change) => change.host === wanted)
    .map((change) => ({ change, live: live(change, now) }));
}

/** The edits of some changes as one list for the page, each marked with the change it belongs to. */
export const editsOf = (changes: SiteChange[]): PageEdit[] =>
  changes.flatMap(({ id, edits }) => edits.map((edit) => ({ ...edit, group: id })));

export function useSite(url: string): { changes: SiteChange[]; page?: SitePage } {
  const { all, page } = sites.use((s) => ({ all: s.changes, page: s.pages[keyOf(url)] }));
  return { changes: changesOn(url, all), page };
}

/* -------------------------------------------------- the invented web --------------------------------------------- */

/** Websites of people and companies that exist only here. Their pages are files in the volume 'invented_web'. */
export const inventedWeb = createSlice(
  'inventedWeb',
  () => ({
    items: {} as Record<string, InventedSite>,
    /** What the owner has settled in conversations before anybody opened the site, by host. */
    said: {} as Record<string, string[]>
  }),
  {
    compact: (s) => ({
      items: Object.fromEntries(
        Object.entries(s.items)
          .sort(([, a], [, b]) => b.createdAt - a.createdAt)
          .slice(0, 250)
      ),
      said: Object.fromEntries(Object.entries(s.said ?? {}).slice(-250))
    })
  }
);

const FREEMAIL =
  /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|web|zoho|fastmail|tutanota|mail|hey|qq|163|naver)\.[a-z.]{2,6}$/i;

const mailHost = (actor: Actor): string => actor.handles.email?.toLowerCase().split('@').pop() ?? '';

/**
 * The invented organisation or person whose site a host is: by their website, or by the mail address of somebody who
 * works there. Undefined for every real organisation, whoever claims to write from it.
 */
export function inventedOwner(host: string): Actor | undefined {
  const wanted = placeOf(host).host;
  if (!wanted.includes('.') || FREEMAIL.test(wanted) || findOrg(wanted)) return undefined;
  const known = inventedWeb.get().items[wanted];
  const all = Object.values(actors.get().byId);
  const byId = known && getActor(known.ownerId);
  if (byId) return byId;
  const at = (actor: Actor): boolean =>
    (!!actor.website && ownHost(actor.website) === wanted) || mailHost(actor) === wanted;
  const there = all.filter(at);
  if (there.some(({ real }) => real)) return undefined;
  return (
    there.find((actor) => isInstitution(actor)) ??
    there.find(({ website }) => website && ownHost(website) === wanted) ??
    there[0]
  );
}

export const inventedSite = (host: string): InventedSite | undefined =>
  inventedWeb.get().items[placeOf(host).host];

/** Something settled about an invented owner that their site must not contradict: a price, a rule, opening hours. */
export function siteSays(url: string, facts: string[]): void {
  const { host } = placeOf(url);
  if (!facts.length || !inventedOwner(host)) return;
  inventedWeb.set((s) => {
    const list = s.items[host]?.facts ?? ((s.said ??= {})[host] ??= []);
    for (const fact of facts) if (!list.includes(fact)) list.push(fact);
  });
}

/** Host of somebody's website, real or invented. For invented ones without any use `service('sites').openSite(id)`. */
export function siteOf(actorId: Id): string | undefined {
  const actor = getActor(actorId);
  if (!actor) return undefined;
  const own = actor.website && ownHost(actor.website);
  if (own) return own;
  const host = mailHost(actor);
  return host && !FREEMAIL.test(host) && (actor.real || inventedOwner(host)) ? host : undefined;
}

/**
 * Does this address lead somewhere that only exists in this world? Ask before a host is declared dead: name servers,
 * `curl`, link previews and search results. <LivePage> already knows.
 */
export const existsHere = (url: string): boolean => !!pageAt(url) || !!inventedOwner(placeOf(url).host);
