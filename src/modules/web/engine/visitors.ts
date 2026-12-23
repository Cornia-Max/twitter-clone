import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getPlayer } from '@/world/player';
import { renewalDue } from './domains';
import { hostedProject, hostedProjects } from './hosted/hook';
import { judge } from './judge';
import { planLetters, startLetters } from './letters';
import { HUNG } from './attempts';
import { inspect } from './probe';
import { hostingFor, productionOf, siteHost } from './resolve';
import { traffic, web } from './state';
import {
  addBucket,
  behaviour,
  binomial,
  burstBetween,
  compactBuckets,
  emptyBucket,
  newsVisitors,
  POST_CLICKS,
  priceFit,
  rhythm,
  searchPerDay,
  simulateWindow,
  STRAY_PER_DAY
} from './traffic-math';
import { planTrial, startTrials, versionOf } from './trial';
import type { Burst, SiteTraffic, TrafficBucket } from './state';
import type {} from '@/contracts/events';
import type { BillingPrice, BillingProduct } from '@/contracts/billing';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { HostingProject, SimRequest, VisitBucket, WebService } from '@/contracts/web';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.inspect': { projectId: Id };
  }
}

const newTraffic = (at: Ms): SiteTraffic => ({
  settledUntil: at,
  bursts: [],
  buckets: {},
  posts: {},
  submittedAt: []
});

const change = (projectId: Id, edit: (site: SiteTraffic) => void): void =>
  traffic.set((s) => edit((s.byProject[projectId] ??= newTraffic(clock.now()))));

/* --------------------------------------------------- where people come from ------------------------------------------ */

const everySite = (): HostingProject[] => [...Object.values(web.get().projects), ...hostedProjects()];
const siteById = (id: Id): HostingProject | undefined => web.get().projects[id] ?? hostedProject(id);

const hostsOf = (project: HostingProject): string[] => [
  project.defaultHost,
  ...project.domains.map(({ name }) => name)
];

/** The project whose address appears in a text, and that address. */
function mentioned(text: string): { project: HostingProject; host: string } | null {
  const lower = text.toLowerCase();
  let found: { project: HostingProject; host: string } | null = null;
  for (const project of everySite())
    for (const host of hostsOf(project))
      if (lower.includes(host) && host.length > (found?.host.length ?? 0)) found = { project, host };
  return found;
}

/** The site people find when they look the player up: the newest one with its own domain. */
function mainSite(): { project: HostingProject; host: string } | null {
  const own = everySite()
    .filter((project) => productionOf(project) && project.domains.some(({ verified }) => verified))
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  return own ? { project: own, host: siteHost(own) } : null;
}

function addBurst(projectId: Id, burst: Burst): void {
  if (burst.visitors < 0.05) return;
  change(projectId, (site) => void site.bursts.push(burst));
}

/** People arriving because of something that happened elsewhere: an ad, a launch, an article. Or machines. */
export const sendVisitors: WebService['sendVisitors'] = (
  url,
  { source, visitors, overMs, at = clock.now(), why, bots }
) => {
  const { host } = new URL(/^https?:/.test(url) ? url : `https://${url}`);
  const hosting = hostingFor(host);
  if (hosting)
    addBurst(hosting.project.id, {
      at,
      source,
      visitors,
      tau: Math.max(overMs / 3, 1),
      host,
      ...(why && { why }),
      ...(bots && { bots })
    });
};

/* -------------------------------------------------------- settling --------------------------------------------------- */

/** Did this address answer at that moment? */
const answers = (host: string, at: Ms): boolean => {
  const hosting = hostingFor(host, at);
  return !!hosting?.deployment?.readyAt;
};

interface Offer {
  product: BillingProduct;
  price: BillingPrice;
}

function offersOf(site: SiteTraffic): Offer[] {
  const billing = tryService('billing');
  if (!billing?.ready() || !site.facts?.priceIds.length) return [];
  return billing
    .products()
    .filter(({ active }) => active)
    .flatMap((product) => product.prices.map((price) => ({ product, price })))
    .filter(({ price }) => site.facts!.priceIds.includes(price.id));
}

