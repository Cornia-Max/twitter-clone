import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { deliverEmail, greeting } from '@/world/comms';
import { record } from '@/world/journal';
import { availableCents, charge, money, resolveSource, subscribe, usd } from '@/world/money';
import { findOrg } from '@/world/orgs';
import { playerName } from '@/world/player';
import { inHomeTime } from '@/world/brief';
import { appraise, askingPrice, WANTED } from './appraise';
import { marketTime, move } from './moves';
import { names } from './state';
import type { Cents, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Auction, AuctionBid, Rival } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Works out who else is after a name once the player is. */
    'web.market.rivals': { name: string };
    'web.market.bid': { name: string; by: string };
    'web.market.close': { name: string };
  }
}

export const MARKET = 'Namecheap Market';
export const COMMISSION = 0.1;
const SLOT = 3 * HOUR;
const LIFE = 7 * DAY;
/** A bid this close to the end moves the end, so that nobody wins by being the last to press. */
const EXTENSION = 5 * MINUTE;

export const marketUrl = (name = ''): string =>
  `https://www.namecheap.com/market/${name ? `${encodeURIComponent(name)}/` : ''}`;

/* ---------------------------------------------- what others have for sale ----------------------------------------- */

const WORDS = [...WANTED].filter((word) => word.length > 2 && word.length < 8);
const ENDINGS = ['com', 'com', 'com', 'com', 'com', 'io', 'ai', 'net', 'org', 'co'];

/** The name whose owner let it run out at this time: the same one for everybody who works it out. */
function lotOf(slot: number): Auction | null {
  const r = rng(`market:lot:${slot}`);
  const tld = r.pick(ENDINGS);
  const [word, second] = [r.pick(WORDS), r.pick(WORDS)];
  const name = `${word}${(tld !== 'com' && r.chance(0.5)) || second === word ? '' : second}.${tld}`;
  const org = findOrg(name);
  if (org?.domain === name) return null;
  const startsAt = slot * SLOT + r.int(0, 150) * MINUTE;
  const worth = appraise(name, startsAt - 8 * 365 * DAY, startsAt);
  const startCents = r.pick([1000, 2500, 5000, 6900]);
  // An auction among traders ends well below what a buyer who needs the name would pay.
  const limits = Array.from(
    // A good name does not go unnoticed.
    { length: worth > 1500 ? r.int(3, 6) : r.int(1, 4) },
    () =>
      [
        `${r.int(10_000, 99_999)}`,
        Math.round(worth * (worth > 1500 ? r.float(0.12, 0.5) : r.float(0.04, 0.42))) * 100
      ] as const
  ).filter(([, cents]) => cents >= startCents);
  const lot: Auction = {
    name,
    startsAt,
    endsAt: startsAt + LIFE,
    startCents,
    worthCents: Math.round(worth) * 100,
    bids: [],
    limits: Object.fromEntries(limits),
    rivals: limits.map(([handle, limitCents]) => ({
      handle,
      limitCents,
      manner: r.pick(['steady', 'steady', 'proxy', 'late'] as const)
    }))
  };
  const top = limits.map(([, cents]) => cents).sort((a, b) => b - a);
  if (!top.length) return lot;
  // Up to what the second one is ready to pay, most of it on the last days.
  const last = Math.max(startCents, Math.min(top[0], (top[1] ?? startCents) + stepAt(top[1] ?? startCents)));
  const count =
    top.length === 1 ? 1 : Math.min(18, 2 + Math.floor(Math.log(last / startCents + 1) * r.float(1.5, 3)));
  const leader = limits.find(([, cents]) => cents === top[0])![0];
  const others = limits.filter(([handle]) => handle !== leader).map(([handle]) => handle);
  const times = Array.from(
    { length: count },
    () => LIFE * (1 - r.next() ** 2 * 0.98) - r.int(20, 600) * SECOND
  )
    .map((t) => Math.max(HOUR, t))
    .sort((a, b) => a - b);
  let price = 0;
  lot.bids = times.map((t, i): AuctionBid => {
    const share = count === 1 ? 0 : (i / (count - 1)) ** 1.6;
    price = Math.max(price + (i ? stepAt(price) : 0), roundBid(startCents * (last / startCents) ** share));
    return {
      by: (count - 1 - i) % 2 === 0 || !others.length ? leader : r.pick(others),
      cents: Math.min(price, top[0]),
      at: startsAt + t
    };
  });
  return lot;
}

