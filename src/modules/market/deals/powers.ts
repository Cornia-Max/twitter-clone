import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { converse, getActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { deliverEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { controls } from '@/world/holdings';
import { liquidCents, usd } from '@/world/money';
import { findOrg, orgActor, orgOf } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { playerName } from '@/world/player';
import { parentOf } from '../engine/register';
import { setListing } from './listings';
import { ownPowers } from './own';
import { confidentiality, listingOf } from './papers';
import { mayInvest, mayLend } from './rules';
import { accepted, situationOf } from './situation';
import {
  change,
  deals,
  getPursuit,
  isRunning,
  percent,
  pursuitOf,
  refusedLately,
  startPursuit
} from './state';
import { agree, floorOf, importanceOf, openTalks, over } from './steps';
import { listen, nudge } from './talk';
import type { Actor, AbilityArgs, Ability } from '@/contracts/actors';
import type { Power } from '@/world/powers';
import type { Pursuit } from './state';
import type { Cents, Id, Unsubscribe } from '@/contracts/common';

/**
 * What companies can do when somebody wants to buy them. They choose; these only make sure that what they choose is
 * possible, and that it really happens.
 */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.shop': { id: Id };
    'market.backer': { id: Id; actorId: Id; text: string };
  }
}

const cents = ({ amount }: AbilityArgs): Cents => Math.round((amount ?? 0) * 100);
const shareIn = ({ amount }: AbilityArgs): number => (amount ?? 0) / 100;

/** No price under what it is worth, and no yes from somebody who may not say yes. */
export function mayAgree(p: Pursuit, price: Cents): true | string {
  const actor = getActor(p.companyId);
  const org = actor && orgOf(actor);
  const parent = org && !p.listingId ? parentOf(org) : undefined;
  if (parent && !controls(p.companyId))
    return `${p.name} belongs to ${parent.name}; only ${parent.name} can sell it, and has to be asked`;
  const floor = floorOf(p);
  if (floor === null) return 'nobody has worked out yet what the company is worth; that takes some days';
  if (!(price > 0)) return 'amount has to be the price in dollars';
  if (price < floor)
    return `the owners would never accept that little; for ${percent(p.share)} nothing under ${usd(floor)} can be agreed`;
  return true;
}

/** Below this nobody signs before they have seen that the money exists. */
const TRUST: Cents = 25_000_000;

function talking(p: Pursuit): Power[] {
  const listing = listingOf(p);
  const price = p.agreedCents;
  const open = p.stage === 'opening' || p.stage === 'talks';
  const reading = p.stage === 'diligence' || p.stage === 'signing';
  if (!open && !reading) return [];
  const list: Power[] = [];
  if (listing && listing.access !== 'granted')
    list.push(
      {
        id: 'grant_access',
        when: 'talk',
        what: 'let this buyer see the name, the website and the numbers. Founders do that for buyers who seem real; many approve everybody.',
        run: () => {
          setListing(listing.id, (l) => void (l.access = 'granted'));
          change(p.id, (d) => void Object.assign(d, { name: listing.name, domain: listing.domain }));
          openTalks(p.id, `${listing.founder.name} opened the private details`);
          return `${listing.founder.name} let ${playerName()} see the details of ${listing.name}.`;
        }
      },
      {
        id: 'decline_buyer',
        when: 'talk',
        what: 'refuse access to this buyer.',
        run: () => {
          setListing(listing.id, (l) => void (l.access = 'declined'));
          over(p.id, `${listing.founder.name} declined the request.`);
          return `${listing.founder.name} did not let ${playerName()} see the details of a start-up for sale.`;
        }
      }
    );
  if (open && !p.askCents)
    list.push({
      id: 'name_price',
      when: 'talk',
      what: `name the price they want for ${percent(p.share)}. amount: dollars. People ask for more than they expect to get.`,
      allow: (args) => mayAgree(p, cents(args)),
      run: (args) => {
        change(p.id, (d) => void (d.askCents = cents(args)), `They ask for ${usd(cents(args))}`);
        openTalks(p.id, 'Talks opened');
        return `${p.name} asks ${usd(cents(args))} for ${percent(p.share)}.`;
      }
    });
  list.push({
    id: 'agree_price',
    when: 'talk',
    what: `accept a price the player offered or agreed to in this conversation${price ? ` instead of ${usd(price)}` : ', so that the lawyers draw up the letter of intent'}. amount: exactly that price in dollars for ${percent(p.share)}. Only when both sides have really settled on it.`,
    allow: (args) => {
      const possible = mayAgree(p, cents(args));
      if (possible !== true) return possible;
      if (price && cents(args) === price) return 'that is the price already agreed';
      return listing || p.funds === 'shown' || cents(args) < TRUST
        ? true
        : 'nobody signs for that amount before the buyer has shown that the money is there';
    },
    run: (args) => {
      agree(p.id, cents(args));
      return `${p.name} agreed to sell ${percent(p.share)} to ${playerName()} for ${usd(cents(args))}, subject to due diligence.`;
    }
  });
  if (open && !p.funds)
    list.push({
      id: 'ask_for_funds',
      when: 'talk',
      what: 'make the talks depend on proof that the buyer has the money. They upload a bank confirmation to the deal room.',
      run: () => {
        change(p.id, (d) => void (d.funds = 'asked'), 'They ask for proof of funds');
        openTalks(p.id, 'Talks opened');
        return `${p.name} asked ${playerName()} for proof of funds.`;
      }
    });
  if (open && !listing && !p.ndaId)
    list.push({
      id: 'send_nda',
      when: 'talk',
      what: 'send a confidentiality agreement; without it they show nothing.',
      run: () => {
        confidentiality(p);
        openTalks(p.id, 'Talks opened');
        return `${p.name} sent ${playerName()} a confidentiality agreement.`;
      }
    });
  if (open && !(p.exclusiveUntil && p.exclusiveUntil > clock.now()) && !p.rivals.length)
    list.push({
      id: 'shop_around',
      when: 'talk',
      what: 'show the interest of this buyer to others who could pay more. Takes some days; perhaps nobody comes.',
      run: () => {
        schedule('market.shop', { id: p.id }, { in: 3 * DAY, key: `shop:${p.id}` });
        return `${p.name} quietly asks around whether somebody pays more than ${playerName()}.`;
      }
    });
  list.push({
    id: 'end_talks',
    when: 'talk',
    what: 'say no and end it. text: the reason in one sentence, as they see it.',
    allow: ({ text }) => (text ? true : 'the reason is missing'),
    run: ({ text = '' }) => {
      over(p.id, text);
      if (listing && listing.access !== 'granted')
        setListing(listing.id, (l) => void (l.access = 'declined'));
      return `${p.name} ended the talks with ${playerName()}: ${text}`;
    }
  });
  return list;
}

