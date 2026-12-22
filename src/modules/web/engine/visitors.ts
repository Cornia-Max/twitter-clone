import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { deliverEmail, playerEmail } from '@/world/comms';
import { persona } from '@/world/personas';
import { getPlayer } from '@/world/player';
import { acceptsMail, renewalDue } from './domains';
import { hostedProject, hostedProjects } from './hosted/hook';
import { complaint, judge } from './judge';
import { fillInForm, inspect, siteUrl } from './probe';
import { hostingFor, productionOf } from './resolve';
import { traffic, web } from './state';
import {
  addBucket,
  behaviour,
  binomial,
  burstBetween,
  churn,
  compactBuckets,
  emptyBucket,
  newsVisitors,
  poisson,
  POST_CLICKS,
  priceFit,
  rhythm,
  searchPerDay,
  simulateWindow,
  STRAY_PER_DAY
} from './traffic-math';
import type { Burst, PayingCohort, SiteTraffic, TrafficBucket } from './state';
import type {} from '@/contracts/events';
import type { BillingPrice, BillingProduct } from '@/contracts/billing';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { HostingProject, VisitBucket } from '@/contracts/web';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'web.inspect': { projectId: Id };
    'web.submit': { projectId: Id; seed: string };
    'web.complain': { projectId: Id; fingerprint: string };
  }
}

/** The site's own form is filled in for real this often a day; everyone beyond that is only counted. */
const SUBMISSIONS_PER_DAY = 6;

const newTraffic = (at: Ms): SiteTraffic => ({
  settledUntil: at,
  bursts: [],
  buckets: {},
  posts: {},
  cohorts: [],
  sinceLetter: 0,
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
  return own ? { project: own, host: new URL(siteUrl(own)).host } : null;
}

function addBurst(projectId: Id, burst: Burst): void {
  if (burst.visitors < 0.05) return;
  change(projectId, (site) => void site.bursts.push(burst));
}

/** People arriving because of something that happened elsewhere: an ad, a launch, an article. */
export function sendVisitors(
  url: string,
  { source, visitors, overMs, at = clock.now() }: { source: string; visitors: number; overMs: Ms; at?: Ms }
): void {
  const { host } = new URL(/^https?:/.test(url) ? url : `https://${url}`);
  const hosting = hostingFor(host);
  if (hosting) addBurst(hosting.project.id, { at, source, visitors, tau: Math.max(overMs / 3, 1), host });
}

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

/** Turns part of the people of a window into customers, and takes their money through the player's Stripe account. */
function sell(
  site: SiteTraffic,
  project: HostingProject,
  bucket: TrafficBucket,
  seed: string,
  at: Ms
): PayingCohort[] {
  const { judgement, facts } = site;
  const offers = judgement && facts && bucket.visitors ? offersOf(site) : [];
  if (!offers.length) return [];
  const r = rng(`${seed}:buy`);
  // A yearly plan is weighed as twelve cheaper months.
  const fits = offers.map(({ price }) =>
    priceFit(
      price.interval === 'year' ? price.amountCents / 10 : price.amountCents,
      judgement!.fairPriceCents
    )
  );
  const best = Math.max(...fits);
  const buyers = binomial(r, bucket.visitors, Math.min(0.2, behaviour(facts!, judgement).purchase * best));
  const cohorts: PayingCohort[] = [];
  for (let i = 0; i < buyers; i++) {
    const { product, price } = r.weighted(offers.map((item, n) => ({ item, weight: fits[n] + 1e-6 })));
    const known = cohorts.find(({ priceId }) => priceId === price.id);
    if (known) known.count++;
    else
      cohorts.push({
        priceId: price.id,
        count: 1,
        amountCents: price.amountCents,
        interval: price.interval === 'year' ? 'year' : 'month',
        nextAt: price.interval === 'month' ? at + 30 * DAY : price.interval === 'year' ? at + 365 * DAY : 0,
        description: product.name
      });
  }
  const paid = cohorts.filter(({ priceId, count, amountCents, description }) =>
    collect({ amountCents, payments: count, description, ref: `web:${project.id}:${priceId}:${at}`, at })
  );
  bucket.purchases += paid.reduce((sum, { count }) => sum + count, 0);
  bucket.revenueCents += paid.reduce((sum, { count, amountCents }) => sum + count * amountCents, 0);
  return paid.filter(({ nextAt }) => nextAt);
}

const collect = (sale: {
  amountCents: number;
  payments: number;
  description: string;
  ref: string;
  at: Ms;
}): boolean =>
  sale.amountCents > 0 &&
  !!tryService('billing')?.collect({ ...sale, amountCents: sale.amountCents * sale.payments });

function settleSite(project: HostingProject, now: Ms): void {
  const before = traffic.get().byProject[project.id] ?? newTraffic(project.createdAt);
  const production = productionOf(project);
  if (now - before.settledUntil < 1000) return;
  // Copy what this pass changes; the slice itself is replaced once at the end.
  const site: SiteTraffic = {
    ...before,
    buckets: { ...before.buckets },
    posts: { ...before.posts },
    cohorts: before.cohorts.map((c) => ({ ...c }))
  };
  if (production && !site.liveSince) site.liveSince = production.readyAt ?? now;

  const home = new URL(siteUrl(project)).host;
  const ownDomain = home !== project.defaultHost;
  const buzz = tryService('social')?.buzz() ?? 0;
  const curious = mainSite()?.project.id === project.id ? 400 * buzz ** 2 : 0;
  let signups = 0;
  let sales: PayingCohort[] = [];

  for (let from = site.settledUntil; from < now;) {
    const to = Math.min(now, (Math.floor(from / HOUR) + 1) * HOUR);
    const expected: Record<string, number> = {};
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
        const count = burstBetween(burst, from, to);
        if (count > 0.0005 && answers(burst.host, to)) add(burst.source, count);
      }
    if (to === now && site.facts)
      for (const [id, seen] of Object.entries(site.posts)) {
        const views = tryService('social')?.post(id)?.metrics.views;
        if (views === undefined || now - seen.at > 14 * DAY) delete site.posts[id];
        else if (views > seen.views) {
          if (answers(home, to)) add('t.co', (views - seen.views) * POST_CLICKS);
          site.posts[id] = { ...seen, views };
        }
      }
    if (site.facts && Object.keys(expected).length) {
      const seed = `${project.id}:${from}`;
      const bucket = simulateWindow(rng(seed), expected, site.facts, site.judgement);
      if (bucket.visitors) {
        sales = [...sales, ...sell(site, project, bucket, seed, to)];
        const slot = Math.floor(from / HOUR) * HOUR;
        const merged = emptyBucket();
        if (site.buckets[slot]) addBucket(merged, site.buckets[slot]);
        addBucket(merged, bucket);
        site.buckets[slot] = merged;
        site.sinceLetter += bucket.visitors;
        signups += bucket.signups;
        if (bucket.signups) bus.emit('site.signups', { project, count: bucket.signups, at: to });
      }
    }
    from = to;
  }

  renew(site, project, now, !!production);
  site.cohorts = mergeCohorts([...site.cohorts, ...sales]);
  site.bursts = site.bursts.filter(({ at, tau }) => now - at < 12 * tau + HOUR);
  site.settledUntil = now;
  if (Object.keys(site.buckets).some((at) => now - Number(at) > 61 * DAY && Number(at) % DAY))
    site.buckets = compactBuckets(site.buckets, now);
  planSubmissions(site, project, signups, now);
  planComplaint(site, project, now);
  traffic.set((s) => void (s.byProject[project.id] = site));
}