/** The least by which a bid has to beat the one before. */
export const stepAt = (cents: Cents): Cents =>
  cents < 10_000
    ? 500
    : cents < 50_000
      ? 1000
      : cents < 250_000
        ? 2500
        : cents < 1_000_000
          ? 10_000
          : cents < 5_000_000
            ? 25_000
            : cents < 50_000_000
              ? 100_000
              : 500_000;
const roundBid = (cents: Cents): Cents => Math.round(cents / 500) * 500;

/** As it stands at this moment. */
const at = (lot: Auction, now: Ms): Auction => ({ ...lot, bids: lot.bids.filter((bid) => bid.at <= now) });

/** Everything that can be bid on now, what ends first in front. */
export function openAuctions(now: Ms): Auction[] {
  const mine = names.get().auctions ?? {};
  const found = new Map<string, Auction>();
  for (let slot = Math.floor((now - LIFE) / SLOT) - 1; slot <= Math.floor(now / SLOT); slot++) {
    const lot = lotOf(slot);
    if (lot && lot.startsAt <= now && lot.endsAt > now) found.set(lot.name, at(lot, now));
  }
  for (const lot of Object.values(mine))
    if (lot.endsAt > now && !lot.result) found.set(lot.name, lot);
    else found.delete(lot.name);
  return [...found.values()].sort((a, b) => a.endsAt - b.endsAt);
}

export const auctionOf = (name: string, now: Ms): Auction | undefined =>
  names.get().auctions?.[name] ?? openAuctions(now).find((lot) => lot.name === name);

export const priceNow = (lot: Auction): Cents => lot.bids.at(-1)?.cents ?? lot.startCents;
export const leaderOf = (lot: Auction): string | undefined => lot.bids.at(-1)?.by;
export const leastBid = (lot: Auction): Cents =>
  lot.bids.length ? priceNow(lot) + stepAt(priceNow(lot)) : lot.startCents;

/* ------------------------------------------------------- the law ---------------------------------------------------- */

/**
 * Bidding by proxy: everybody names the most they would pay, and the market bids for them, one step above the second.
 * Between two equal limits the earlier one leads.
 */
export function raise(lot: Auction, by: string, limit: Cents, when: Ms): Auction {
  const leader = leaderOf(lot);
  const limits = { ...lot.limits, [by]: Math.max(limit, lot.limits[by] ?? 0) };
  if (leader === by) return { ...lot, limits };
  if (limit < leastBid(lot)) return lot;
  const held = leader ? Math.max(lot.limits[leader] ?? 0, priceNow(lot)) : 0;
  const bids = [...lot.bids];
  if (!leader) bids.push({ by, cents: lot.startCents, at: when });
  else if (limit > held) bids.push({ by, cents: Math.min(limit, held + stepAt(held)), at: when });
  else {
    bids.push({ by, cents: limit, at: when });
    bids.push({ by: leader, cents: Math.min(held, limit + stepAt(limit)), at: when });
  }
  return {
    ...lot,
    limits,
    bids: bids.slice(-60),
    endsAt: lot.endsAt - when <= EXTENSION ? when + EXTENSION : lot.endsAt
  };
}