/** Anybody who is a company can be asked. */
function approached(actor: Actor): Power[] {
  const last = refusedLately(actor.id);
  return [
    {
      id: 'open_sale_talks',
      when: 'talk',
      what: `take the player's wish to buy the company, or a part of it, seriously enough to talk about it. Only when the player asked for that and the owners could be interested. amount: the part in percent (100 for all of it).${last ? ` They refused the last time: ${last.ended?.reason}` : ''}`,
      allow: (args) =>
        shareIn(args) > 0 && shareIn(args) <= 1
          ? true
          : 'amount has to be the part in percent, above 0 and up to 100',
      run: (args) => {
        const p = startPursuit({ companyId: actor.id, share: shareIn(args) });
        listen(p);
        openTalks(p.id, `${p.name} agreed to talk about ${percent(p.share)}`);
        return `${p.name} agreed to talk with ${playerName()} about selling ${percent(p.share)}.`;
      }
    },
    {
      id: 'refuse_sale',
      when: 'talk',
      what: "refuse the player's wish to buy them for good: they will not talk about it again for months. text: the reason in one sentence.",
      allow: ({ text }) => (text ? true : 'the reason is missing'),
      run: ({ text = '' }) => {
        const p = startPursuit({ companyId: actor.id, share: 1 });
        over(p.id, text);
        return `${actor.name} refused to be bought by ${playerName()}: ${text}`;
      }
    }
  ];
}

const priced = (): Pursuit | undefined =>
  Object.values(deals.get().items)
    .filter((p) => isRunning(p) && (p.agreedCents ?? p.askCents ?? p.bidCents) && p.stage !== 'tender')
    .sort((a, b) => b.movedAt - a.movedAt)[0];

export const lenders = ['chase.com', 'goldmansachs.com'];
export const isBacker = (actor: Actor): boolean => {
  const org = orgOf(actor);
  return org?.sector === 'investor' || (org !== undefined && lenders.includes(org.domain));
};

