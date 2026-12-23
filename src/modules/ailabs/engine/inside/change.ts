import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { oneLine } from '@/brain/quote';
import { BrainError } from '@/brain';
import { mailboxAt, deliverEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { record } from '@/world/journal';
import { money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { currentAccount } from '@/world/accounts';
import { announceIn, planOf, subscriptionOf } from '../chat/plans';
import { changeRules, productOf, rulesOf } from '../chat/rules';
import { felt } from '../race/answer-back';
import { labEntry } from '../race/labs';
import { orgOfLab, priceTag } from '../race/releases';
import { changeModel, modelById } from '../race/state';
import { appKey, keyOf, noteVersion } from './behaviour';
import { chairOf } from './lab';
import { productOfLab } from './launch';
import { isLater, openNow, openWords } from './open';
import type { Feature } from '../chat/rules';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { OpenChange } from './open';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The web team of a lab puts on its site what its head decided. */
    'ailabs.site': { labId: Id; path: string; brief: string };
  }
}

/** One thing the head of a lab changes about its products. */
export type Change =
  | { kind: 'price'; planId: string; monthlyCents: number }
  | { kind: 'usage'; planId: string; percent: number }
  | { kind: 'plan_text'; planId: string; tagline?: string; features?: string[] }
  /** `seen`: what people outside notice of it, in one sentence. */
  | { kind: 'house'; text: string; seen?: string; by?: string }
  | { kind: 'manner'; modelId: string; text: string; seen?: string; by?: string }
  | { kind: 'welcome' | 'banner'; text: string }
  | { kind: 'accent'; colour: string }
  | { kind: 'feature'; feature: Feature; on: boolean }
  | { kind: 'model_price'; modelId: string; inputPerMUsd: number; outputPerMUsd: number }
  | { kind: 'model_plans'; modelId: string; planIds: string[] }
  | { kind: 'retire'; modelId: string }
  | OpenChange
  | { kind: 'pause'; text: string }
  | { kind: 'resume' }
  | { kind: 'site' | 'terms'; text: string };