/** Who bids next, and when: one of those who could still pay more, in the way they go about it. */
export function nextBid(lot: Auction, now: Ms): { by: string; at: Ms } | null {
  const leader = leaderOf(lot);
  const least = leastBid(lot);
  const plans = lot.rivals
    .filter(({ handle, limitCents }) => handle !== leader && limitCents >= least)
    .map(({ handle, manner }) => {
      const r = rng(`${lot.name}:${handle}:${lot.bids.length}`);
      const left = lot.endsAt - now;
      if (left <= EXTENSION + SECOND) return { by: handle, at: now + r.int(20, 150) * SECOND };
      if (manner === 'late') return { by: handle, at: lot.endsAt - r.int(35, 240) * SECOND };
      const wait = r.int(6, manner === 'proxy' ? 90 : 420) * MINUTE;
      return { by: handle, at: now + Math.min(wait, left * r.float(0.2, 0.7)) };
    })
    .filter((plan) => plan.at < lot.endsAt)
    .sort((a, b) => a.at - b.at);
  return plans[0] ?? null;
}

/* -------------------------------------------------- the player's part ---------------------------------------------- */

const save = (lot: Auction): void =>
  names.set((s) => {
    s.auctions ??= {};
    s.auctions[lot.name] = lot;
  });

function plan(lot: Auction, now: Ms): void {
  const next = nextBid(lot, now) ?? undefined;
  save({ ...lot, next });
  if (next)
    schedule(
      'web.market.bid',
      { name: lot.name, by: next.by },
      { at: next.at, key: `market.bid:${lot.name}` }
    );
  else cancelTask(`market.bid:${lot.name}`);
  schedule('web.market.close', { name: lot.name }, { at: lot.endsAt, key: `market.close:${lot.name}` });
}

const MEMBER = 'Namecheap Market yearly access';
export const MEMBER_FEE: Cents = 500;
export const mayBid = (): boolean =>
  Object.values(money.get().subscriptions).some(
    ({ plan: name, status }) => name === MEMBER && status !== 'canceled'
  );
export function join(source: PaySource): string | null {
  if (mayBid()) return null;
  const started = subscribe({
    merchant: 'Namecheap',
    plan: MEMBER,
    amountCents: MEMBER_FEE,
    interval: 'year',
    source,
    category: 'domains',
    ref: 'namecheap:market'
  });
  return started.ok ? null : started.message;
}

/** Bids for the player up to this limit. Null when it stands, whether it leads or not. */
export function placeBid(name: string, limit: Cents, source: PaySource): string | null {
  const now = clock.now();
  const lot = auctionOf(name, now);
  if (!lot || lot.result || lot.endsAt <= now) return 'This auction is over.';
  if (lot.domainId) return 'You cannot bid on your own domain.';
  if (!mayBid()) return 'Get access to bidding first.';
  const before = lot.limits.me ?? 0;
  if (!Number.isFinite(limit)) return 'Enter an amount in dollars.';
  if (leaderOf(lot) === 'me' ? limit <= before : limit < leastBid(lot))
    return leaderOf(lot) === 'me'
      ? `You lead with a limit of ${usd(before)}. A new limit has to be higher.`
      : `The least you can bid now is ${usd(leastBid(lot))}.`;
  // A bid is binding, so the money has to be there.
  const { account } = resolveSource(source);
  if (!account || availableCents(account) < limit)
    return `There is not enough money on it for ${usd(limit)}.`;
  const known = !!names.get().auctions?.[name];
  const next = raise({ ...lot, source }, 'me', Math.round(limit), now);
  plan(next, now);
  if (!known) schedule('web.market.rivals', { name }, { in: 0, key: `market.rivals:${name}` });
  return null;
}

const Rivals = z.object({
  bidders: z
    .array(
      z.object({
        who: z.string().describe('one sentence: who they are and what they want the name for'),
        limit_usd: z.number().describe('the most they would pay, whatever happens'),
        manner: z.enum(['steady', 'proxy', 'late'])
      })
    )
    .min(1)
    .max(4)
});

