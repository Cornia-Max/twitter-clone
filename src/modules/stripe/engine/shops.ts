import { brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { castPeople } from '@/world/casting';
import { persona } from '@/world/personas';
import { countryName } from './address';
import { countryOf, introduce } from './buyers';
import { collect } from './collect';
import { sold } from './sold';
import { flows, getMerchant, paymentOf, stripe } from './state';
import type { BillingService } from '@/contracts/billing';
import type { Id, Ms } from '@/contracts/common';
import type { Till } from '@/contracts/web';
import type { Order, Shop } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.shop': { projectId: Id };
  }
}

/**
 * Sales on the player's own sites. The website knows how many of its visitors want to buy; here each of them goes to the
 * till and pays through the player's own code. Whoever cannot, because the code does not work, leaves without paying.
 */

const SITE = /^web:([^:]+):([^:]+):/;
/** Beyond this many in line, buyers are only counted. */
const MOST_ALONE = 30;
const LONGEST_LINE = 400;

const emptyShop = (): Shop => ({ tills: [], line: [], turnedAway: [] });
const change = (projectId: Id, edit: (shop: Shop) => void): void =>
  stripe.set((s) => void edit((s.shops[projectId] ??= emptyShop())));

export const isFromSite = (ref: string): boolean => SITE.test(ref);

/**
 * Worlds from before customers renewed by themselves still report the renewals of the customers they had then. Those are
 * in the books already, as subscriptions that go on here.
 */
const isOldRenewal = (site: string, priceId: Id, at: Ms): boolean =>
  Object.values(flows.get().subscriptions).some((sub) => {
    if (sub.external !== site || sub.priceId !== priceId || at - sub.startedAt < 29 * DAY) return false;
    const period = stripe.get().prices[priceId]?.interval === 'year' ? 365 * DAY : 30 * DAY;
    const off = (at - sub.startedAt) % period;
    return Math.min(off, period - off) < DAY;
  });

/** People on the site have decided to buy. They get in line; the money is booked when they have paid. */
export function comeToBuy({ ref, payments, at }: Parameters<BillingService['collect']>[0]): void {
  const [, projectId, priceId] = SITE.exec(ref) ?? [];
  if (!projectId || isOldRenewal(`web:${projectId}`, priceId, at)) return;
  change(projectId, (shop) => {
    const alone = Math.min(payments, MOST_ALONE - shop.line.length);
    for (let i = 0; i < alone; i++) {
      const seed = `${ref}:${i}`;
      // The site counts by the hour; people pay at some minute of it.
      shop.line.push({ seed, priceId, at: at - rng(`${seed}:minute`).float(0, 0.98) * HOUR });
    }
    if (payments > Math.max(0, alone) && shop.line.length < LONGEST_LINE)
      shop.line.push({ seed: ref, priceId, at, count: payments - Math.max(0, alone) });
  });
  schedule('stripe.shop', { projectId }, { in: 0, key: `stripe.shop:${projectId}` });
}

/** Where one of the site's visitors of that day came from. */
function cameFrom(projectId: Id, { seed, at }: Order): string | undefined {
  const [day] = tryService('web')?.traffic(projectId, { from: at - DAY, to: at + 1, buckets: 1 }) ?? [];
  const sources = Object.entries(day?.referrers ?? {}).map(([item, weight]) => ({ item, weight }));
  return sources.length ? rng(`${seed}:via`).weighted(sources) : undefined;
}

const hostOf = (projectId: Id): string => {
  const project = tryService('web')?.project(projectId);
  return project?.domains.find((d) => d.verified && !d.redirect)?.name ?? project?.defaultHost ?? '';
};

async function openTills(projectId: Id, deploymentId: Id): Promise<boolean> {
  const found = await tryService('web')?.tills(projectId);
  if (!found) return false;
  change(projectId, (shop) =>
    Object.assign(shop, { deploymentId, tills: found.list, problem: found.problem, after: undefined })
  );
  return true;
}

function turnAway(projectId: Id, order: Order): void {
  change(projectId, (shop) => {
    if (shop.turnedAway.length < 12) shop.turnedAway.push(order);
  });
  bus.emit('stripe.turnedAway', { projectId, at: order.at });
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Somebody wanted to buy on the player's site and could not. */
    'stripe.turnedAway': { projectId: Id; at: Ms };
  }
}