function renew(site: SiteTraffic, project: HostingProject, now: Ms, online: boolean): void {
  for (const cohort of site.cohorts)
    while (cohort.nextAt <= now && cohort.count) {
      const r = rng(`${project.id}:${cohort.priceId}:${cohort.nextAt}`);
      cohort.count -= binomial(r, cohort.count, online ? churn(site.judgement?.usefulness ?? 0.3) : 0.6);
      const { count, amountCents, description, nextAt: at } = cohort;
      const ref = `web:${project.id}:${cohort.priceId}:${at}`;
      if (count && collect({ amountCents, payments: count, description, ref, at })) {
        const slot = Math.floor(at / HOUR) * HOUR;
        const bucket = emptyBucket();
        if (site.buckets[slot]) addBucket(bucket, site.buckets[slot]);
        bucket.revenueCents += count * amountCents;
        site.buckets[slot] = bucket;
      }
      cohort.nextAt += cohort.interval === 'year' ? 365 * DAY : 30 * DAY;
    }
}

/** Customers of the same plan who started on the same day renew together. */
function mergeCohorts(cohorts: PayingCohort[]): PayingCohort[] {
  const out = new Map<string, PayingCohort>();
  for (const cohort of cohorts) {
    if (!cohort.count) continue;
    const key = `${cohort.priceId}:${cohort.amountCents}:${Math.floor(cohort.nextAt / DAY)}`;
    const known = out.get(key);
    out.set(key, known ? { ...known, count: known.count + cohort.count } : cohort);
  }
  return [...out.values()];
}

/** Whether a domain is still online after its last day is only known once its renewal was charged. */
const knownUntil = (project: HostingProject, now: Ms): Ms =>
  Math.min(now, ...project.domains.map(({ name }) => renewalDue(name, now)?.expiresAt ?? now));

export function settleTraffic(now: Ms): void {
  for (const project of everySite()) settleSite(project, knownUntil(project, now));
}

/* ------------------------------------------------- people who do something ------------------------------------------- */