const SYSTEM = `An auction for a domain name whose last owner let it run out. Say who else is bidding: people who trade in names and know what they fetch, a shop or a start-up that wants this very name, somebody with a hobby. Think about what the words mean and who would use them.
Traders stop where they could no longer sell it on with a profit, at a tenth to a third of the yardstick. Somebody who needs the name can go far above it, and that is rare. Limits differ and are never round for traders. Manner: steady (answers every bid a little later), proxy (names the limit at once and forgets about it), late (waits for the last minutes).`;

/** One question per auction: everybody the player will meet in it. */
export async function castRivals(lot: Auction, more = ''): Promise<Rival[]> {
  const worth = Math.round(lot.worthCents / 100);
  const { bidders } = await brain.json({
    task: 'web.market.rivals',
    lane: 'react',
    system: SYSTEM,
    prompt: `Name: ${lot.name}. Yardstick: about $${askingPrice(worth).toLocaleString('en-US')} when somebody needs it. The bid stands at ${usd(priceNow(lot))} after ${lot.bids.length} bids. Luck: ${rng(`rivals:${lot.name}`).int(0, 100)} of 100, where 100 is an auction nobody has noticed and 0 one where two want it badly.${more}`,
    schema: Rivals
  });
  const r = rng(`handles:${lot.name}`);
  return bidders.map(({ who, limit_usd, manner }) => ({
    handle: `${r.int(10_000, 99_999)}`,
    who: who.slice(0, 300),
    manner,
    limitCents: Math.round(clamp(limit_usd, 5, Math.max(400, worth * 5))) * 100
  }));
}

async function meetRivals(name: string, waited: Ms): Promise<void | { retryIn: Ms }> {
  const lot = names.get().auctions?.[name];
  if (!lot || lot.result) return;
  try {
    const rivals = await castRivals(lot);
    const now = names.get().auctions?.[name];
    if (!now || now.result) return;
    // Who has bid already stays who they are; only the ones nobody has met are new.
    const met = now.rivals.filter(({ handle }) => now.bids.some(({ by }) => by === handle));
    const next = { ...now, rivals: [...met, ...rivals] };
    plan(next, clock.now());
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'refused') throw error;
    // Without anybody to ask, those the calendar gave it go on bidding.
    if (waited < 6 * HOUR) return { retryIn: 15 * MINUTE };
  }
}

const letter = (subject: string, text: string, when: Ms): void =>
  void deliverEmail({
    from: { name: MARKET, email: 'market@namecheap.com' },
    brand: 'namecheap',
    subject,
    text: `${greeting()}\n\n${text}`,
    category: 'updates',
    important: true,
    at: when
  });
const hour = (when: Ms): string => inHomeTime(when, { weekday: 'long', hour: 'numeric', minute: '2-digit' });

function rivalBids(name: string, by: string, when: Ms): void {
  const lot = names.get().auctions?.[name];
  const rival = lot?.rivals.find(({ handle }) => handle === by);
  if (!lot || lot.result || !rival || when >= lot.endsAt) return;
  const least = leastBid(lot);
  if (leaderOf(lot) === by || rival.limitCents < least) return plan(lot, when);
  const r = rng(`${name}:${by}:${lot.bids.length}:how`);
  // With minutes left nobody creeps up in small steps any more.
  const step = lot.endsAt - when <= EXTENSION ? least * r.float(0.1, 0.45) : stepAt(least) * r.int(0, 2);
  const limit =
    rival.manner === 'steady' ? Math.min(rival.limitCents, roundBid(least + step)) : rival.limitCents;
  const next = raise(lot, by, limit, when);
  plan(next, when);
  if (leaderOf(lot) === 'me' && leaderOf(next) !== 'me')
    letter(
      `You have been outbid on ${name}`,
      `Somebody bid more for ${name}. It stands at ${usd(priceNow(next))} now, your limit was ${usd(lot.limits.me ?? 0)}.

The auction ends ${hour(next.endsAt)}. Bid again: ${marketUrl(name)}`,
      when
    );
}

