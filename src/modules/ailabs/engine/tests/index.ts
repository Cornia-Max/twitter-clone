import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, isScheduled, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { notify } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { findOrg, orgActor } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { placeOf, saveSiteChange, sites, undoSiteChange } from '@/world/sites';
import { chairOf } from '../inside/lab';
import { takeOffSite } from '../race/artificial-analysis';
import { labEntry } from '../race/labs';
import { addResults, modelById, race } from '../race/state';
import { testDeskPowers } from './desk';
import { SITE_IDS, SITES } from './sites';
import { foundBy, tests } from './state';
import { dueAt } from './when';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { LabModel } from '@/contracts/race';
import type { PageEdit } from '@/contracts/sites';
import type { Found, SiteId } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A test site gets to a model of this world. `quiet`: it came out before anybody kept a list, so nothing is said. */
    'ailabs.test': { modelId: string; site: SiteId; at: Ms; quiet?: boolean };
    /** Saved by an earlier version: Artificial Analysis had published its numbers already. */
    'ailabs.listed': { modelId: string; at: Ms };
  }
}

const RETRY = 40 * MINUTE;
/** Longer than this without a network, and the site turns to newer models. A skipped month is over in a minute and no reason. */
const PATIENCE = 60 * DAY;
/** What came to light later than this is no news any more: it stands on the page with its date, and nobody makes a fuss. */
const STALE = 12 * HOUR;
/** More on one page and the real models disappear between them. */
const MOST = 30;

const keyOf = (modelId: string, site: SiteId): string => `ailabs.test:${site}:${modelId}`;
const prefixOf = (site: SiteId): string => `tests:${site}:`;

/**
 * A model a lab of this world released. What the player made themselves is never one of them: nobody knows how good that
 * is, and only a program that ran could say so.
 */
const isTestable = (model: LabModel): boolean =>
  model.provenance === 'simulated' && !model.artifactId && !!labEntry(model.labId);

/* ----------------------------------------------------- the calendar ----------------------------------------------- */

const setDue = (modelId: string, site: SiteId, at: Ms | null): void =>
  tests.set((s) => void (s.due = { ...s.due, [modelId]: { ...s.due[modelId], [site]: at } }));

/** A site gets to a model on this day, and not on the one it had in mind before. */
export function bringTo(modelId: string, site: SiteId, at: Ms, quiet?: boolean): void {
  setDue(modelId, site, at);
  schedule('ailabs.test', { modelId, site, at, quiet }, { at, key: keyOf(modelId, site) });
}

function planFor(model: LabModel, quiet = false): void {
  if (!isTestable(model)) return;
  const known = tests.get().due[model.id] ?? {};
  for (const site of SITE_IDS) {
    if (known[site] !== undefined) continue;
    // Handing something in is up to whoever runs the lab.
    const at = site === 'swe' && chairOf(model.labId) ? null : dueAt(model, site);
    // One that was on the market before there was a calendar, and whose day has not come yet, is treated like any other.
    if (at === null) setDue(model.id, site, null);
    else bringTo(model.id, site, at, quiet && at < clock.now());
  }
}

/* ------------------------------------------------------ the pages ------------------------------------------------- */

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Everything a site has tested and still shows, oldest first. */
export const listedOn = (site: SiteId): { model: LabModel; found: Found }[] =>
  Object.entries(tests.get().found)
    .flatMap(([id, by]) => {
      const model = modelById(id);
      const found = by[site];
      return model && found && !model.retiredAt ? [{ model, found }] : [];
    })
    .sort((a, b) => a.found.at - b.found.at)
    .slice(-MOST);

/** Lays everything a site has tested over its real pages: one change for every page, however many models there are. */
function redraw(site: SiteId): void {
  const { host, pages } = SITES[site];
  const org = findOrg(host);
  if (!pages || !org) return;
  const listed = listedOn(site);
  const wanted = new Map(pages(listed).map((page) => [idOf(site, page), page]));
  const up = sites.get().changes.filter(({ id, endedAt }) => id.startsWith(prefixOf(site)) && !endedAt);
  const now = clock.now();
  for (const { id, until } of up) if (!wanted.has(id) || (until && until < now)) undoSiteChange(id);
  const newest = listed.at(-1);
  if (!newest) return;
  for (const [id, page] of wanted) {
    if (page.until && page.until < now) continue;
    if (same(up.find((change) => change.id === id)?.edits, page.edits)) continue;
    saveSiteChange({
      ...page,
      id,
      host,
      byId: orgActor(org).id,
      at: newest.found.at,
      summary: newest.model.unmeasured
        ? `${newest.model.name} is listed. It has not been evaluated yet.`
        : `${newest.model.name} was tested and stands beside the other models.`
    });
  }
}
const idOf = (site: SiteId, { path, until }: { path: string; until?: Ms }): string =>
  `${prefixOf(site)}${path}${until ? ':news' : ''}`;

