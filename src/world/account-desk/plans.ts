import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { schedule } from '@/kernel/scheduler';
import { inHomeTime } from '../brief';
import { money, nextRenewal, refund, usd } from '../money';
import { getActor } from '../actors';
import { customers, homeOf, logLine } from './files';
import type { Ability, Actor } from '@/contracts/actors';
import type { Cents, Unsubscribe } from '@/contracts/common';
import type { Subscription } from '@/contracts/money';

/*
 * Whoever sells a plan can always do three things about it, in every app: give time for nothing, make it cheaper, give
 * the last payment back. What a product can do beyond that stands with the product.
 */

const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const GENERIC = new Set(['the', 'inc', 'corp', 'llc', 'ltd', 'com', 'www', 'app', 'support', 'team']);

/** 'X Corp.', 'GOOGLE *Colab' and 'Amazon Prime' are what stands on the statements of X, Google and Amazon. */
function theirs(actor: Actor): (merchant: string) => boolean {
  const [first] = words(actor.name).filter((word) => !GENERIC.has(word));
  const host = homeOf(actor)?.split('.').at(-2);
  return (merchant) => {
    const on = words(merchant);
    return on.includes(first) || (!!host && host.length > 2 && on.includes(host));
  };
}
const day = (at: number): string => inHomeTime(at, { month: 'long', day: 'numeric', year: 'numeric' });

/** Whose plans can be taken in this world. A landlord has no plan to make cheaper. */
const SELLS_PLANS =
  /(^|\.)(vercel|cloudflare|github|discord|x|linkedin|openai|anthropic|claude|google|amazon|namecheap|cursor|perplexity|mistral)\.(com|ai|co)$|(^|\.)huggingface\.co$/;
/** So long an agreed price waits for the customer. */
const WAITS = 90 * DAY;

const agreedWith = (merchant: string): [string, { off: number; plan: string; until: number }] | undefined =>
  Object.entries(customers.get().prices ?? {}).find(([actorId, { until }]) => {
    const actor = getActor(actorId);
    return until > clock.now() && !!actor && theirs(actor)(merchant);
  });
const reduced = (cents: Cents, off: number): Cents => Math.round(cents * (1 - off / 100));

/** What a plan costs this customer: the list price, or what was agreed before they took it. */
export function agreedPrice(merchant: string, listCents: Cents): Cents {
  const agreed = agreedWith(merchant);
  return agreed ? reduced(listCents, agreed[1].off) : listCents;
}

/** The first plan they take after that has the agreed price from its first payment on, wherever it was bought. */
export const keepPrices = (): Unsubscribe =>
  bus.on('money.subscription', ({ subscription, event }) => {
    const agreed = event === 'started' ? agreedWith(subscription.merchant) : undefined;
    if (!agreed) return;
    const [actorId, { off }] = agreed;
    const { id, amountCents, merchant, plan, trialUntil } = subscription;
    const cents = reduced(amountCents, off);
    money.set((s) => void (s.subscriptions[id].amountCents = cents));
    const charged =
      !trialUntil &&
      money.get().txns.find((txn) => txn.merchant === merchant && txn.amountCents === -amountCents);
    if (charged) refund(charged.id, amountCents - cents);
    customers.set((s) => void delete s.prices[actorId]);
    logLine(actorId, 'them', `${plan}: ${usd(cents)} instead of ${usd(amountCents)}, as agreed`);
  });