/** Part of the people of a window go to the till. Stripe finds out who they are and whether the way there works. */
function sell(
  site: SiteTraffic,
  project: HostingProject,
  { visitors }: TrafficBucket,
  seed: string,
  at: Ms
): void {
  const { judgement, facts } = site;
  const offers = judgement && facts && visitors ? offersOf(site) : [];
  if (!offers.length) return;
  const r = rng(`${seed}:buy`);
  // A yearly plan is weighed as twelve cheaper months.
  const fits = offers.map(({ price }) =>
    priceFit(
      price.interval === 'year' ? price.amountCents / 10 : price.amountCents,
      judgement!.fairPriceCents
    )
  );
  const best = Math.max(...fits);
  const buyers = binomial(r, visitors, Math.min(0.2, behaviour(facts!, judgement).purchase * best));
  const chosen = new Map<Offer, number>();
  for (let i = 0; i < buyers; i++) {
    const offer = r.weighted(offers.map((item, n) => ({ item, weight: fits[n] + 1e-6 })));
    chosen.set(offer, (chosen.get(offer) ?? 0) + 1);
  }
  for (const [{ product, price }, payments] of chosen)
    if (price.amountCents > 0)
      tryService('billing')?.collect({
        amountCents: price.amountCents * payments,
        payments,
        description: product.name,
        ref: `web:${project.id}:${price.id}:${at}`,
        at
      });
}

/** How often somebody who paid opens it before they pay again or lose interest. */
const VISITS_OF_A_CUSTOMER = 9;

/** What the host's own protection lets through of a flood that nothing else stops. */
const SLIPS_THROUGH = 0.08;

/** Requests of machines in a window, and what became of them. */
function besiege(
  { bursts }: SiteTraffic,
  from: Ms,
  to: Ms
): Pick<TrafficBucket, 'bots' | 'denied' | 'filtered'> | null {
  let [bots, denied, filtered] = [0, 0, 0];
  for (const burst of bursts) {
    if (!burst.bots) continue;
    const count = burstBetween(burst, from, to);
    const { proxy, rateLimit, challengeUntil = 0 } = tryService('security')?.shieldOf(burst.host) ?? {};
    if (proxy) {
      filtered += count;
      continue;
    }
    const through = rateLimit || challengeUntil > from ? 0 : count * SLIPS_THROUGH;
    denied += count - through;
    if (answers(burst.host, to)) bots += through;
  }
  if (bots + denied + filtered < 1) return null;
  return { bots: Math.round(bots), denied: Math.round(denied), filtered: Math.round(filtered) };
}

const keep = (site: SiteTraffic, at: Ms, bucket: TrafficBucket): void => {
  const slot = Math.floor(at / HOUR) * HOUR;
  const merged = emptyBucket();
  if (site.buckets[slot]) addBucket(merged, site.buckets[slot]);
  addBucket(merged, bucket);
  site.buckets[slot] = merged;
};

/** The player looks at the own site. It counts like everybody else: one visitor a day, and every page. */
export function countOwnVisit({ hostname, pathname }: URL): void {
  const hosting = hostingFor(hostname);
  if (!hosting?.deployment || hosting.deployment.id !== hosting.project.productionId) return;
  const now = clock.now();
  change(hosting.project.id, (site) => {
    const known = new Date(site.ownAt ?? 0).toDateString() === new Date(now).toDateString();
    const visitors = known ? 0 : 1;
    site.ownAt = now;
    keep(site, now, {
      ...emptyBucket(),
      visitors,
      pageviews: 1,
      referrers: known ? {} : { direct: 1 },
      countries: known ? {} : { [getPlayer()?.home.countryCode.toUpperCase() ?? 'US']: 1 },
      pages: { [pathname]: 1 }
    });
  });
}

/** A request was stopped before it reached the site: by the firewall of the host, or by the proxy in front of it. */
export function countStopped({ url, quiet }: SimRequest, by: 'denied' | 'filtered'): void {
  const hosting = quiet ? null : hostingFor(new URL(url).hostname);
  if (hosting) change(hosting.project.id, (site) => keep(site, clock.now(), { ...emptyBucket(), [by]: 1 }));
}