/** Money of others for a purchase: loans against the business, or partners who take a part of it. */
export function backing(actor: Actor, p = priced()): Ability[] {
  if (!p || !isBacker(actor) || p.finance.some((f) => f.actorId === actor.id && f.status !== 'gone'))
    return [];
  const priceCents = p.agreedCents ?? p.askCents ?? p.bidCents ?? 0;
  const taken = p.finance.filter(({ status }) => status !== 'gone');
  const listing = listingOf(p);
  const bank = lenders.includes(orgOf(actor)?.domain ?? '');
  const add = (kind: 'loan' | 'equity', args: AbilityArgs): string => {
    const value = Number.parseFloat(args.text ?? '');
    change(
      p.id,
      (d) =>
        void d.finance.push({
          id: newId('fin'),
          kind,
          actorId: actor.id,
          name: actor.name,
          cents: cents(args),
          percent: value,
          months: kind === 'loan' ? 60 : 0,
          status: 'offered',
          at: clock.now()
        }),
      `${actor.name} offers ${usd(cents(args))} ${kind === 'loan' ? `at ${value}% interest` : `for ${value}% of ${p.name}`}`
    );
    return `${actor.name} offered ${playerName()} ${usd(cents(args))} for the purchase of ${p.name}, ${kind === 'loan' ? `as a loan at ${value}% a year` : `for ${value}% of it`}.`;
  };
  const deal = `the purchase of ${percent(p.share)} of ${p.name} for ${usd(priceCents)}`;
  if (bank)
    return [
      {
        id: 'lend_for_purchase',
        what: `commit to a five-year loan for ${deal}. Banks lend against what the business earns and what the buyer puts in, and turn most people down. amount: dollars. text: interest per year in percent, only the number.`,
        allow: (args) =>
          mayLend({
            cents: cents(args),
            ratePercent: Number.parseFloat(args.text ?? ''),
            priceCents,
            otherDebtCents: taken.reduce((sum, f) => (f.kind === 'loan' ? sum + f.cents : sum), 0),
            yearlyProfitCents: listing?.truth.profitCents
          }),
        run: (args) => add('loan', args)
      }
    ];
  return [
    {
      id: 'invest_in_purchase',
      what: `put money into ${deal} and own a part of it. They want a good price for joining: more percent than their part of the money. amount: dollars. text: the percent of ${p.name} they get, only the number.`,
      allow: (args) =>
        mayInvest({
          cents: cents(args),
          percent: Number.parseFloat(args.text ?? ''),
          priceCents,
          raisedCents: taken.reduce((sum, f) => sum + f.cents, 0),
          givenAway: taken.reduce((sum, f) => (f.kind === 'equity' ? sum + f.percent / 100 : sum), 0)
        }),
      run: (args) => add('equity', args)
    }
  ];
}

/** Rivals who read about a purchase, or were asked by the seller, can outbid the player. */
function outbid(actor: Actor): Power[] {
  const org = orgOf(actor);
  if (!org || org.sector === 'government' || org.sector === 'regulator' || org.sector === 'media') return [];
  const p = Object.values(deals.get().items).find(
    (d) =>
      isRunning(d) &&
      d.known &&
      ['talks', 'approvals', 'tender'].includes(d.stage) &&
      d.companyId !== actor.id &&
      !d.rivals.some((r) => r.actorId === actor.id)
  );
  const price = p?.agreedCents ?? p?.bidCents;
  if (!p || !price) return [];
  return [
    {
      id: 'bid_against_player',
      when: 'alone',
      public: true,
      weight: 0.7,
      what: `make a higher offer for ${p.name}, which ${playerName()} wants to buy for ${usd(price)}. Only if they really want it and can pay. amount: dollars for the same part.`,
      allow: (args) =>
        cents(args) > price && cents(args) < price * 1.6
          ? true
          : `it has to be more than ${usd(price)} and not absurd`,
      run: (args) => {
        change(
          p.id,
          (d) =>
            void d.rivals.push({ actorId: actor.id, name: actor.name, cents: cents(args), at: clock.now() }),
          `${actor.name} bids ${usd(cents(args))}`
        );
        nudge(p.id, `${actor.name} offers ${usd(cents(args))} for the same part.`, { in: 6 * HOUR });
        return `${actor.name} bids ${usd(cents(args))} for ${p.name}, more than ${playerName()}.`;
      }
    }
  ];
}

const leak = (p: Pursuit): Power => ({
  id: 'leak_talks',
  what: `let the press know that ${playerName()} wants to buy ${p.name}: to raise the price, to scare the buyer off, or out of spite.`,
  weight: 0.6,
  run: () => {
    const price = p.agreedCents ?? p.bidCents;
    change(p.id, (d) => void (d.known = true), 'The talks became public');
    publishHeadline({
      title: `${playerName()} in talks to buy ${p.share > 0.95 ? '' : `${percent(p.share)} of `}${p.name}, sources say`,
      facts: `People close to ${p.name} say that ${playerName()} wants ${percent(p.share)} of the company${price ? ` and has mentioned ${usd(price, { compact: price >= 1e8 })}` : ''}. Nothing is signed.`,
      kind: 'other',
      about: 'player',
      actorId: p.companyId,
      importance: importanceOf(price ?? p.worthCents ?? 0) * 0.7,
      tags: ['takeover', 'rumour']
    });
    return `${p.name} told the press about the talks with ${playerName()}.`;
  }
});