function planSubmissions(site: SiteTraffic, project: HostingProject, signups: number, now: Ms): void {
  site.submittedAt = site.submittedAt.filter((at) => now - at < DAY);
  let room = SUBMISSIONS_PER_DAY - site.submittedAt.length;
  if (site.facts?.hasMessageField) room = Math.min(room, site.judgement?.enquiries.length ?? 0);
  for (let i = 0; i < Math.min(signups, room); i++) {
    const seed = `${project.id}:${now}:${i}`;
    schedule('web.submit', { projectId: project.id, seed }, { in: i * 2 * MINUTE });
    site.submittedAt = [...site.submittedAt, now];
  }
}

/** The first address on the page that reaches the player. */
function contactAddress(site: SiteTraffic): string | undefined {
  const own = playerEmail()?.email.toLowerCase();
  return site.facts?.emails.find((email) => email === own || acceptsMail(email.split('@')[1]));
}

/** One in some two hundred visitors who run into a problem bothers to write, if there is an address. */
function planComplaint(site: SiteTraffic, project: HostingProject, now: Ms): void {
  const { facts } = site;
  const seen = site.sinceLetter;
  site.sinceLetter = 0;
  if (!facts || !seen || site.complained === facts.fingerprint) return;
  if (!facts.formBroken && !facts.errors.length) return;
  if (!contactAddress(site)) return;
  const r = rng(`${project.id}:letter:${now}`);
  if (!poisson(r, seen / 200)) return;
  site.complained = facts.fingerprint;
  schedule(
    'web.complain',
    { projectId: project.id, fingerprint: facts.fingerprint },
    { in: r.int(5, 90) * MINUTE, key: `web.complain:${project.id}` }
  );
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

let inspecting = false;

export function startVisitors(): Unsubscribe[] {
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
          host: hit.host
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
        addBurst(hit.project.id, { at, source, visitors: people * part, tau, host: hit.host });
    }),

    onTask('web.inspect', async ({ projectId }) => {
      const project = siteById(projectId);
      if (!project || !productionOf(project)) return;
      if (inspecting) return { retryIn: 20_000 };
      inspecting = true;
      try {
        const facts = await inspect(project);
        if (!facts) return;
        change(projectId, (s) => {
          // The same page keeps what was learned about its form unless its code changed too.
          const same = s.facts?.deploymentId === facts.deploymentId;
          s.facts = { ...facts, ...(same && s.facts?.formBroken && { formBroken: s.facts.formBroken }) };
        });
        if (traffic.get().byProject[projectId].judgement?.fingerprint === facts.fingerprint) return;
        if (!brainAvailable('ambient')) return { retryIn: 30 * MINUTE };
        const judgement = await judge(facts);
        change(projectId, (s) => void (s.judgement = judgement));
      } catch (error) {
        if (error instanceof BrainError)
          return { retryIn: error.problem === 'bad_output' ? 6 * HOUR : 20 * MINUTE };
        throw error;
      } finally {
        inspecting = false;
      }
    }),

    onTask('web.submit', async ({ projectId, seed }) => {
      const project = siteById(projectId);
      const site = traffic.get().byProject[projectId];
      if (!project || !site?.facts || site.facts.formBroken) return;
      if (inspecting) return { retryIn: 15_000 };
      let message = '';
      if (site.facts.hasMessageField) {
        const next = site.judgement?.enquiries[0];
        if (!next) return;
        message = next;
        change(projectId, (s) => void s.judgement?.enquiries.shift());
      }
      inspecting = true;
      try {
        const visitor = persona(`visitor:${seed}`);
        const problem = await fillInForm(project, site.facts, {
          name: visitor.name,
          email: visitor.handles.email ?? 'visitor@example.com',
          message
        });
        if (problem) change(projectId, (s) => void (s.facts && (s.facts.formBroken = problem)));
      } finally {
        inspecting = false;
      }
    }),

    onTask('web.complain', async ({ projectId, fingerprint }, task) => {
      const project = siteById(projectId);
      const site = traffic.get().byProject[projectId];
      if (!project || site?.facts?.fingerprint !== fingerprint || !contactAddress(site)) return;
      if (!brainAvailable('ambient')) return { retryIn: HOUR };
      const { from, subject, text } = await complaint(
        site.facts,
        new URL(siteUrl(project)).host,
        `writer:${task.id}`
      );
      rememberActor(from);
      deliverEmail({
        from: { name: from.name, email: from.handles.email ?? 'visitor@example.com' },
        subject,
        text,
        actorId: from.id,
        provenance: 'simulated',
        at: Math.max(task.at, clock.now() - MINUTE)
      });
    })
  ];
}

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
      const size =
        visitors < 50
          ? 'almost nobody visits it'
          : `about ${visitors.toLocaleString('en-US')} visitors this week`;
      return `The player's website ${new URL(siteUrl(project)).host}: ${judgement?.summary ?? project.name}. ${size}.`;
    });
}