function settleSite(project: HostingProject, now: Ms): void {
  const before = traffic.get().byProject[project.id] ?? newTraffic(project.createdAt);
  const production = productionOf(project);
  if (now - before.settledUntil < 1000) return;
  // Copy what this pass changes; the slice itself is replaced once at the end.
  const site: SiteTraffic = {
    ...before,
    buckets: { ...before.buckets },
    posts: { ...before.posts }
  };
  if (production && !site.liveSince) site.liveSince = production.readyAt ?? now;

  const home = siteHost(project);
  const ownDomain = home !== project.defaultHost;
  const buzz = tryService('social')?.buzz() ?? 0;
  const curious = mainSite()?.project.id === project.id ? 400 * buzz ** 2 : 0;
  const wave = { signups: 0, visitors: 0, sources: {} as Record<string, number> };

  let newViews = 0;
  if (site.facts)
    for (const [id, seen] of Object.entries(site.posts)) {
      const views = tryService('social')?.post(id)?.metrics.views;
      if (views === undefined || now - seen.at > 14 * DAY) delete site.posts[id];
      else if (views > seen.views) {
        newViews += views - seen.views;
        site.posts[id] = { ...seen, views };
      }
    }

  for (let from = site.settledUntil; from < now;) {
    const to = Math.min(now, (Math.floor(from / HOUR) + 1) * HOUR);
    const expected: Record<string, number> = {};
    let regulars = 0;
    const add = (source: string, count: number): void =>
      void (count > 0 && (expected[source] = (expected[source] ?? 0) + count));
    if (site.facts && site.liveSince && answers(home, to)) {
      const part = ((to - from) / DAY) * rhythm((from + to) / 2);
      add('direct', STRAY_PER_DAY * part);
      add('t.co', curious * part);
      add(
        'google.com',
        searchPerDay(to - site.liveSince, site.facts, site.judgement) * (ownDomain ? 1 : 0.15) * part
      );
    }
    if (site.facts)
      for (const burst of site.bursts) {
        if (burst.bots) continue;
        const count = burstBetween(burst, from, to);
        if (count <= 0.0005 || !answers(burst.host, to)) continue;
        if (burst.customers) regulars += count;
        else add(burst.source, count);
      }
    if (site.facts && regulars) {
      const back = simulateWindow(
        rng(`${project.id}:${from}:back`),
        { direct: regulars },
        site.facts,
        site.judgement
      );
      if (back.visitors) keep(site, from, { ...back, signups: 0 });
    }
    if (site.facts && answers(home, to))
      add('t.co', newViews * POST_CLICKS * ((to - from) / (now - site.settledUntil)));
    if (site.facts && Object.keys(expected).length) {
      const seed = `${project.id}:${from}`;
      const bucket = simulateWindow(rng(seed), expected, site.facts, site.judgement);
      if (bucket.visitors) {
        sell(site, project, bucket, seed, to);
        keep(site, from, bucket);
        wave.visitors += bucket.visitors;
        wave.signups += bucket.signups;
        for (const [source, n] of Object.entries(bucket.referrers))
          wave.sources[source] = (wave.sources[source] ?? 0) + n;
        if (bucket.signups) bus.emit('site.signups', { project, count: bucket.signups, at: to });
      }
    }
    const siege = besiege(site, from, to);
    if (siege) keep(site, from, { ...emptyBucket(), ...siege });
    from = to;
  }

  site.bursts = site.bursts.filter(({ at, tau }) => now - at < 12 * tau + HOUR);
  site.settledUntil = now;
  if (Object.keys(site.buckets).some((at) => now - Number(at) > 61 * DAY && Number(at) % DAY))
    site.buckets = compactBuckets(site.buckets, now);
  planLetters(site, project, wave, now);
  planTrial(site, project.id, wave.visitors, now);
  traffic.set((s) => void (s.byProject[project.id] = site));
}

/** Whether a domain is still online after its last day is only known once its renewal was charged. */
const knownUntil = (project: HostingProject, now: Ms): Ms =>
  Math.min(now, ...project.domains.map(({ name }) => renewalDue(name, now)?.expiresAt ?? now));

export function settleTraffic(now: Ms): void {
  for (const project of everySite()) settleSite(project, knownUntil(project, now));
}

/* -------------------------------------------------------- analytics -------------------------------------------------- */

const view = (at: Ms, bucket: TrafficBucket): VisitBucket => ({ at, ...bucket });