export const FEATURES: Record<Feature, string> = {
  search: 'web search',
  artifacts: 'artifacts',
  pictures: 'pictures',
  thinking: 'longer thinking',
  files: 'file uploads'
};
const list = (items: string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** '$15', and '$15.50' only where the cents say something. */
const dollars = (cents: number): string => usd(cents).replace(/\.00$/, '');

/** What a change comes to, in one factual sentence. '' when it changes nothing or cannot be done. */
export function inPlainWords(labId: Id, change: Change): string {
  const app = productOfLab(labId);
  const product = app && productOf(app.id);
  const rules = app && rulesOf(app.id);
  const planName = (id: string): string | undefined => product?.plans.find((plan) => plan.id === id)?.name;
  const model = 'modelId' in change ? modelById(change.modelId) : undefined;
  if ('modelId' in change && (model?.labId !== labId || model.retiredAt)) return '';
  switch (change.kind) {
    case 'price': {
      const plan = product?.plans.find(({ id }) => id === change.planId);
      return !plan || !plan.monthlyCents || plan.monthlyCents === change.monthlyCents
        ? ''
        : `${product?.name} ${plan.name} costs ${dollars(change.monthlyCents)} a month instead of ${dollars(plan.monthlyCents)}.`;
    }
    case 'usage': {
      const before = Math.round((rules?.plans[change.planId]?.usage ?? 1) * 100);
      const name = planName(change.planId);
      return !name || before === change.percent
        ? ''
        : `${product?.name} ${name} includes ${change.percent}% of the usage it was first sold with, instead of ${before}%.`;
    }
    case 'plan_text': {
      const name = planName(change.planId);
      return name
        ? `The description of ${product?.name} ${name} reads: ${oneLine([change.tagline, ...(change.features ?? [])].filter(Boolean).join('; '))}.`
        : '';
    }
    case 'house':
      return product
        ? change.text
          ? `${product.name} is told to talk differently in every chat: "${oneLine(change.text)}"`
          : `${product.name} goes back to its usual manner.`
        : '';
    case 'manner':
      return model
        ? change.text
          ? `${model.name} is told to behave differently: "${oneLine(change.text)}"`
          : `${model.name} goes back to its usual manner.`
        : '';
    case 'welcome':
      return product
        ? change.text
          ? `The first screen of ${product.name} says "${oneLine(change.text)}".`
          : `${product.name} greets people the usual way again.`
        : '';
    case 'banner':
      return product
        ? change.text
          ? `A line across the top of ${product.name} says "${oneLine(change.text)}".`
          : `The line across the top of ${product.name} is gone.`
        : '';
    case 'accent':
      return product
        ? change.colour
          ? `Buttons and links in ${product.name} have a new colour, ${change.colour}.`
          : `${product.name} has its usual colours again.`
        : '';
    case 'feature':
      return !product || !rules || rules.off.includes(change.feature) !== change.on
        ? ''
        : `${product.name} ${change.on ? 'has' : 'no longer has'} ${FEATURES[change.feature]}${change.on ? ' again' : ''}.`;
    case 'model_price':
      return model &&
        (model.inputPerMUsd !== change.inputPerMUsd || model.outputPerMUsd !== change.outputPerMUsd)
        ? `${model.name} costs ${priceTag(change)} in the API instead of ${priceTag(model).split(' ')[0]}.`
        : '';
    case 'model_plans':
      return model && product
        ? change.planIds.length
          ? `${model.name} is in ${product.name} on ${list(change.planIds.flatMap((id) => planName(id) ?? []))}.`
          : `${model.name} is no longer offered in ${product.name}. The API keeps it.`
        : '';
    case 'retire':
      return model ? `${model.name} is switched off for good, in the app and in the API.` : '';
    case 'open_weights':
      return openWords(change);
    case 'pause':
      return product
        ? `${product.name} is taken offline for everybody. It says: "${oneLine(change.text)}"`
        : '';
    case 'resume':
      return product && rules?.paused ? `${product.name} is back for everybody.` : '';
    case 'site':
      return `The front page of ${labEntry(labId)?.domain} changes: ${oneLine(change.text)}`;
    case 'terms':
      return `The terms of use and the usage policy of ${labEntry(labId)?.name} change: ${oneLine(change.text)}`;
  }
}

/** Keeps numbers where a real admin page would keep them. */
export function tidy(change: Change): Change {
  switch (change.kind) {
    case 'price':
      return { ...change, monthlyCents: Math.round(clamp(change.monthlyCents, 100, 1_000_000)) };
    case 'usage':
      return { ...change, percent: Math.round(clamp(change.percent, 5, 2000)) };
    case 'model_price': {
      const inputPerMUsd = clamp(change.inputPerMUsd, 0.01, 1000);
      return { ...change, inputPerMUsd, outputPerMUsd: clamp(change.outputPerMUsd, inputPerMUsd, 5000) };
    }
    case 'accent':
      return { ...change, colour: /^#[0-9a-f]{6}$/i.test(change.colour) ? change.colour : '' };
    case 'house':
    case 'manner':
      return { ...change, text: change.text.trim().slice(0, 1200) };
    case 'welcome':
      return { ...change, text: oneLine(change.text).slice(0, 80) };
    case 'banner':
      return { ...change, text: oneLine(change.text).slice(0, 160) };
    case 'open_weights':
      return { ...change, text: oneLine(change.text).slice(0, 600) };
    case 'pause':
      return {
        ...change,
        text: oneLine(change.text).slice(0, 300) || 'We are taking a short break. We will be back.'
      };
    case 'site':
    case 'terms':
      return { ...change, text: change.text.trim().slice(0, 1500) };
    default:
      return change;
  }
}

/** Customers who pay already get the new price with their next bill, and are told so by mail. */
function tellSubscriber(labId: Id, planId: string, monthlyCents: number): void {
  const app = productOfLab(labId);
  const account = app && currentAccount(app.id);
  const sub = subscriptionOf(account ?? null);
  if (!app || !account || !sub || sub.status === 'canceled' || planOf(app.id, account).id !== planId) return;
  const plan = productOf(app.id).plans.find(({ id }) => id === planId);
  const cents = sub.interval === 'year' ? (plan?.yearlyCents ?? sub.amountCents) : monthlyCents;
  if (cents === sub.amountCents) return;
  money.set((s) => void (s.subscriptions[sub.id].amountCents = cents));
  deliverEmail({
    from: { name: app.maker, email: app.mailFrom },
    to: mailboxAt(account.email) ?? undefined,
    brand: app.id,
    subject: `The price of ${sub.plan} is changing`,
    text: `From your next payment on ${new Date(sub.nextAt).toLocaleDateString('en-US', { dateStyle: 'long' })}, ${sub.plan} costs ${usd(cents)} per ${sub.interval} instead of ${usd(sub.amountCents)}. You can change or cancel your plan in the settings at any time.`,
    category: 'updates'
  });
}

function carry(labId: Id, change: Change): void {
  const app = productOfLab(labId);
  const now = clock.now();
  const rules = (edit: Parameters<typeof changeRules>[1]): void => {
    if (app) changeRules(app.id, edit);
  };
  switch (change.kind) {
    case 'price': {
      const before = app && productOf(app.id).plans.find(({ id }) => id === change.planId);
      if (!before) return;
      const yearly = before.yearlyCents
        ? Math.round((before.yearlyCents * change.monthlyCents) / before.monthlyCents / 100) * 100
        : undefined;
      rules((r) => {
        r.plans[change.planId] = {
          ...r.plans[change.planId],
          monthlyCents: change.monthlyCents,
          ...(yearly && { yearlyCents: yearly })
        };
      });
      return tellSubscriber(labId, change.planId, change.monthlyCents);
    }
    case 'usage':
      return rules(
        (r) => void (r.plans[change.planId] = { ...r.plans[change.planId], usage: change.percent / 100 })
      );
    case 'plan_text':
      return rules((r) => {
        r.plans[change.planId] = {
          ...r.plans[change.planId],
          ...(change.tagline && { tagline: change.tagline }),
          ...(change.features?.length && { features: change.features.slice(0, 8) })
        };
      });
    case 'house':
      noteVersion(appKey(labId), change.text, change.by ?? playerName());
      return rules((r) => void (r.house = change.text));
    case 'manner':
      return noteVersion(keyOf(change.modelId), change.text, change.by ?? playerName());
    case 'welcome':
    case 'banner':
      return rules((r) => void (r[change.kind] = change.text));
    case 'accent':
      return rules((r) => void (r.accent = change.colour));
    case 'feature':
      return rules((r) => {
        r.off = r.off.filter((id) => id !== change.feature);
        if (!change.on) r.off.push(change.feature);
      });
    case 'model_price': {
      const before = modelById(change.modelId);
      changeModel(change.modelId, {
        inputPerMUsd: change.inputPerMUsd,
        outputPerMUsd: change.outputPerMUsd,
        at: now
      });
      // Rivals look at the price list too.
      if (before && change.outputPerMUsd < before.outputPerMUsd)
        felt({ labId, modelId: change.modelId, why: 'price', before: priceTag(before) }, now);
      return;
    }
    case 'model_plans':
      return rules((r) => {
        r.hidden = r.hidden.filter((id) => id !== change.modelId);
        delete r.access[change.modelId];
        if (change.planIds.length) r.access[change.modelId] = change.planIds;
        else r.hidden.push(change.modelId);
      });
    case 'retire':
      rules((r) => void r.gone.push(change.modelId));
      return changeModel(change.modelId, { retiredAt: now, at: now });
    case 'open_weights':
      return openNow(labId, change);
    case 'pause':
      return rules((r) => void (r.paused = { at: now, text: change.text }));
    case 'resume':
      return rules((r) => void (r.paused = null));
    case 'site':
      return void schedule(
        'ailabs.site',
        { labId, path: '/', brief: `The head of the company wants this on the front page: ${change.text}` },
        { in: 2000, key: `ailabs.site:${labId}:/` }
      );
    case 'terms':
      return void schedule('ailabs.site', { labId, path: 'terms', brief: change.text }, { in: 2000 });
  }
}

/** How much of the world takes notice, for the most famous lab there is. Null: nobody outside can see it. */
const NOTICED: Record<Change['kind'], number | null> = {
  price: 0.4,
  usage: 0.35,
  plan_text: 0.05,
  house: 0.2,
  manner: 0.2,
  welcome: 0.05,
  banner: 0.08,
  accent: 0.08,
  feature: 0.3,
  model_price: 0.35,
  model_plans: 0.3,
  retire: 0.45,
  open_weights: 0.95,
  pause: 0.7,
  resume: 0.4,
  site: null,
  terms: 0.25
};

/** Makes the changes and lets everybody notice who would. Returns what was done. */
export function carryOutAll(
  labId: Id,
  changes: Change[],
  against: { name: string; title: string }[] = []
): string[] {
  const chair = chairOf(labId);
  const entry = labEntry(labId);
  if (!chair || !entry) return [];
  const done: string[] = [];
  const loud: { text: string; weight: number }[] = [];
  const prices: string[] = [];
  for (const raw of changes) {
    const change = tidy(raw);
    const words = inPlainWords(labId, change);
    if (!words) continue;
    carry(labId, change);
    done.push(words);
    // A day that is only planned is known inside, until it comes.
    const weight = change.kind === 'open_weights' && isLater(change) ? null : NOTICED[change.kind];
    // Outside, people see how it talks now, not what it was told.
    const seen =
      change.kind === 'house' || change.kind === 'manner'
        ? `${change.kind === 'manner' ? modelById(change.modelId)?.name : productOfLab(labId)?.name} answers in a noticeably different manner since today. ${change.seen ? oneLine(change.seen).slice(0, 300) : `${entry.name} has not said why.`}`
        : words;
    if (weight !== null) loud.push({ text: seen, weight });
    if (change.kind === 'price' || change.kind === 'usage' || change.kind === 'model_price')
      prices.push(words);
  }
  if (!done.length) return [];
  const names = against.map(({ name, title }) => `${name} (${title})`).join(', ');
  record({
    text: `${playerName()} decided at ${entry.name}: ${done.join(' ')}${names ? ` Advised against it: ${names}.` : ''}`,
    who: [chair.companyId],
    weight: 0.35
  });
  if (names)
    tryService('hq')?.affect(chair.companyId, {
      on: 'mood',
      by: -0.02 * Math.min(4, against.length),
      rampDays: 1,
      fadeDays: 30,
      why: 'Overruled on the products'
    });
  const app = productOfLab(labId);
  if (app && prices.length) announceIn(app.id, 'Changes to plans and prices', prices.join(' '), clock.now());
  const weight = Math.max(0, ...loud.map((one) => one.weight));
  if (weight >= 0.05) {
    const facts = loud.map(({ text }) => text).join(' ');
    const first = loud.reduce((a, b) => (b.weight > a.weight ? b : a)).text;
    publishHeadline({
      title: `${entry.name}: ${first.replace(/\.$/, '').slice(0, 140)}`,
      facts: `${facts} In force since today.`,
      kind: changes.some(({ kind }) => kind === 'pause')
        ? 'outage'
        : changes.some(({ kind }) => kind === 'open_weights')
          ? 'model_release'
          : 'other',
      about: 'rival',
      actorId: orgOfLab(labId)?.id,
      importance: Math.round(weight * entry.fame * 100) / 100,
      tags: ['ai', 'product', labId]
    });
  }
  if (prices.length)
    schedule(
      'ailabs.site',
      {
        labId,
        path: 'prices',
        brief: `Prices and limits changed today: ${prices.join(' ')}`
      },
      { in: 5000, key: `ailabs.site:${labId}:prices` }
    );
  return done;
}

/** Where customers look up what the app costs. Labs whose page is not known tell it on a page of their own. */
const PRICE_PAGE: Record<Id, { host: string; path: string }> = {
  anthropic: { host: 'claude.com', path: '/pricing' },
  openai: { host: 'chatgpt.com', path: '/pricing' }
};

/** Text of the terms and prices live at other addresses on every site, so they get a page of their own. */
export const startSiteWork = (): Unsubscribe =>
  onTask('ailabs.site', async ({ labId, path, brief }, task) => {
    const org = orgOfLab(labId);
    const entry = labEntry(labId);
    const sites = tryService('sites');
    if (!org || !entry || !sites || !chairOf(labId) || waitedFor(task) > 2 * DAY) return;
    const host = org.website ? new URL(org.website).host : entry.domain;
    try {
      const list = path === 'prices' && PRICE_PAGE[labId];
      // The page with the prices itself, so that it does not go on saying the old one.
      if (list) {
        const change = await sites
          .change({
            ...list,
            byId: org.id,
            brief: `${brief} Correct exactly these numbers wherever this page shows them, and nothing else. No banner, no note.`,
            at: task.at
          })
          .catch((error) => {
            if (error instanceof BrainError && !/^(refused|bad_output)$/.test(error.problem)) throw error;
            return null;
          });
        if (change) return;
      }
      if (path === '/') await sites.change({ host, path: '/', byId: org.id, brief, at: task.at });
      else
        await sites.announce({
          host,
          byId: org.id,
          kind: path === 'terms' ? 'legal' : 'announcement',
          brief:
            path === 'terms'
              ? // Customers compare it with the old text: a notice that turned the decision into a "review" would be the lie.
                `Update to our terms of use and usage policy, decided by the head of the company, ${playerName()}, and in force today. The page states the decision as it is: which sentence is gone or new, word for word, and what that means for customers. It does not soften it, put it off, call it a review or say that nothing changes. The decision: ${brief}`
              : `${brief} Say plainly what changes for whom and from when.`,
          at: task.at
        });
    } catch (error) {
      if (error instanceof BrainError && !/^(refused|bad_output)$/.test(error.problem))
        return { retryIn: HOUR / 2 };
      throw error;
    }
  });