/* ------------------------------------------------------- testing -------------------------------------------------- */

/** One site tests one model and puts it on its page. False: not now. */
async function test(modelId: string, site: SiteId, at: Ms, quiet: boolean): Promise<boolean> {
  const here = SITES[site];
  // Measured now: while time is being skipped, the clock goes on during the question.
  const late = clock.now() - at > STALE;
  const before = modelById(modelId);
  if (!before) return true;
  const result = await here.test(before, at).catch(() => null);
  if (!result) return false;
  const { path } = placeOf(here.url);
  const page = here.pages?.([{ model: before, found: { ...result, at } }]).find((one) => one.path === path);
  // A page that was rebuilt cannot carry it, and then nobody claims that it does.
  if (page && !(await fits(here.url, page.edits).catch(() => false))) return false;
  // Meanwhile it may have been listed by somebody else's doing, or reality has a model of that name.
  const model = race.get().sims.some(({ id }) => id === modelId) && modelById(modelId);
  if (!model || foundBy(modelId, site)) return true;
  const found: Found = { ...result, at };
  tests.set((s) => {
    s.found = { ...s.found, [modelId]: { ...s.found[modelId], [site]: found } };
  });
  redraw(site);

  const { title, facts, results } = here.report(model, found);
  const by = here.name;
  const fresh = !model.results?.some((entry) => entry.by === by);
  if (results?.length && fresh) addResults(modelId, results);
  const org = findOrg(here.host);
  // That a list has one more line is no news.
  if (org && (quiet || late || !fresh || model.unmeasured))
    record({
      text: facts,
      who: [orgActor(org).id],
      public: true,
      weight: 0.2,
      at,
      key: `tested:${site}:${modelId}`
    });
  else if (org)
    publishHeadline({
      title,
      facts,
      kind: 'research',
      about: 'rival',
      actorId: orgActor(org).id,
      importance: clamp((labEntry(model.labId)?.fame ?? 0.3) * 0.35, 0.08, 0.35),
      url: here.url,
      at,
      tags: ['ai', 'benchmark', model.labId]
    });
  if (!quiet) tellMaker(model, site, found, facts);
  return true;
}

/** Whoever runs the lab hears of the first site that lists the model. Its people see every one of them. */
function tellMaker(model: LabModel, site: SiteId, { at, place }: Found, facts: string): void {
  const chair = chairOf(model.labId);
  if (!chair) return;
  const { name, url } = SITES[site];
  tryService('slack')?.post({
    companyId: chair.companyId,
    about: 'product releases models research',
    app: 'Releases',
    text: `*${model.name}* is on ${name}${place ? `, number ${place}` : ''}.`,
    card: { title: name, url, text: facts },
    at
  });
  if (tests.get().told.includes(model.id)) return;
  tests.set((s) => void (s.told = [model.id, ...s.told]));
  notify({
    appId: 'lab',
    title: `${model.name} is on ${name}`,
    body: place
      ? `Number ${place} of all models. Tap to see every test site.`
      : 'Tap to see every test site.',
    path: `/${model.labId}/products`,
    group: `tests:${model.id}`,
    at
  });
}

/** The lab hands a model in. Checking the run takes a day or two. */
export function handIn(modelId: string): void {
  const model = modelById(modelId);
  if (
    !model ||
    !isTestable(model) ||
    model.unmeasured ||
    foundBy(modelId, 'swe') ||
    tests.get().due[modelId]?.swe
  )
    return;
  bringTo(modelId, 'swe', clock.now() + Math.round(rng(`${modelId}:handed-in`).float(1, 2) * DAY));
}

/** Somebody there decided not to wait for its turn. Returns what they found, or '' when it did not work out. */
export async function testNow(modelId: string, site: SiteId, at: Ms): Promise<string> {
  if (foundBy(modelId, site)) return '';
  cancelTask(keyOf(modelId, site));
  setDue(modelId, site, at);
  if (!(await test(modelId, site, at, false))) {
    bringTo(modelId, site, clock.now() + RETRY);
    return '';
  }
  const [model, found] = [modelById(modelId), foundBy(modelId, site)];
  return model && found ? SITES[site].report(model, found).facts : '';
}

