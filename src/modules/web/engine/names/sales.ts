import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { converse, getActor, noteAbout, rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { deliverEmail, greeting } from '@/world/comms';
import { record } from '@/world/journal';
import { credit, money, usd } from '@/world/money';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import { giveAway } from '../domains';
import { web } from '../state';
import { appraise, askingPrice } from './appraise';
import {
  admit,
  COMMISSION,
  leaderOf,
  MARKET,
  marketUrl,
  openAuction,
  priceNow,
  stopAuction,
  whenSold
} from './auctions';
import { names } from './state';
import type { Ability, PlannedAction } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Sale, Suitor, TalkLine } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Finds out whether anybody wants the name at all. */
    'web.sales.interest': { saleId: Id; name: string };
    'web.sales.arrive': { name: string; saleId: Id; suitor: Suitor; buys: boolean };
    'web.sales.read': { name: string; suitorId: Id };
    'web.sales.answer': {
      name: string;
      suitorId: Id;
      messages: string[];
      actions: PlannedAction[];
      asked?: Cents;
    };
    'web.sales.payout': { accountId: Id; cents: Cents; name: string };
  }
}

const saleOf = (name: string): Sale | undefined => names.get().sales?.[name];
const change = (name: string, edit: (sale: Sale) => void): void =>
  names.set((s) => {
    const sale = s.sales?.[name];
    if (sale) edit(sale);
  });
const changeSuitor = (name: string, id: Id, edit: (suitor: Suitor) => void): void =>
  change(name, (sale) => {
    const suitor = sale.suitors.find((s) => s.id === id);
    if (suitor) edit(suitor);
  });
const suitorOf = (name: string, id: Id): Suitor | undefined => saleOf(name)?.suitors.find((s) => s.id === id);
const line = (from: TalkLine['from'], text: string, at: Ms, cents?: Cents): TalkLine => ({
  id: newId('line'),
  from,
  text,
  at,
  ...(cents !== undefined && { cents })
});
const dollars = (cents: Cents): string => usd(cents).replace(/\.00$/, '');

const letter = (subject: string, text: string, at: Ms): void =>
  void deliverEmail({
    from: { name: MARKET, email: 'market@namecheap.com' },
    brand: 'namecheap',
    subject,
    text: `${greeting()}\n\n${text}`,
    category: 'updates',
    important: true,
    at
  });
export const saleUrl = (name: string): string => `https://www.namecheap.com/market/sell/?domain=${name}`;

/* ------------------------------------------------------- listing -------------------------------------------------- */

export function sellName(input: {
  domainId: Id;
  kind: Sale['kind'];
  cents?: Cents;
  days?: number;
  accountId: Id;
}): string | null {
  const domain = web.get().domains[input.domainId];
  const now = clock.now();
  if (!domain || domain.releasedAt) return 'This domain is not in your account.';
  if (domain.expiresAt < now + 14 * DAY)
    return 'Renew the domain first. It has to run for at least 14 more days.';
  if (input.kind !== 'offers' && (!input.cents || !Number.isFinite(input.cents) || input.cents < 500))
    return 'Enter a price of at least $5.';
  if ((input.cents ?? 0) > 100_000_000_000) return 'Prices go up to $1 billion.';
  if (saleOf(domain.name)?.stage === 'listed') return `${domain.name} is listed already.`;
  const id = newId('sale');
  names.set((s) => {
    s.sales ??= {};
    s.sales[domain.name] = {
      id,
      domainId: domain.id,
      name: domain.name,
      kind: input.kind,
      priceCents: input.kind === 'offers' ? undefined : Math.round(input.cents!),
      at: now,
      accountId: input.accountId,
      suitors: [],
      stage: 'listed',
      readAt: now
    };
  });
  if (input.kind === 'auction')
    openAuction(domain.name, domain.id, Math.round(input.cents!), input.days ?? 7);
  schedule(
    'web.sales.interest',
    { saleId: id, name: domain.name },
    { in: 0, key: `sales.interest:${domain.name}` }
  );
  letter(
    `${domain.name} is listed`,
    `Your domain ${domain.name} is on ${MARKET} now${input.cents ? ` ${input.kind === 'auction' ? 'from' : 'for'} ${usd(input.cents)}` : ', open for offers'}. Our commission is ${COMMISSION * 100}% of the price, and only when it sells.\n\n${saleUrl(domain.name)}`,
    now
  );
  return null;
}

