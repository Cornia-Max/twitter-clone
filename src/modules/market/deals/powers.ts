import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { converse, getActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { publishHeadline } from '@/world/headlines';
import { controls } from '@/world/holdings';
import { roleTowards } from '@/world/inname';
import { usd } from '@/world/money';
import { findOrg, orgActor, orgOf } from '@/world/orgs';
import { grantPowers } from '@/world/powers';
import { companyBehind, parentOf } from '../engine/register';
import { setListing } from './listings';
import { ownPowers } from './own';
import { confidentiality, listingOf, ndaLapsed } from './papers';
import { shop } from './rivals';
import { buyerMail, buyerName, buyerPerson, purse } from './buyer';
import { mayInvest, mayLend } from './rules';
import { accepted, floorOf, situationOf } from './situation';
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
import { agree, importanceOf, learnWorth, openBooks, openTalks, over } from './steps';
import { addLine, checkLater, listen, nudge, promise } from './talk';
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
          openBooks(p, listing);
          return `${listing.founder.name} let ${buyerPerson(p)} see the details of ${listing.name}.`;
        }
      },
      {
        id: 'decline_buyer',
        when: 'talk',
        what: 'refuse access to this buyer.',
        run: () => {
          setListing(listing.id, (l) => void (l.access = 'declined'));
          over(p.id, `${listing.founder.name} declined the request.`);
          return `${listing.founder.name} did not let ${buyerPerson(p)} see the details of a start-up for sale.`;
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
        openTalks(p.id);
        return `${p.name} asks ${usd(cents(args))} for ${percent(p.share)}.`;
      }
    });
  const papers = reading ? 'purchase agreement' : 'letter of intent, which opens the books';
  list.push({
    id: 'agree_price',
    when: 'talk',
    what: `settle on ${price ? `the final price (now ${usd(price)})` : 'a price the player offered or agreed to'} and have the lawyers draw up the ${papers}; the player gets it through DocuSign. amount: exactly what is paid at closing, in dollars, for ${percent(p.share)}. The lawyers take everything else from this conversation, also money that comes later or under a condition. Only when both sides have really settled on it.`,
    allow: (args) => {
      const possible = mayAgree(p, cents(args));
      if (possible !== true) return possible;
      if (p.stage === 'signing' && cents(args) === price)
        return 'that agreement is out for signature already';
      return listing || p.funds === 'shown' || cents(args) < TRUST
        ? true
        : 'nobody signs for that amount before the buyer has shown that the money is there';
    },
    run: (args) => {
      agree(p.id, cents(args));
      return `${p.name} agreed to sell ${percent(p.share)} to ${buyerPerson(p)} for ${usd(cents(args))}${reading ? '' : ', subject to due diligence'}.`;
    }
  });
  if (open && !p.funds)
    list.push({
      id: 'ask_for_funds',
      when: 'talk',
      what: 'make the talks depend on proof that the buyer has the money. They upload a bank confirmation to the deal room.',
      run: () => {
        change(p.id, (d) => void (d.funds = 'asked'), 'They ask for proof of funds');
        openTalks(p.id);
        return `${p.name} asked ${buyerPerson(p)} for proof of funds.`;
      }
    });
  if (open && (!p.ndaId || ndaLapsed(p)) && listing?.access !== 'granted')
    list.push({
      id: 'send_nda',
      when: 'talk',
      what: `send a confidentiality agreement; without it they show nothing.${listing ? ' As soon as the buyer signs it, name, website and numbers open to them.' : ''}`,
      run: () => {
        confidentiality(p);
        openTalks(p.id);
        return `${p.name} sent ${buyerPerson(p)} a confidentiality agreement.`;
      }
    });
  if (open && !(p.exclusiveUntil && p.exclusiveUntil > clock.now()) && !p.rivals.length)
    list.push({
      id: 'shop_around',
      when: 'talk',
      what: 'show the interest of this buyer to others who could pay more. Takes some days; perhaps nobody comes.',
      run: () => {
        schedule('market.shop', { id: p.id }, { in: 3 * DAY, key: `shop:${p.id}` });
        return `${p.name} quietly asks around whether somebody pays more than ${buyerPerson(p)}.`;
      }
    });
  if (!p.owes && !listing)
    list.push({
      id: 'promise_answer',
      when: 'talk',
      what: 'take something to the owners, the board or somebody else first and come back with it on a certain day. Whenever this message says that they will discuss, check or decide something and write again. text: what they will bring, in one sentence. amount: in how many days, 1 to 14.',
      allow: ({ text }) => (text ? true : 'text has to say what they will bring'),
      run: ({ text = '', amount }) => {
        promise(p.id, text, amount ?? 3);
        return `${p.name} will come back to ${buyerPerson(p)} with this: ${text}`;
      }
    });
  list.push({
    id: 'end_talks',
    when: 'talk',
    what: 'say no and end it. text: the reason in one sentence, as they see it.',
    allow: ({ text }) => {
      if (!text) return 'the reason is missing';
      const theirTurn = !!p.owes || p.messages.findLast(({ from }) => from !== 'note')?.from === 'player';
      return theirTurn &&
        /\b(silen\w+|no (?:answer|reply|response)|unanswered|(?:did|has|have) not (?:answer|repl|respond|write|written)\w*|not heard)\b/i.test(
          text
        )
        ? 'the buyer has written last and waits: it is their own answer that is missing'
        : true;
    },
    run: ({ text = '' }) => {
      over(p.id, text);
      if (listing && listing.access !== 'granted')
        setListing(listing.id, (l) => void (l.access = 'declined'));
      return `${p.name} ended the talks with ${buyerPerson(p)}: ${text}`;
    }
  });
  return list;
}

