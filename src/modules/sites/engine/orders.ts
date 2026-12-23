import { BrainError } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { findOrg, orgActor } from '@/world/orgs';
import {
  inventedOwner,
  mayChange,
  pageAt,
  pagesOn,
  placeOf,
  saveSiteChange,
  siteOf,
  sites,
  undoSiteChange
} from '@/world/sites';
import { announcePage } from './announce';
import { changeSite } from './change';
import { documentOfFront, makeFront } from './front';
import { newsroomOf } from './templates';
import { missingAt } from './there';
import { visit } from './invented/visit';
import type { ChangeOrder, Failure, Finished } from './change';
import type { PageOrder } from './announce';
import type { Id, Ms } from '@/contracts/common';
import type { SiteChange, SitePage } from '@/contracts/sites';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A new page is there: the home page and the list of news show it too. */
    'sites.front': { url: string; teaser: string };
    /** The real page was rebuilt and the old edits no longer fit. */
    'sites.redo': { id: Id };
  }
}

/** Pages we may not or cannot show. */
const CLOSED = /^(needs-js|forbidden|status|busy|download|tls|timeout|refused|robots)$/;
/** Of these, the ones where the site itself turned us away and is not asked again. */
const REFUSED = /^(forbidden|status|busy|refused|robots)$/;
/** Front pages that an app of this phone draws itself. Nobody would see a change of the real one. */
const DRAWN =
  /^(?:(?:huggingface|hf)\.co|(?:github|discord|x|twitter|youtube|linkedin|amazon|gofundme|google|paypal|chase|reddit)\.com|news\.ycombinator\.com)$/;
/** How long a new announcement stays on the front page, and how many of them there are at most. */
const FRESH: Ms = 45 * DAY;
const MOST_ON_FRONT = 2;

const lines = new Map<string, Promise<unknown>>();

/** One web team per site: two changes at once would each be designed on a page without the other. */
function inLine<T>(host: string, work: () => Promise<T>): Promise<T> {
  const turn = (lines.get(host) ?? Promise.resolve()).catch(() => {}).then(work);
  lines.set(host, turn);
  void turn.catch(() => {}).then(() => lines.get(host) === turn && lines.delete(host));
  return turn;
}

/** Everybody the directory knows can act, also when nobody has met them yet. */
function meet(host: string): void {
  const org = findOrg(host);
  if (org) orgActor(org);
}

async function onPage(order: ChangeOrder): Promise<Finished | Failure> {
  const { host } = placeOf(order.host);
  const path = order.path ?? '/';
  if (path === '/' && DRAWN.test(host)) return { error: 'needs-js' };
  const url = `https://${host}${path === '*' ? '/' : path}`;
  // A page of an invented site is not on the web: its web team gets it from the drawer.
  const invented = inventedOwner(host) && (await visit(url));
  if (!invented && pageAt(url)) return { error: 'this page exists only here and says what it says' };
  const done = await changeSite({ ...order, ...(invented && { html: invented.html }) });
  if ('change' in done || invented || path !== '/' || !CLOSED.test(done.error)) return done;
  // The front page cannot be shown to anybody here, so the web team works on the one that stands in for it.
  const front = await makeFront(host, order.byId, REFUSED.test(done.error));
  return changeSite({ ...order, html: documentOfFront(host, front) });
}

/** One line that says what the brief is about, for the strip above a front page this phone draws itself. */
const oneLine = (text: string): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= 120 ? clean : `${clean.slice(0, 118).replace(/\s+\S*$/, '')}…`;
};

/** Not everything on a site is news: a list of integrations stays where it is and grows. */
async function onStandingPage(order: ChangeOrder, url: string): Promise<SiteChange | null> {
  const { host, path } = placeOf(url);
  const now = pageAt(url);
  const told = await announcePage({
    host,
    byId: order.byId,
    brief: order.brief,
    kind: 'page',
    lane: order.lane,
    at: order.at,
    logos: [...(order.images ?? []), ...(now?.logos ?? [])]
      .filter((image, i, all) => all.findIndex(({ url: same }) => same === image.url) === i)
      .slice(0, 3),
    standing: { url, ...(now && { now: { title: now.title, body: now.body } }) }
  });
  if ('error' in told) return null;
  return saveSiteChange({
    host,
    path,
    byId: told.page.byId,
    at: order.at,
    summary: told.teaser.trim().slice(0, 240) || told.page.title,
    edits: [],
    brief: order.brief,
    images: order.images,
    agreementId: order.agreementId,
    until: order.until,
    pageUrl: url
  });
}

/** Whether the order is about a page that the real site does not have, or that exists only here. */
async function isOurs({ host, path, redo: again }: ChangeOrder): Promise<string | undefined> {
  const place = placeOf(`${placeOf(host).host}${path ?? '/'}`);
  if (again || path === '*' || place.path === '/' || inventedOwner(place.host)) return undefined;
  const url = `https://${place.host}${place.path}`;
  const own = pageAt(url);
  if (own) return own.kind === 'page' ? url : undefined;
  return (await missingAt(place.host, place.path)) ? url : undefined;
}