function powers(actor: Actor): Power[] {
  const p = pursuitOf(actor.id);
  if (p)
    return [...talking(p), ...(p.listingId || p.known || p.stage === 'opening' ? [] : [leak(p)])].slice(0, 7);
  const list: Power[] = [
    ...backing(actor).map((a) => ({
      ...a,
      when: 'talk' as const,
      run: async (args: AbilityArgs) => a.run(args)
    })),
    ...outbid(actor),
    ...ownPowers(actor)
  ];
  const org = orgOf(actor);
  const forSale =
    actor.kind === 'org' &&
    !controls(actor.id) &&
    org?.sector !== 'government' &&
    org?.sector !== 'regulator';
  return [...list, ...(forSale ? approached(actor) : [])].slice(0, 6);
}

/* --------------------------------------------------- asking around ------------------------------------------------ */

const Interest = z.object({
  bidder: z
    .string()
    .nullable()
    .describe(
      'name or domain of one real, existing company or fund that would bid now; null when nobody would'
    ),
  priceUsd: z.number().describe('what they offer for the same part; 0 without a bidder')
});

const SHOP = `A company that somebody wants to buy asks around who would pay more. You know who has the money, the strategy and the appetite for this kind of company right now, and who is barred by regulators or busy with something else. Mostly nobody moves within days. Name one bidder only if a serious one would really appear.`;

async function shop(id: Id): Promise<void> {
  const p = getPursuit(id);
  if (!p || (p.stage !== 'talks' && p.stage !== 'opening') || p.rivals.length) return;
  const { bidder, priceUsd } = await brain.json({
    task: 'market.shop',
    lane: 'ambient',
    system: SHOP,
    prompt: `${worldBrief({ only: [], news: 5 })}\n${situationOf(p)}`,
    schema: Interest
  });
  const org = bidder ? findOrg(bidder) : undefined;
  const least = Math.max(floorOf(p) ?? 0, p.bidCents ?? 0);
  const price = Math.round(priceUsd * 100);
  if (!org || orgActor(org).id === p.companyId || price < least || price > least * 2)
    return nudge(
      id,
      'They asked around and nobody else has made an offer so far. The player does not know that.',
      { sure: false }
    );
  change(
    id,
    (d) => void d.rivals.push({ actorId: orgActor(org).id, name: org.name, cents: price, at: clock.now() }),
    'Another bidder appeared'
  );
  nudge(
    id,
    `${org.name} offers ${usd(price)} for the same part. They decide how much of that they tell the player.`
  );
}

/** The player writes to a bank or an investor about one deal. They answer by mail, with or without money. */
export function askBacker(id: Id, actorId: Id, text: string): void {
  change(id, () => undefined, `Asked ${getActor(actorId)?.name ?? 'a backer'} for money`);
  schedule('market.backer', { id, actorId, text }, { in: MINUTE });
}

async function backerAnswers(id: Id, actorId: Id, text: string): Promise<void> {
  const p = getPursuit(id);
  const actor = getActor(actorId);
  if (!p || !actor || !isRunning(p)) return;
  const abilities = backing(actor, p);
  const { messages, actions = [] } = await converse({
    actorId,
    channel: 'email',
    transcript: [{ from: 'player', text, at: clock.now() }],
    situation: `${situationOf(p)}\nThe player asks them to help pay for it and has ${usd(liquidCents())} of their own${accepted(p) ? ` and ${usd(accepted(p))} from others` : ''}.`,
    abilities,
    mustReply: true
  });
  for (const { abilityId, args } of actions) {
    const ability = backing(actor, getPursuit(id)).find((a) => a.id === abilityId);
    if (ability && (ability.allow?.(args) ?? true) === true) await ability.run(args);
  }
  if (!messages.length) return;
  deliverEmail({
    from: { name: actor.name, email: `deals@${actor.handles.email?.split('@').pop() ?? 'mail.com'}` },
    actorId,
    subject: `Re: Financing for the purchase of ${p.name}`,
    text: `${messages.join('\n\n')}`,
    category: 'primary',
    important: true,
    provenance: 'simulated',
    threadId: `backer:${id}:${actorId}`
  });
}

/** The bank confirms what is there; a lie would not help, because this is read by the other side. */
export function showFunds(id: Id): Cents {
  const have = liquidCents();
  const p = change(id, (d) => void (d.funds = 'shown'), `Proof of funds: ${usd(have)}`);
  nudge(
    id,
    `The buyer sent a bank confirmation over ${usd(have)}${accepted(p) ? ` and commitments of backers over ${usd(accepted(p))}` : ''}.`,
    { in: 2 * HOUR }
  );
  return have;
}

export const startPowers = (): Unsubscribe[] => [
  grantPowers('market', powers),
  onTask('market.shop', async ({ id }) => {
    try {
      await shop(id);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 6 * HOUR };
      throw error;
    }
  }),
  onTask('market.backer', async ({ id, actorId, text }) => {
    try {
      await backerAnswers(id, actorId, text);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 20 * MINUTE };
      throw error;
    }
  })
];