let onSold: ((lot: Auction, when: Ms) => void) | undefined;
/** The selling side hears when an auction of the player's own name ends. */
export const whenSold = (listener: typeof onSold): void => void (onSold = listener);

function close(name: string, when: Ms): void {
  // After an absence everything is due at once: who would have bid before the end still does.
  for (let i = 0; i < 500; i++) {
    const { next, endsAt, result } = names.get().auctions?.[name] ?? {};
    if (!next || result || next.at > when || next.at >= endsAt!) break;
    rivalBids(name, next.by, next.at);
  }
  const lot = names.get().auctions?.[name];
  if (!lot || lot.result) return;
  if (lot.endsAt > when) return plan(lot, when);
  cancelTask(`market.bid:${name}`);
  if (lot.domainId) {
    save({ ...lot, result: lot.bids.length ? 'sold' : 'unsold' });
    onSold?.(lot, when);
    return;
  }
  const cents = priceNow(lot);
  if (leaderOf(lot) !== 'me' || !lot.source) {
    save({ ...lot, result: 'lost' });
    letter(
      `The auction for ${name} is over`,
      `${name} went to another bidder for ${usd(cents)}. You were not charged.`,
      when
    );
    return;
  }
  const paid = charge({
    source: lot.source,
    amountCents: cents,
    merchant: 'Namecheap',
    memo: `${name}, won at auction`,
    category: 'domains',
    ref: `market:${name}`,
    at: when
  });
  save({ ...lot, result: paid.ok ? 'won' : 'unpaid' });
  if (!paid.ok) {
    letter(
      `We could not charge you for ${name}`,
      `You won ${name} for ${usd(cents)}, but the payment was declined: ${paid.message} The domain goes to the next bidder.`,
      when
    );
    return;
  }
  const dueAt = when + marketTime(name);
  move({
    name,
    via: MARKET,
    cents,
    txnId: paid.txn.id,
    source: lot.source,
    at: when,
    dueAt,
    autoRenew: true,
    privacy: true
  });
  letter(
    `You won ${name}`,
    `${name} is yours for ${usd(cents)}. We charged your payment method and move the domain to your account within a day.`,
    when
  );
  record({
    text: `${playerName()} won the domain ${name} at an auction on ${MARKET} for ${usd(cents)}.`,
    weight: 0.12,
    mine: true,
    at: when
  });
}

/** Puts a name of the player up for auction. */
export function openAuction(
  name: string,
  domainId: string,
  startCents: Cents,
  days: number,
  rivals: Rival[] = []
): void {
  const now = clock.now();
  const lot: Auction = {
    name,
    domainId,
    startsAt: now,
    endsAt: now + days * DAY,
    startCents,
    worthCents: Math.round(appraise(name, undefined, now)) * 100,
    bids: [],
    limits: {},
    rivals
  };
  plan(lot, now);
}
export function admit(name: string, rivals: Rival[]): void {
  const lot = names.get().auctions?.[name];
  if (!lot || lot.result) return;
  const next = { ...lot, rivals: [...lot.rivals, ...rivals] };
  plan(next, clock.now());
}
export function stopAuction(name: string): void {
  for (const key of ['bid', 'close', 'rivals']) cancelTask(`market.${key}:${name}`);
  names.set((s) => void delete s.auctions?.[name]);
}

export function startAuctions(): Unsubscribe[] {
  return [
    onTask('web.market.rivals', ({ name }, task) => meetRivals(name, waitedFor(task))),
    onTask('web.market.bid', ({ name, by }, { at: when }) =>
      rivalBids(name, by, Math.min(when, clock.now()))
    ),
    onTask('web.market.close', ({ name }, { at: when }) => close(name, Math.min(when, clock.now())))
  ];
}