export function change(order: ChangeOrder): Promise<SiteChange | null> {
  const { host } = placeOf(order.host);
  meet(host);
  return inLine(host, async () => {
    const own = await isOurs(order);
    if (own) return onStandingPage(order, own);
    const result = await onPage(order);
    if ('change' in result) return result.change;
    if (!CLOSED.test(result.error) || order.redo || order.thereOnly) return null;
    const drawn = DRAWN.test(host);
    const told = await announcePage({
      ...order,
      logos: order.images,
      ...(drawn && { folder: '/partners/' }),
      brief: `${order.brief}\nThis page is itself the place where visitors see it: what is agreed above stands here from today, done and not planned. It names whom or what it is about and links there. What was paid for it and the terms of the contract are nobody's business and are left out.`,
      heroUrl: undefined
    });
    if ('error' in told) return null;
    const path = order.path && mayChange(order.byId, host, order.path) === true ? order.path : '/';
    return saveSiteChange({
      host,
      path,
      byId: told.page.byId,
      at: order.at,
      summary: told.teaser.trim().slice(0, 240) || told.page.title,
      edits: [],
      brief: order.brief,
      images: order.images,
      agreementId: order.agreementId,
      until: order.until,
      pageUrl: told.page.url,
      ...(drawn &&
        path === '/' && {
          banner: {
            text: oneLine(told.page.title),
            url: told.page.url,
            ...(order.images?.[0] && { image: order.images[0] })
          }
        })
    });
  });
}

export async function announce(order: PageOrder): Promise<SitePage | null> {
  const { host } = placeOf(order.host);
  meet(host);
  const result = await inLine(host, () => announcePage(order));
  if ('error' in result) return null;
  const { page, teaser } = result;
  if (!order.under)
    schedule('sites.front', { url: page.url, teaser }, { in: 20_000, key: `sites.front:${page.url}` });
  return page;
}

/** Tries again later while Claude is away; gives up on what cannot be done. */
export async function whileAwake<T>(work: () => Promise<T>, retryIn: Ms): Promise<T | { retryIn: Ms }> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof BrainError) || /^(refused|bad_output)$/.test(error.problem)) throw error;
    return { retryIn };
  }
}

/** Puts a page that was just published where the site shows its news. */
export async function putOnFront(url: string, teaser: string): Promise<void> {
  const page = pageAt(url);
  // After weeks that were skipped it still is the newest thing there, unless more has come since.
  const age = page ? clock.now() - page.publishedAt : Infinity;
  if (!page || age > FRESH) return;
  const site0 = siteOf(page.byId) ?? placeOf(url).host;
  if (age > 7 * DAY && pagesOn(site0).filter((one) => one.publishedAt > page.publishedAt).length >= 3) return;
  const site = siteOf(page.byId);
  const host = site && placeOf(url).host.endsWith(site) ? site : placeOf(url).host;
  const list = inventedOwner(host) ? undefined : (await newsroomOf(host).catch(() => null))?.list;
  const places = [
    {
      host,
      path: '/',
      brief:
        'the place where a visitor of this page meets the newest announcement without opening a menu: the one line near the top that announces something, rewritten for this, or else the news on the page'
    },
    ...(list ? [{ ...placeOf(list), brief: 'the list, as its newest entry' }] : [])
  ];
  for (const { host: where, path, brief } of places) {
    const there = sites
      .get()
      .changes.filter((one) => one.host === where && one.path === path && !one.endedAt);
    if (there.some(({ pageUrl }) => pageUrl === url)) continue;
    const done = await inLine(where, () =>
      onPage({
        host: where,
        path,
        byId: page.byId,
        brief: `We just published "${page.title}" (${url}). ${teaser}\nIt belongs in ${brief}, in the form the other entries have there, linked to its address. If the page has no such place, give it one line where a visitor of this page would look for it.`,
        images: page.heroUrl ? [{ url: page.heroUrl, alt: page.title }] : undefined,
        pageUrl: url,
        until: clock.now() + FRESH,
        quiet: true
      })
    );
    if ('error' in done) continue;
    if (path === '/')
      for (const { id } of there
        .filter(({ pageUrl, agreementId }) => pageUrl && !agreementId)
        .slice(MOST_ON_FRONT - 1))
        undoSiteChange(id);
  }
}

/** Designs a change again after the real page was rebuilt. */
export async function redo(id: Id): Promise<void | { retryIn: Ms }> {
  const old = sites.get().changes.find((one) => one.id === id);
  const now = clock.now();
  if (!old?.brief || old.endedAt || (old.until && old.until < now)) return;
  const done = await change({
    host: old.host,
    path: old.path,
    byId: old.byId,
    brief: old.brief,
    images: old.images,
    agreementId: old.agreementId,
    until: old.until,
    pageUrl: old.pageUrl,
    redo: id,
    quiet: true
  });
  // The page stays as it is until somebody has another try.
  if (!done) return { retryIn: 3 * DAY };
}

/** The browser found that nothing of a change fits the page any more. */
export function changeBroke(id: Id): void {
  const known = sites.get().changes.find((one) => one.id === id);
  if (known?.brief && clock.now() - known.at > 60_000)
    schedule('sites.redo', { id }, { in: 5000, key: `sites.redo:${id}` });
}