export function planChanges(actor: Actor, others: Ability[]): Ability[] {
  const mine = theirs(actor);
  const { subscriptions, txns } = money.get();
  const plans = Object.values(subscriptions).filter(
    ({ merchant, status, amountCents }) => status !== 'canceled' && amountCents > 0 && mine(merchant)
  );
  const now = clock.now();
  const paid = others.some(({ id }) => /refund|billing_error/.test(id))
    ? undefined
    : txns.find(
        (txn) =>
          txn.amountCents < 0 &&
          txn.status === 'posted' &&
          !!txn.cardId &&
          now - txn.at < 30 * DAY &&
          mine(txn.merchant)
      );
  // The Pro plan of Vercel bills its usage at every renewal, so its time cannot be moved.
  const free = plans.filter(({ ref }) => ref !== 'vercel:pro');
  const pick = (text = ''): Subscription =>
    plans.find(({ plan }) => text.toLowerCase().includes(plan.toLowerCase())) ?? plans[0];
  const list: Ability[] = [];
  if (free.length)
    list.push({
      id: 'free_time_on_plan',
      what: `give free time on a plan they pay for, after an outage or a mistake of yours, or to keep a good customer. text: the plan (${free.map(({ plan }) => plan).join('; ')}). amount: how many billing periods, 1 to 3. The next payment moves back by as much.`,
      allow: ({ amount = 0 }) => (amount >= 1 && amount <= 3 ? true : 'one to three periods'),
      run: ({ amount = 1, text }) => {
        const plan = pick(text);
        let nextAt = Math.max(plan.nextAt, now);
        for (let i = 0; i < Math.round(amount); i++) {
          nextAt = nextRenewal(nextAt, plan.interval, plan.trialUntil ?? plan.startedAt);
          money.set((s) => void (s.subscriptions[plan.id].nextAt = nextAt));
          // A renewal that costs nothing: whatever the product hangs on a renewal (a year for a domain, units) comes too.
          const subscription = { ...money.get().subscriptions[plan.id], amountCents: 0 };
          bus.emit('money.subscription', { subscription, event: 'renewed' });
        }
        schedule('money.renew', { subscriptionId: plan.id }, { at: nextAt, key: `renew:${plan.id}` });
        return `${plan.plan} costs nothing until ${day(nextAt)}.`;
      }
    });
  if (plans.length)
    list.push({
      id: 'lower_plan_price',
      what: `make a plan cheaper for this customer from the next payment on. text: the plan (${plans.map(({ plan, amountCents, interval }) => `${plan}, ${usd(amountCents)} per ${interval}`).join('; ')}). amount: percent off, 5 to 50. For somebody about to leave, a student, a charity or a big customer; never just because they ask.`,
      allow: ({ amount = 0 }) => (amount >= 5 && amount <= 50 ? true : 'between 5 and 50 percent'),
      run: ({ amount = 10, text }) => {
        const plan = pick(text);
        const cents = Math.round(plan.amountCents * (1 - amount / 100));
        money.set((s) => void (s.subscriptions[plan.id].amountCents = cents));
        return `${plan.plan} costs ${usd(cents)} per ${plan.interval} from the next payment on.`;
      }
    });
  if (!plans.length && SELLS_PLANS.test(homeOf(actor) ?? ''))
    list.push({
      id: 'price_for_new_plan',
      what: 'agree on a lower price for a plan of yours this customer has not taken yet. text: the name of the plan. amount: percent off, 5 to 50. It holds from the first payment on when they take the plan within 90 days. The only way a lower price is real before they have a plan; never just because they ask. Say the percentage and the price that comes out.',
      allow: ({ amount = 0 }) => (amount >= 5 && amount <= 50 ? true : 'between 5 and 50 percent'),
      run: ({ amount = 10, text = 'your plan' }) => {
        const plan = text.trim().slice(0, 60) || 'your plan';
        const until = now + WAITS;
        customers.set((s) => {
          s.prices ??= {};
          s.prices[actor.id] = { off: Math.round(amount), plan, until };
        });
        return `${plan}: ${Math.round(amount)} percent off from the first payment on, when it is taken by ${day(until)}.`;
      }
    });
  if (paid)
    list.push({
      id: 'refund_last_payment',
      what: `give the last payment back, all of it or a part: ${usd(-paid.amountCents)} on ${day(paid.at)}${paid.memo ? ` for ${paid.memo}` : ''}. Only by your own refund rules, or when something went wrong. amount: dollars, or nothing for all of it.`,
      allow: ({ amount }) =>
        amount === undefined || (amount > 0 && amount * 100 <= -paid.amountCents)
          ? true
          : 'not more than was paid',
      run: ({ amount }) => {
        const back = refund(paid.id, amount === undefined ? undefined : Math.round(amount * 100));
        return back ? `${usd(back.amountCents)} went back to the customer.` : 'It had gone back already.';
      }
    });
  return list;
}