export function unlist(name: string): string | null {
  const sale = saleOf(name);
  if (sale?.stage !== 'listed') return null;
  if (sale.kind === 'auction' && names.get().auctions?.[name]?.bids.length)
    return 'Somebody has bid already. This auction runs to its end.';
  if (sale.kind === 'auction') stopAuction(name);
  cancelTask(`sales.interest:${name}`);
  for (const suitor of sale.suitors) forget(name, suitor.id);
  change(name, (s) => void (s.stage = 'ended'));
  return null;
}
const forget = (name: string, id: Id): void => {
  for (const key of ['read', 'answer']) cancelTask(`sales.${key}:${name}:${id}`);
};

function sold(name: string, cents: Cents, buyer: Id | undefined, at: Ms): void {
  const sale = saleOf(name);
  if (sale?.stage !== 'listed') return;
  const domain = web.get().domains[sale.domainId];
  if (!domain || domain.releasedAt) return change(name, (s) => void (s.stage = 'ended'));
  giveAway(sale.domainId, buyer, at);
  for (const suitor of sale.suitors) forget(name, suitor.id);
  change(name, (s) => {
    s.stage = 'sold';
    s.soldCents = cents;
  });
  const payout = Math.round(cents * (1 - COMMISSION));
  schedule('web.sales.payout', { accountId: sale.accountId, cents: payout, name }, { at: at + DAY });
  letter(
    `${name} is sold for ${usd(cents)}`,
    `${name} was sold on ${MARKET} for ${usd(cents)} and has moved to the buyer's account. We pay you ${usd(payout)} (the price without our commission of ${usd(cents - payout)}) within a day.`,
    at
  );
  const actor = buyer && getActor(buyer);
  if (actor)
    noteAbout(actor.id, `Bought the domain ${name} from ${playerName()} for ${usd(cents)}.`, 6, 10, at);
  record({
    text: `${playerName()} sold the domain ${name} for ${usd(cents)}${actor ? ` to ${actor.name}` : ''} on ${MARKET}.`,
    who: actor ? [actor.id] : [],
    weight: Math.min(0.5, 0.1 + cents / 200_000_000),
    mine: true,
    at
  });
}

/* ----------------------------------------------------- who wants it ------------------------------------------------ */

const Interest = z.object({
  buyers: z
    .array(
      z.object({
        who: z
          .string()
          .describe('one or two sentences, third person: who they are, what for, how they bargain'),
        occupation: z.string().describe('two to five words'),
        voice: z.string().describe('how they write'),
        limit_usd: z.number().describe('the most they would ever pay'),
        opens_usd: z.number().describe('what they offer first'),
        message: z.string().describe('what they write with it, one to three sentences, or empty'),
        after_hours: z.number().describe('when they come across the listing: 1 to 240'),
        manner: z.enum(['steady', 'proxy', 'late'])
      })
    )
    .max(4)
});

const SYSTEM = `A domain name is put up for sale on a registrar's marketplace. Say who, if anybody, wants it. Most names that are listed find nobody for years: an awkward name, a long one, a cheap ending or a made-up word that means something only to its seller gets an empty list. A good one gets a trader who offers a tenth of what it is worth, and now and then somebody who needs exactly this name.
Judge it by what the words mean, what <world> says about the seller and the name, and the yardstick. A name everybody has heard of because of its seller is worth more, or draws people who want to annoy or impress them. The price on the label decides who bothers: at a fair price somebody takes it, at a fantasy price nobody writes, or somebody writes to say so.
Everybody is invented; no real people and no real companies.`;