export function trafficBuckets(
  projectId: Id,
  { from, to, buckets }: { from: Ms; to: Ms; buckets: number }
): VisitBucket[] {
  const step = (to - from) / buckets;
  const slots = Array.from({ length: buckets }, emptyBucket);
  for (const [key, bucket] of Object.entries(traffic.get().byProject[projectId]?.buckets ?? {})) {
    const at = Number(key);
    // An hour that started before the window still belongs to its first slot.
    if (at + HOUR <= from || at >= to) continue;
    addBucket(slots[Math.min(buckets - 1, Math.max(0, Math.floor((at - from) / step)))], bucket);
  }
  return slots.map((bucket, i) => view(from + i * step, bucket));
}

export function siteTotals(projectId: Id, range: { from: Ms; to: Ms }): VisitBucket {
  return trafficBuckets(projectId, { ...range, buckets: 1 })[0];
}

/* --------------------------------------------------------- wiring --------------------------------------------------- */

const askForInspection = (projectId: Id, delay = 20_000): void =>
  void schedule('web.inspect', { projectId }, { in: delay, key: `web.inspect:${projectId}` });

let looking = false;
/** One page at a time is opened out of sight. Null when another one is. */
function alone<T>(work: () => Promise<T>): Promise<T> | null {
  if (looking) return null;
  looking = true;
  return work().finally(() => (looking = false));
}