async function serve(projectId: Id): Promise<void> {
  const seeds = (stripe.get().shops[projectId]?.line ?? []).filter((o) => !o.count).map((o) => o.seed);
  const { tills, problem } = stripe.get().shops[projectId] ?? emptyShop();
  if (seeds.length && tills.length && brainAvailable('ambient')) {
    const what = tills.map(({ name }) => name).join(', ');
    const where = `the checkout of ${hostOf(projectId)}, where they buy ${what}`;
    const homeOf = (seed: string): string => countryName(countryOf({ seed }));
    await castPeople(seeds, 'ambient', { where, homeOf }).catch(() => undefined);
  }
  for (;;) {
    const shop = stripe.get().shops[projectId];
    const [order] = shop?.line ?? [];
    if (!order) return;
    // Out of the line first: nobody pays twice because the page was closed in the middle.
    change(projectId, ({ line }) => void line.shift());
    const till = shop.tills.find(({ priceId }) => priceId === order.priceId) ?? shop.tills[0];
    if (till) await sell(projectId, till, order);
    else if (problem) turnAway(projectId, order);
  }
}

async function sell(projectId: Id, till: Till, order: Order): Promise<void> {
  const { seed, at, count } = order;
  const via = cameFrom(projectId, order);
  if (count) {
    const sale = { amountCents: till.amountCents * count, payments: count, description: till.name, at };
    return void collect({ ...sale, ref: `web:${projectId}:${till.priceId ?? ''}:${at}` });
  }
  const { name, handles } = persona(seed);
  const buyer = { seed, via, name, email: handles.email ?? '' };
  const purchase = await tryService('web')?.buyAt(projectId, till, buyer, at);
  if (!purchase) return;
  if (purchase.fault === 'site') {
    // The next one finds out whether it still does not work.
    change(projectId, (shop) => void (shop.deploymentId = undefined));
    return turnAway(projectId, order);
  }
  if (purchase.after) change(projectId, (shop) => void (shop.after = purchase.after));
  // Paid in a form on the page itself, without Stripe's own page in between.
  const payment = purchase.intent ? paymentOf(purchase.intent) : undefined;
  if (!payment) return;
  introduce(payment.customerId, buyer);
  if (payment.status !== 'succeeded') return;
  const { amountCents: totalCents, description } = payment;
  sold([payment], { count: 1, totalCents, description, ref: `pay:${payment.id}`, at });
}

/** The site went off while people were in line: they came while it was up, so they paid before it did. */
function closeTheLine(projectId: Id, { line, tills }: Shop): void {
  const [till] = tills;
  const at = line.at(-1)?.at;
  const payments = line.reduce((sum, { count = 1 }) => sum + count, 0);
  if (!till || !at) return;
  const ref = `web:${projectId}:${till.priceId ?? ''}:${at}`;
  collect({ amountCents: till.amountCents * payments, payments, description: till.name, ref, at });
}

const lookAt = (projectId: Id, after: Ms): void =>
  void schedule('stripe.shop', { projectId }, { in: after, key: `stripe.shop:${projectId}` });

export function startShops(): (() => void)[] {
  return [
    bus.on('site.deployed', ({ project, deployment }) => {
      // The website itself looks at a new version first.
      if (deployment.target === 'production' && getMerchant()?.status === 'active')
        lookAt(project.id, 70_000);
    }),
    bus.on('billing.ready', () => {
      for (const { id } of tryService('web')?.projects() ?? []) lookAt(id, 90_000);
    }),
    onTask('stripe.shop', async ({ projectId }, task) => {
      const project = tryService('web')?.project(projectId);
      const merchant = getMerchant();
      const known = stripe.get().shops[projectId];
      if (!project?.productionId || merchant?.status !== 'active') {
        if (known?.line.length && merchant?.status === 'active') closeTheLine(projectId, known);
        return change(projectId, (shop) => void (shop.line = []));
      }
      if (known?.deploymentId !== project.productionId)
        if (!(await openTills(projectId, project.productionId))) {
          if (!known?.line.length) return;
          if (waitedFor(task) < 6 * HOUR) return { retryIn: 2 * MINUTE };
          return change(projectId, (shop) => void (shop.line = []));
        }
      await serve(projectId);
      if (stripe.get().shops[projectId]?.line.length) return { retryIn: MINUTE };
    })
  ];
}