async function findInterest(saleId: Id, name: string, waited: Ms): Promise<void | { retryIn: Ms }> {
  const sale = saleOf(name);
  if (sale?.id !== saleId || sale.stage !== 'listed') return;
  const worth = appraise(name, web.get().domains[sale.domainId]?.registeredAt, clock.now());
  try {
    const { buyers } = await brain.json({
      task: 'web.sales.interest',
      lane: 'react',
      system: SYSTEM,
      prompt: `${worldBrief({ only: [], news: 0 })}
Name: ${name}. ${sale.kind === 'price' ? `Fixed price ${usd(sale.priceCents!)}.` : sale.kind === 'auction' ? `Auction, starting at ${usd(sale.priceCents!)}.` : 'No price: open for offers.'}
Yardstick: names of this shape were sold for about $${askingPrice(worth).toLocaleString('en-US')}, most of them after years. Luck: ${rng(`sale:${saleId}`).int(0, 100)} of 100.`,
      schema: Interest
    });
    if (saleOf(name)?.id !== saleId || saleOf(name)?.stage !== 'listed') return;
    const now = clock.now();
    const people = buyers.map((buyer, i) => {
      const drawn = persona(`suitor:${saleId}:${i}`);
      const actor = rememberActor({
        ...drawn,
        id: `suitor:${hash(`${saleId}:${i}`).toString(36)}`,
        occupation: buyer.occupation,
        headline: undefined,
        bio: undefined,
        interests: [],
        voice: buyer.voice
      });
      const limitCents = Math.round(clamp(buyer.limit_usd, 5, Math.max(worth * 60, 500))) * 100;
      const opens = Math.min(limitCents, Math.max(500, Math.round(buyer.opens_usd) * 100));
      const suitor: Suitor = {
        id: newId('suitor'),
        actorId: actor.id,
        view: buyer.who.slice(0, 600),
        limitCents,
        lines: [line('owner', buyer.message.trim().slice(0, 800), now, opens)],
        offerCents: opens,
        stage: 'open'
      };
      return { suitor, manner: buyer.manner, in: clamp(buyer.after_hours, 1, 240) * HOUR };
    });
    if (sale.kind === 'auction') {
      const r = rng(`handles:${saleId}`);
      admit(
        name,
        people.map(({ suitor, manner }) => ({
          handle: `${r.int(10_000, 99_999)}`,
          who: suitor.view,
          limitCents: suitor.limitCents,
          manner
        }))
      );
      return;
    }
    for (const { suitor, in: wait } of people)
      schedule(
        'web.sales.arrive',
        { name, saleId, suitor, buys: sale.kind === 'price' && suitor.limitCents >= sale.priceCents! },
        { in: wait }
      );
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'refused') throw error;
    if (waited < 6 * DAY) return { retryIn: 20 * MINUTE };
  }
}

function arrive(
  { name, saleId, suitor, buys }: { name: string; saleId: Id; suitor: Suitor; buys: boolean },
  at: Ms
): void {
  const sale = saleOf(name);
  if (sale?.id !== saleId || sale.stage !== 'listed') return;
  if (buys) return sold(name, sale.priceCents!, suitor.actorId, at);
  const lines = suitor.lines.map((l) => ({ ...l, at }));
  change(name, (s) => void s.suitors.push({ ...suitor, lines }));
  letter(
    `Offer for ${name}: ${usd(suitor.offerCents)}`,
    `Somebody offers ${usd(suitor.offerCents)} for ${name}.${lines[0].text ? `\n\n“${lines[0].text}”` : ''}\n\nAccept, answer or decline: ${saleUrl(name)}`,
    at
  );
}

/* --------------------------------------------------- bargaining with them ------------------------------------------ */