/* ------------------------------------------------- keeping it in order -------------------------------------------- */

let seen: { sims: LabModel[]; all: string } | undefined;

/**
 * Models that came out before there was a calendar are entered once, with the days that fit them. What is gone (reality
 * has a model of that name by now) disappears from every list, and what changed its price or its page is drawn again.
 */
export function tidyLists(): void {
  const { sims, changes } = race.get();
  // The phone was put away in the middle of it too often, and the scheduler gave up: its day still comes.
  for (const { id, retiredAt } of sims)
    for (const site of SITE_IDS) {
      const at = tests.get().due[id]?.[site];
      if (at && !retiredAt && !foundBy(id, site) && !isScheduled(keyOf(id, site)))
        bringTo(id, site, at, at < clock.now() - DAY);
    }
  const { due, found } = tests.get();
  const news = Object.values(sites.get().pages).length;
  const all = JSON.stringify([sims.length, changes, news, Object.keys(found).length]);
  if (seen?.sims === sims && seen.all === all) return;
  for (const model of sims)
    if (!due[model.id] || SITE_IDS.some((id) => due[model.id][id] === undefined)) planFor(model, true);
  const there = new Set(sims.map(({ id }) => id));
  const gone = Object.keys(tests.get().due).filter((id) => !there.has(id));
  if (gone.length) {
    for (const id of gone) for (const site of SITE_IDS) cancelTask(keyOf(id, site));
    tests.set((s) => {
      const without = <T>(list: Record<string, T>): Record<string, T> =>
        Object.fromEntries(Object.entries(list).filter(([id]) => there.has(id)));
      s.due = without(s.due);
      s.found = without(s.found);
    });
  }
  for (const site of SITE_IDS) redraw(site);
  // An earlier version kept a change for every model. They go as soon as the new ones carry the same model.
  for (const { id, endedAt } of sites.get().changes) {
    const modelId = !endedAt && /^aa:(.+):\d+$/.exec(id)?.[1];
    if (modelId && (foundBy(modelId, 'aa') || !there.has(modelId))) takeOffSite(modelId);
  }
  seen = { sims: race.get().sims, all };
}

/** What the browser saw when it laid our changes over the real page: they stand there, or that page was rebuilt. */
function looked(changeId: Id, there: boolean): void {
  const site = SITE_IDS.find((id) => changeId.startsWith(prefixOf(id)));
  // Only the page the console leads to decides, and not the box with the day's news.
  if (!site || changeId !== idOf(site, { path: placeOf(SITES[site].url).path })) return;
  if (!listedOn(site).some(({ found }) => !found.goneSince === !there)) return;
  tests.set((s) => {
    for (const { [site]: found } of Object.values(s.found))
      if (found && there) delete found.goneSince;
      else if (found) found.goneSince ??= clock.now();
  });
}

/** Whether the real page still has the places our edits build on. */
async function fits(url: string, edits: PageEdit[]): Promise<boolean> {
  const response = await fetch(mirror.pageUrl(url));
  if (!response.ok) return false;
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  return edits.every(({ selector, inside = [] }) => {
    const pattern = page.querySelector(selector);
    return (
      pattern && inside.every((edit) => edit.selector === ':scope' || pattern.querySelector(edit.selector))
    );
  });
}

export function startTests(): Unsubscribe[] {
  return [
    bus.on('race.release', (model) => planFor(model)),
    bus.on('site.outdated', ({ changeId }) => looked(changeId, false)),
    bus.on('site.fits', ({ changeId }) => looked(changeId, true)),
    grantPowers('ailabs.tests', testDeskPowers),
    onTask('ailabs.test', async ({ modelId, site, at, quiet }, task) => {
      const model = modelById(modelId);
      if (!model || !SITES[site] || foundBy(modelId, site)) return;
      // Nobody tests what cannot be used any more.
      if (model.retiredAt && model.retiredAt <= at) return setDue(modelId, site, null);
      if (waitedFor(task) > PATIENCE) return setDue(modelId, site, null);
      if (!(await test(modelId, site, at, !!quiet))) return { retryIn: RETRY };
    }),
    onTask('ailabs.listed', ({ modelId, at }) => {
      if (!foundBy(modelId, 'aa')) bringTo(modelId, 'aa', at, true);
    })
  ];
}
