import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { agreementsWith } from '@/world/agreements';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { changeTalk, saveTalk, talkWith } from '@/world/partners';
import { playerName } from '@/world/player';
import { brands, offeredLately } from './state';
import type { XAccount, XPost } from '@/contracts/social';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Guest } from './choose';
import type { NewOffer } from './words';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The day an offer ends. */
    'brands.lapse': { actorId: Id; at: Ms };
  }
}

/** Money a brand has for one post, and what it says first. Real advertisers pay by the views, and never the best price first. */
export interface Budget {
  openingCents: Cents;
  limitCents: Cents;
}

/** $87.41 is not a price anybody names. */
const round = (cents: Cents): Cents => {
  const step = cents < 200_00 ? 5_00 : cents < 1_000_00 ? 25_00 : cents < 10_000_00 ? 100_00 : 500_00;
  return Math.max(step, Math.round(cents / step) * step);
};

/**
 * `worth` is what the usual views would cost as advertising. Below that stands what a social media team can spend without
 * asking anybody: a small account that is funny is worth a hundred dollars to them.
 */
export function budgetFor(seed: string, worth: { low: Cents; high: Cents }, follows: number): Budget {
  const random = rng(`budget:${seed}`);
  const pocket = random.float(120_00, 420_00);
  const limitCents = round(
    clamp(Math.max(pocket, random.float(worth.low, worth.high * 1.3)), 100_00, 60_000_00 + follows)
  );
  return { limitCents, openingCents: round(limitCents * random.float(0.38, 0.62)) };
}

/** Whether one of them may put something on the table under this post, and with what money. */
export function offerRoom(
  post: Pick<XPost, 'id'>,
  account: XAccount,
  guests: Guest[],
  turn: number,
  now = clock.now()
): { handles: string[]; budget: Budget } | null {
  if (tryService('x.offers')?.open(account.id) === false) return null;
  const recent = brands.get().offers.filter((one) => now - one.at < 7 * DAY);
  // Two or three a week for somebody unknown, more for somebody everybody reads.
  if (recent.length >= 3 + Math.floor(Math.log10(account.followers + 1))) return null;
  const handles = guests
    .filter(({ handle, listener }) => !listener?.person && !offeredLately(handle, now))
    .map(({ handle }) => handle);
  // The first one comes early, or nobody finds out that it can happen. A talk that goes well helps.
  const chance = !brands.get().offers.length ? 0.85 : turn > 1 ? 0.6 : 0.4;
  if (!handles.length || !rng(`offer:${post.id}`).chance(chance)) return null;
  const worth = tryService('social')?.postWorth(account.id) ?? { low: 0, high: 0 };
  return { handles, budget: budgetFor(post.id, worth, account.followers) };
}

const STANDS = 7 * DAY;

/** An offer is out: they write to the player, remember their own terms, and it stands on the Partnerships page. */
export function makeOffer(
  offer: NewOffer,
  { actor, handle, account, budget }: { actor: Actor; handle: string; account: XAccount; budget: Budget },
  at: Ms
): void {
  const until = at + STANDS;
  const paid = offer.kind === 'paid_post';
  const text = offer.message.trim().slice(0, 900);
  if (!text) return;
  const condition = offer.condition.trim().slice(0, 200);
  const what = offer.what.trim().slice(0, 120);
  const wants = offer.wants.trim().slice(0, 200);
  const word = account.companyId ? `the company behind @${account.handle}` : playerName();
  if (paid) {
    const deal = `One post on X by @${account.handle}: ${wants || what}. First offer ${usd(budget.openingCents)}, paid to their bank account after the post is online.`;
    saveTalk({
      actorId: actor.id,
      openedAt: at,
      by: 'them',
      ...(account.companyId && { companyId: account.companyId }),
      idea: `${actor.name} would like ${word} to post about them: ${deal}`,
      channel: 'x_dm',
      said: [{ from: 'actor', text, at }],
      // They know what they want before they write; nobody has to think it up for them later.
      view: {
        who: `Whoever runs the social media of ${actor.name} and has a small budget of their own. Quick, informal, in the voice of the account; may close this alone.`,
        text: `We want this post, today rather than next month. Opened with ${usd(budget.openingCents)}; can go up to ${usd(budget.limitCents)} for one post and not a dollar beyond, never says so and moves in small steps, a little for every good argument. ${condition ? `Still has to tell them before anything is signed: ${condition}. ` : ''}Once they say yes to a sum: a contract at once (send_contract) with exactly two duties, the post on X that mentions @${handle} within a few days and the payment after it is online. Walks away from rudeness, from spam and from anybody who wants more than the limit twice.`,
        at
      }
    });
    noteAbout(
      actor.id,
      `Asked ${word} for a paid post on X: ${wants || what}. Offered ${usd(budget.openingCents)} first; the most is ${usd(budget.limitCents)}.${condition ? ` Not mentioned yet: ${condition}` : ''}`,
      3,
      8,
      at
    );
  } else noteAbout(actor.id, `Offered ${word} something free: ${what}. Waits for the address.`, 3, 6, at);

  brands.set((s) => {
    s.offers.push({ actorId: actor.id, handle, at, until, ...(paid && { limitCents: budget.limitCents }) });
    if (!paid)
      s.gifts.push({
        id: newId('gift'),
        actorId: actor.id,
        accountId: account.id,
        handle,
        name: actor.name,
        what,
        kind: offer.kind === 'food' ? 'food' : 'parcel',
        valueCents: 1500 + (hash(`${handle}:${what}`) % 6000),
        at,
        until
      });
  });
  bus.emit('x.stranger', { accountId: account.id, actorId: actor.id, text, at });
  bus.emit('brand.offered', {
    accountId: account.id,
    actorId: actor.id,
    handle,
    name: actor.name,
    wants: paid ? wants || what : 'Nothing. It is a present, they only need to know where to send it.',
    gives: paid ? usd(budget.openingCents) : what,
    ...(paid && { openingCents: budget.openingCents }),
    at,
    until
  });
  record({
    text: paid
      ? `${actor.name} offered ${word} ${usd(budget.openingCents)} for a post on X: ${wants || what}`
      : `${actor.name} offered ${word} a present: ${what}`,
    who: [actor.id],
    weight: 0.3,
    at,
    mine: true
  });
  schedule('brands.lapse', { actorId: actor.id, at }, { at: until, key: `brands.lapse:${actor.id}` });
}

/** Nobody answered in a week: the money went to somebody else. */
export function lapse(actorId: Id, offeredAt: Ms, now: Ms): void {
  const talk = talkWith(actorId);
  const actor = getActor(actorId);
  brands.set((s) => {
    s.gifts = s.gifts.filter((one) => one.actorId !== actorId || one.sentAt || one.until > now);
  });
  if (!talk || talk.over || talk.openedAt !== offeredAt || !actor) return;
  const lastWord = Math.max(0, ...talk.said.filter(({ from }) => from === 'player').map(({ at }) => at));
  if (agreementsWith(actorId).some((one) => one.offeredAt >= offeredAt) || now - lastWord < 3 * DAY) return;
  changeTalk(
    actorId,
    (t) =>
      void (t.over = { at: now, by: 'them', why: 'Nobody answered, and the budget went to somebody else' })
  );
  noteAbout(actorId, 'Never got an answer to the offer. Took it back.', -3, 0, now);
}