export function takeOffer(name: string, id: Id): string | null {
  const suitor = suitorOf(name, id);
  if (suitor?.stage !== 'open' || saleOf(name)?.stage !== 'listed') return 'This offer is gone.';
  const now = clock.now();
  changeSuitor(name, id, (s) => {
    s.stage = 'bought';
    s.lines.push(line('me', '', now, s.offerCents));
  });
  sold(name, suitor.offerCents, suitor.actorId, now);
  return null;
}

export function answerSuitor(name: string, id: Id, words: string, cents?: Cents): string | null {
  const suitor = suitorOf(name, id);
  if (suitor?.stage !== 'open') return 'This offer is gone.';
  const text = words.trim().slice(0, 1500);
  if (cents !== undefined && (!Number.isFinite(cents) || cents < 500)) return 'Enter a price of at least $5.';
  if (cents !== undefined && cents <= suitor.offerCents)
    return `They offer ${usd(suitor.offerCents)} already.`;
  if (!text && cents === undefined) return 'Write a message or enter a price.';
  const now = clock.now();
  forget(name, id);
  changeSuitor(name, id, (s) => {
    s.lines.push(line('me', text, now, cents));
    if (cents !== undefined) s.askCents = Math.round(cents);
  });
  schedule(
    'web.sales.read',
    { name, suitorId: id },
    { in: rng(`${id}:${now}`).int(3, 40) * MINUTE, key: `sales.read:${name}:${id}` }
  );
  return null;
}

export function declineOffer(name: string, id: Id): void {
  forget(name, id);
  changeSuitor(name, id, (s) => void (s.stage = 'declined'));
}

async function readAnswer(name: string, id: Id, waited: Ms): Promise<void | { retryIn: Ms }> {
  const suitor = suitorOf(name, id);
  const sale = saleOf(name);
  if (suitor?.stage !== 'open' || sale?.stage !== 'listed') return;
  const asked = suitor.askCents;
  const abilities: Ability[] = [
    {
      id: 'offer_more',
      what: `make a new offer for ${name} that binds. amount: US dollars, more than their ${dollars(suitor.offerCents)}. A figure in words alone does not count.`,
      allow: ({ amount }) =>
        !amount || amount * 100 <= suitor.offerCents
          ? 'needs an amount above the last offer'
          : amount * 100 > suitor.limitCents * 1.1
            ? 'that is more than they have for it'
            : true,
      run: () => ''
    },
    ...(asked !== undefined
      ? [
          {
            id: 'pay_price',
            what: `buy ${name} for the ${dollars(asked)} the seller asks. Final.`,
            allow: () => (asked > suitor.limitCents * 1.1 ? 'that is more than they have for it' : true),
            run: () => ''
          } satisfies Ability
        ]
      : []),
    { id: 'walk_away', what: 'take the offer back and look for another name', run: () => '' }
  ];
  try {
    const answer = await converse(
      {
        actorId: suitor.actorId,
        channel: 'email',
        weigh: true,
        transcript: suitor.lines.map((l) => ({
          from: l.from === 'me' ? 'other' : 'actor',
          name: l.from === 'me' ? 'The seller' : undefined,
          text: [
            l.cents !== undefined &&
              (l.from === 'me' ? `[asks ${dollars(l.cents)}]` : `[offers ${dollars(l.cents)}]`),
            l.text
          ]
            .filter(Boolean)
            .join(' '),
          at: l.at
        })),
        situation: `They want to buy the domain name ${name}, which is listed on ${MARKET}${sale.priceCents ? ` for ${dollars(sale.priceCents)}` : ' for offers'}. ${suitor.view}
Between themselves and the mirror: more than ${dollars(suitor.limitCents)} they would not pay. Nobody says out loud what the most is. They can bargain, wait, get annoyed, look for another name, or take a fair price. Messages here are one or two short sentences without subject or signature.`,
        abilities
      },
      'react'
    );
    if (suitorOf(name, id)?.lines.length !== suitor.lines.length) return;
    const actions = answer.actions ?? [];
    if (!answer.messages.length && !actions.length && answer.decision !== 'block') return;
    schedule(
      'web.sales.answer',
      {
        name,
        suitorId: id,
        messages: answer.messages,
        actions: answer.decision === 'block' ? [...actions, { abilityId: 'walk_away', args: {} }] : actions,
        asked
      },
      { in: Math.max(answer.delayMs, 5 * MINUTE), key: `sales.answer:${name}:${id}` }
    );
  } catch (error) {
    if (!(error instanceof BrainError) || error.problem === 'refused') throw error;
    return waited < 6 * DAY ? { retryIn: 10 * MINUTE } : undefined;
  }
}