const LEADS = /\b(ceo|chief executive|founder|co-?founder|chair(man|woman|person)?|president|owner)\b/i;
/** The company somebody can speak for: they are it, or their own profile says that they lead it. */
function companyOf(actor: Actor): Actor | undefined {
  if (actor.kind === 'org') return actor;
  const words = [actor.occupation, actor.headline, actor.bio].filter(Boolean).join(' ');
  if (actor.kind !== 'public_figure' || !LEADS.test(words)) return undefined;
  const org = words.match(/@\w+/g)?.flatMap((handle) => findOrg(handle.slice(1)) ?? [])[0];
  return org && orgActor(org);
}

/**
 * Anybody who is a company can be asked. Whoever reads the general inbox or the social account does not decide about
 * the owners' shares: they answer as they like, or pass it on to those who do.
 */
function approached(company: Actor): Power[] {
  // A backer who is asked about somebody else's shares is not asked for its own.
  if (isBacker(company) && priced()) return [];
  const last = refusedLately(company.id);
  return [
    {
      id: 'pass_on_offer',
      when: 'talk',
      what: `forward the player's wish to buy ${company.name}, or a part of it, to corporate development, the few people whose job that is. Nobody at another desk may say whether the company is for sale, and losing such a mail has cost people their job; so it goes on as it is, believed or not, and corporate development writes to the player itself, or does not. Only plain nonsense is left lying. amount: the part in percent (100 for all of it). text: who wants what and for how much, in one sentence, the way a colleague would forward it.${last ? ` The last time the owners said no: ${last.ended?.reason}` : ''}`,
      allow: (args) =>
        !(shareIn(args) > 0 && shareIn(args) <= 1)
          ? 'amount has to be the part in percent, above 0 and up to 100'
          : args.text
            ? true
            : 'text has to say what is passed on',
      run: async (args) => {
        const p = startPursuit({
          companyId: await companyBehind(company),
          share: shareIn(args),
          // Whoever wrote from the mailbox of a company buys for that company.
          buyerId: roleTowards(company.id)?.companyId
        });
        listen(p);
        change(p.id, () => undefined, 'Your message was passed on to the people who decide');
        void learnWorth(p.id).catch(() => undefined);
        nudge(
          p.id,
          `A colleague passed on what reached them: "${args.text}" If they write, it is their first message to the player: who they are and what they make of it.`,
          { in: 5 * HOUR, sure: false }
        );
        return `${p.name} passed the wish of ${buyerPerson(p)} to buy ${percent(p.share)} on to the people who decide.`;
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
    return `${actor.name} offered ${buyerPerson(p)} ${usd(cents(args))} for the purchase of ${p.name}, ${kind === 'loan' ? `as a loan at ${value}% a year` : `for ${value}% of it`}.`;
  };
  const letter =
    'A commitment letter on the usual terms: nothing is paid before the owners have agreed, the books hold up and all of the rest of the price is there. The buyer needs such letters to be taken seriously at all.';
  const deal = `the purchase of ${percent(p.share)} of ${p.name} for ${usd(priceCents)}`;
  if (bank)
    return [
      {
        id: 'lend_for_purchase',
        what: `commit to a five-year loan for ${deal}. Banks lend against what the business earns and what the buyer puts in, and turn most people down. ${letter} amount: dollars. text: interest per year in percent, only the number.`,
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
      what: `put money into ${deal} and own a part of it. They want a good price for joining: more percent than their part of the money. ${letter} amount: dollars. text: the percent of ${p.name} they get, only the number.`,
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
      what: `make a higher offer for ${p.name}, which ${buyerPerson(p)} wants to buy for ${usd(price)}. Only if they really want it and can pay. amount: dollars for the same part.`,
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
        return `${actor.name} bids ${usd(cents(args))} for ${p.name}, more than ${buyerPerson(p)}.`;
      }
    }
  ];
}

const leak = (p: Pursuit): Power => ({
  id: 'leak_talks',
  what: `let the press know that ${buyerPerson(p)} wants to buy ${p.name}: to raise the price, to scare the buyer off, or out of spite.`,
  weight: 0.6,
  run: () => {
    const price = p.agreedCents ?? p.bidCents;
    change(p.id, (d) => void (d.known = true), 'The talks became public');
    publishHeadline({
      title: `${buyerPerson(p)} in talks to buy ${p.share > 0.95 ? '' : `${percent(p.share)} of `}${p.name}, sources say`,
      facts: `People close to ${p.name} say that ${buyerPerson(p)} wants ${percent(p.share)} of the company${price ? ` and has mentioned ${usd(price, { compact: price >= 1e8 })}` : ''}. Nothing is signed.`,
      kind: 'other',
      about: 'player',
      actorId: p.companyId,
      importance: importanceOf(price ?? p.worthCents ?? 0) * 0.7,
      tags: ['takeover', 'rumour']
    });
    return `${p.name} told the press about the talks with ${buyerPerson(p)}.`;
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
  const company = companyOf(actor);
  const sector = company && orgOf(company)?.sector;
  const forSale =
    company &&
    !controls(company.id) &&
    !pursuitOf(company.id) &&
    sector !== 'government' &&
    sector !== 'regulator';
  return [...list, ...(forSale ? approached(company) : [])].slice(0, 6);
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
    situation: `${situationOf(p)}\nThe player asks them to help pay for it. The file from the deal room came with the letter: the bank's confirmation that ${usd(purse(p))} is the buyer's own${accepted(p) ? `, commitments of others over ${usd(accepted(p))}` : ''}, and how the talks stand, as written above. They have read it, and know what money like theirs costs.`,
    abilities,
    mustReply: true
  });
  for (const { abilityId, args } of actions) {
    const ability = backing(actor, getPursuit(id)).find((a) => a.id === abilityId);
    if (ability && (ability.allow?.(args) ?? true) === true) await ability.run(args);
  }
  if (!messages.length) return;
  deliverEmail({
    to: buyerMail(p),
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
  const before = getPursuit(id);
  if (!before) return 0;
  const have = purse(before);
  const p = change(
    id,
    (d) => {
      d.funds = 'shown';
      d.silence = 0;
    },
    `Proof of funds: ${usd(have)}`
  );
  addLine(id, {
    from: 'note',
    text: `Letter from the bank, straight to the deal room and checked by its desk: ${usd(have)} in cash is on the accounts of ${buyerName(p)}.`
  });
  checkLater(id);
  nudge(
    id,
    `The buyer's bank sent its own letter to the deal room: ${usd(have)} in cash${accepted(p) ? ` and commitments of backers over ${usd(accepted(p))}` : ''}.`,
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