export function startVisitors(): Unsubscribe[] {
  // Pages that were taken for dead after the app was closed at a bad moment get another look.
  for (const [id, { facts }] of Object.entries(traffic.get().byProject))
    if (facts?.errors.includes(HUNG)) askForInspection(id, 30_000);
  return [
    bus.on('site.deployed', ({ project, deployment }) => {
      if (deployment.target !== 'production') return;
      askForInspection(project.id);
      const site = traffic.get().byProject[project.id];
      if (site?.launched) return;
      const at = deployment.readyAt ?? clock.now();
      change(project.id, (s) => {
        s.launched = true;
        s.liveSince ??= at;
        s.settledUntil = at;
        // The first ones are the player's own friends.
        s.bursts.push({ at, source: 'direct', visitors: 2, tau: 8 * HOUR, host: project.defaultHost });
      });
    }),
    bus.on('brain.online', () => {
      for (const [id, { facts, judgement }] of Object.entries(traffic.get().byProject))
        if (facts && facts.fingerprint !== judgement?.fingerprint) askForInspection(id, 5000);
    }),
    bus.on('billing.ready', () => {
      for (const id of everySite().map((project) => project.id))
        if (traffic.get().byProject[id]?.facts) askForInspection(id);
    }),
    bus.on('x.posted', (post) => {
      const hit = mentioned(`${post.text} ${post.card?.url ?? ''} ${post.article?.body ?? ''}`);
      if (hit && post.status === 'live')
        change(hit.project.id, (s) => void (s.posts[post.id] = { views: 0, at: post.createdAt }));
    }),
    bus.on('press.published', (article) => {
      const hit = mentioned(article.body);
      if (hit)
        addBurst(hit.project.id, {
          at: article.publishedAt,
          source: article.outletDomain,
          visitors: 60 + (hash(article.id) % 400),
          tau: DAY,
          host: hit.host,
          why: `An article on ${article.outletDomain}: "${article.title}"`
        });
    }),
    // People who paid here and feel cheated stop paying, and whoever reads about it thinks twice.
    bus.on('public.turned', ({ host, share, at }) => {
      const project = everySite().find(
        ({ domains, defaultHost }) => defaultHost === host || domains.some(({ name }) => name === host)
      );
      if (!project || !traffic.get().byProject[project.id]) return;
      const r = rng(`turned:${project.id}:${at}`);
      change(project.id, (s) => {
        // A site that was never sold anything on keeps no list of who pays.
        if ('cohorts' in s)
          for (const cohort of s.cohorts as { count: number }[])
            cohort.count -= binomial(r, cohort.count, share);
        if (s.judgement) s.judgement.trust *= 1 - share;
      });
    }),
    bus.on('headline', ({ about, title, facts, url, importance, kind, at }) => {
      const linked = mentioned(`${title} ${facts} ${url ?? ''}`);
      const hit = linked ?? (about === 'player' ? mainSite() : null);
      if (!hit) return;
      const people = newsVisitors(importance, !!linked);
      const technical = ['model_release', 'product_launch', 'research', 'outage'].includes(kind);
      const parts: [string, number, Ms][] = technical
        ? [
            ['news.ycombinator.com', 0.35, 5 * HOUR],
            ['reddit.com', 0.2, 14 * HOUR],
            ['t.co', 0.45, 9 * HOUR]
          ]
        : [
            ['news.google.com', 0.45, 12 * HOUR],
            ['t.co', 0.35, 9 * HOUR],
            ['google.com', 0.2, 2 * DAY]
          ];
      for (const [source, part, tau] of parts)
        addBurst(hit.project.id, {
          at,
          source,
          visitors: people * part,
          tau,
          host: hit.host,
          why: `Talk about this story: ${title}`
        });
    }),

    onTask('web.inspect', async ({ projectId }) => {
      const project = siteById(projectId);
      if (!project || !productionOf(project)) return;
      try {
        const looked = alone(() => inspect(project));
        if (!looked) return { retryIn: 20_000 };
        const { facts, picture } = (await looked) ?? {};
        if (!facts) return;
        // That it hung is a guess after the app went away twice. A page that was seen working is not dead for it.
        const hung = facts.errors.includes(HUNG);
        const seen = traffic.get().byProject[projectId]?.facts;
        if (hung && seen?.deploymentId === facts.deploymentId && !seen.errors.includes(HUNG))
          return { retryIn: 15 * MINUTE };
        change(projectId, (s) => {
          // The same page keeps what was learned about its form unless its code changed too.
          const same = s.facts?.deploymentId === facts.deploymentId;
          s.facts = { ...facts, ...(same && s.facts?.formBroken && { formBroken: s.facts.formBroken }) };
        });
        const site = traffic.get().byProject[projectId];
        if (site.judgement?.fingerprint === versionOf(site))
          return hung ? { retryIn: 15 * MINUTE } : undefined;
        if (!brainAvailable('ambient')) return { retryIn: 30 * MINUTE };
        const judgement = await judge(site, picture);
        change(projectId, (s) => void (s.judgement = judgement));
        if (hung) return { retryIn: 15 * MINUTE };
      } catch (error) {
        if (error instanceof BrainError)
          return { retryIn: error.problem === 'bad_output' ? 6 * HOUR : 20 * MINUTE };
        throw error;
      }
    }),
    // Whoever pays for something comes back to use it.
    bus.on('billing.collected', ({ payments, ref, at }) => {
      if (!/^(?:web|pay|link):/.test(ref)) return;
      const shop = everySite().find(
        (project) => productionOf(project) && traffic.get().byProject[project.id]?.facts?.priceIds.length
      );
      const project = mainSite()?.project ?? shop;
      if (project)
        addBurst(project.id, {
          at,
          source: 'direct',
          visitors: VISITS_OF_A_CUSTOMER * payments,
          tau: 15 * DAY,
          host: siteHost(project),
          customers: true
        });
    }),
    // Whoever stops a flood stops its requests as well.
    bus.on('security.incident', ({ incident, event }) => {
      if (incident.kind !== 'flood' || event !== 'ended') return;
      const project = hostingFor(incident.target)?.project;
      if (project) change(project.id, (s) => void (s.bursts = s.bursts.filter(({ bots }) => !bots)));
    }),
    ...startLetters(alone),
    startTrials(alone, askForInspection)
  ];
}

/** How well known a site is, as people notice it from outside. The figures are in the owner's statistics only. */
const fameOf = (visitors: number): string =>
  visitors < 50
    ? 'Almost nobody knows it.'
    : visitors < 3000
      ? 'A few people have come across it this week.'
      : visitors < 60_000
        ? 'It gets passed around this week.'
        : 'Everybody seems to talk about it this week.';

/** For the world brief: only what outsiders could notice. */
export function describeSites(): string[] {
  if (!getPlayer()) return [];
  const week = clock.now() - 7 * DAY;
  return everySite()
    .filter(productionOf)
    .slice(0, 4)
    .map((project) => {
      const { judgement } = traffic.get().byProject[project.id] ?? {};
      const { visitors } = siteTotals(project.id, { from: week, to: clock.now() });
      const what = (judgement?.summary ?? project.name).replace(/\.$/, '');
      return `The player's website ${siteHost(project)}: ${what}. ${fameOf(visitors)}`;
    });
}