function hear(
  payload: { name: string; suitorId: Id; messages: string[]; actions: PlannedAction[]; asked?: Cents },
  at: Ms
): void {
  const { name, suitorId, messages, actions, asked } = payload;
  const suitor = suitorOf(name, suitorId);
  if (suitor?.stage !== 'open' || saleOf(name)?.stage !== 'listed') return;
  const did = (id: string): PlannedAction | undefined => actions.find(({ abilityId }) => abilityId === id);
  const text = messages.join('\n\n');
  const pays = did('pay_price') && asked !== undefined && suitor.askCents === asked;
  const more = did('offer_more')?.args.amount;
  const cents = pays ? asked : more ? Math.round(more) * 100 : undefined;
  changeSuitor(name, suitorId, (s) => {
    s.lines.push(line('owner', text, at, cents));
    if (cents !== undefined) s.offerCents = cents;
    if (pays) s.stage = 'bought';
    else if (did('walk_away')) s.stage = 'gone';
  });
  if (pays) return sold(name, asked, suitor.actorId, at);
  letter(
    did('walk_away')
      ? `${name}: the buyer has left`
      : `${name}: ${cents ? `new offer of ${usd(cents)}` : 'a message from the buyer'}`,
    `${text ? `“${text}”\n\n` : ''}${did('walk_away') ? 'They took their offer back.' : `Answer here: ${saleUrl(name)}`}`,
    at
  );
}

/* ------------------------------------------------------------------------------------------------------------------- */

export function startSales(): Unsubscribe[] {
  whenSold((lot, at) => {
    const leader = leaderOf(lot);
    if (leader) return sold(lot.name, priceNow(lot), undefined, at);
    change(lot.name, (s) => void (s.stage = 'ended'));
    letter(
      `Nobody bid on ${lot.name}`,
      `The auction for ${lot.name} ended without a bid. The domain stays in your account. You can list it again: ${marketUrl()}sell/`,
      at
    );
  });
  const now = (at: Ms): Ms => Math.min(at, clock.now());
  return [
    onTask('web.sales.interest', ({ saleId, name }, task) => findInterest(saleId, name, waitedFor(task))),
    onTask('web.sales.arrive', (payload, { at }) => arrive(payload, now(at))),
    onTask('web.sales.read', ({ name, suitorId }, task) => readAnswer(name, suitorId, waitedFor(task))),
    onTask('web.sales.answer', (payload, { at }) => hear(payload, now(at))),
    onTask('web.sales.payout', ({ accountId, cents, name }, { at }) => {
      const accounts = money.get().accounts;
      // The account may have been closed since; the money still has to arrive.
      const open = (id: Id): boolean => accounts[id]?.status === 'active';
      const to = open(accountId)
        ? accountId
        : Object.keys(accounts).find((id) => open(id) && accounts[id].kind === 'checking');
      credit({
        accountId: to ?? accountId,
        amountCents: cents,
        merchant: 'Namecheap',
        memo: `Sale of ${name}`,
        category: 'payout',
        ref: `sale:${name}`,
        at: now(at)
      });
    })
  ];
}
