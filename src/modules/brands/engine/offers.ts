import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { agreementsWith } from '@/world/agreements';
import { deliverEmail, playerEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { usd as exact } from '@/world/money';
import { changeTalk, inTalks, saveTalk, talkWith } from '@/world/partners';
import { playerName } from '@/world/player';
import { isBig, isCompany } from './card';
import { sender } from './gifts';
import { opponentsOf, sameHouse } from './list';
import { brands, offeredLately } from './state';
import type { XAccount } from '@/contracts/social';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Present } from './card';
import type { KINDS, NewOffer } from './words';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The day an offer ends. */
    'brands.lapse': { actorId: Id; at: Ms };
  }
}

/** "$475": nobody writes the cents of a round sum. */
const usd = (cents: Cents): string => exact(cents).replace(/\.00$/, '');

export type OfferKind = (typeof KINDS)[number];

/** Money a brand has for one post, and what it says first. Real advertisers pay by the views, and never the best price first. */
export interface Budget {
  openingCents: Cents;
  limitCents: Cents;
}

/** $87.41 is not a price anybody names. */
const round = (cents: Cents): Cents => {
  const step =
    cents < 200_00
      ? 5_00
      : cents < 1_000_00
        ? 25_00
        : cents < 10_000_00
          ? 100_00
          : cents < 100_000_00
            ? 500_00
            : cents < 1_000_000_00
              ? 10_000_00
              : 100_000_00;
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

/**
 * What two companies start something for: a tenth to a third of a dollar for everybody who follows the smaller of them.
 * Two giants talk about millions, a giant and a local firm about tens of thousands.
 */
export function sizeFor(seed: string, one: number, other: number): Budget {
  const random = rng(`size:${seed}`);
  const limitCents = round(
    clamp(Math.min(one, other) * random.float(0.1, 0.35) * 100, 25_000_00, 10_000_000_00)
  );
  return { limitCents, openingCents: round(limitCents * random.float(0.4, 0.65)) };
}

/** Where credits of a company really land: on the balance the player has in its console. */
const CREDITS: Record<string, string> = {
  AnthropicAI: 'anthropic',
  claudeai: 'anthropic',
  OpenAI: 'openai',
  runpod: 'runpod',
  vast_ai: 'vast',
  spheroncloud: 'spheron'
};
/** Whoever helps founders with credits. */
export const FOR_FOUNDERS = Object.keys(CREDITS).filter((handle) => handle !== 'claudeai');

/** Somebody has started something of their own and shows it. */
export const LAUNCH =
  /\b(just |we |i |officially |finally )(launch(ed)?|shipped|released|founded|incorporated)\b|\b(launch(ing)? (day|today|my|our|the)|started (a|my|our) (company|startup)|my (new )?(startup|app|saas)|(is|are|we're|we’re) (now )?live\b|building a (startup|company|tool|product))/i;

const SENDS_FOOD = ['fast food', 'coffee and drinks'];
const SENDS_THINGS = [
  'coffee and drinks',
  'snacks and groceries',
  'sportswear and fashion',
  'games',
  'phones and computers',
  'learning',
  'apps',
  'shops',
  'films, music and streaming',
  'tools for builders'
];

export interface Room {
  maker: Present;
  kind: OfferKind;
  /** For everything with money in it. */
  budget?: Budget;
  /** Whose credits they are. */
  provider?: string;
  /** They want what another company has already asked for, and know what that one put on the table. */
  over?: Bid;
}

const MAKES: Guest['why'][] = ['addressed', 'named'];
type Guest = Pick<Present, 'why'>;

export interface Bid {
  name: string;
  actorId: Id;
  /** What the player says in public that it is. What stands in their messages nobody else knows. */
  said?: string;
  /** What it is worth to outbid them. */
  cents: Cents;
}

/** An offer for money that still stands and is not signed, and that the player talks about here. */
export function openBid(handles: string[], text: string, now: Ms): Bid | undefined {
  if (!/[$€£]\s?\d|\b(offer(s|ed|ing)?|sponsor\w*|deal|paid|pay(s|ing)?|dms?|bid|contract)\b/i.test(text))
    return;
  const one = brands
    .get()
    .offers.findLast(
      ({ actorId, handle, openingCents, at, until }) =>
        !!openingCents &&
        !agreementsWith(actorId).some((deal) => deal.offeredAt >= at && deal.status !== 'offered') &&
        at <= now &&
        until > now &&
        handles.some((it) => it.toLowerCase() === handle.toLowerCase())
    );
  if (!one) return;
  const [said, sum] = /[$€£]\s?(\d[\d,]*(?:\.\d+)?)(?!\s?[km]\b)/i.exec(text) ?? [];
  return {
    name: getActor(one.actorId)?.name ?? one.handle,
    actorId: one.actorId,
    ...(said && { said }),
    // A sum the player only made up is not followed far.
    cents: clamp(
      Math.round(Number(sum?.replaceAll(',', '') ?? 0) * 100),
      one.openingCents!,
      one.openingCents! * 3
    )
  };
}

/**
 * Whether one of them puts something on the table under this post, who, and what kind of thing. Settled here and not by
 * Claude: a week with an offer every day is as wrong as one that never brings any.
 */
export function offerRoom(input: {
  postId: Id;
  text: string;
  author: XAccount;
  here: Present[];
  turn: number;
  bid?: Bid;
  now?: Ms;
}): Room | null {
  const { postId, text, author, here, turn, bid, now = clock.now() } = input;
  if (tryService('x.offers')?.open(author.id) === false) return null;
  const { offers } = brands.get();
  const random = rng(`offer:${postId}`);
  const big = isBig(author);
  const free = here.filter(
    (one) =>
      isCompany(one) &&
      !inTalks(one.actor.id) &&
      !offeredLately(one.handle, now) &&
      !sameHouse(one.handle, author.handle)
  );

  // A rival that hears of the price has to be quick, whatever else came in this week.
  const rival = bid && free.find(({ why }) => why !== 'passing');
  if (rival && !big) {
    const limitCents = round(clamp(bid.cents * random.float(1.7, 2.6), 150_00, 80_000_00));
    const openingCents = Math.min(limitCents, round(bid.cents * random.float(1.2, 1.5)));
    return { maker: rival, kind: 'paid_post', budget: { limitCents, openingCents }, over: bid };
  }

  const recent = offers.filter((one) => now - one.at < 7 * DAY);
  // One or two a week for somebody unknown, a little more for somebody everybody reads. Never two in a row.
  if (recent.length >= (author.followers > 100_000 ? 3 : 2) || recent.some((one) => now - one.at < 1.5 * DAY))
    return null;
  // The first one comes early, or nobody finds out that it can happen. A talk that goes well helps.
  const first = !offers.length;
  const launch = !big && LAUNCH.test(text);
  const chance = launch ? (first ? 0.9 : 0.4) : turn > 1 ? (first ? 0.75 : 0.25) : first ? 0.3 : 0.12;
  if (!random.chance(chance)) return null;

  const credits = free.find(({ handle }) => CREDITS[handle]);
  if (launch && credits) {
    const limitCents = round(
      author.companyId ? random.float(500_00, 2_500_00) : random.float(100_00, 500_00)
    );
    return {
      maker: credits,
      kind: 'credits',
      provider: CREDITS[credits.handle],
      budget: { limitCents, openingCents: limitCents }
    };
  }
  const makers = free.filter(({ why }) => MAKES.includes(why));
  if (big) {
    // Nobody asks a giant to post for pocket money, and no opponent asks at all.
    const partner = makers.find(
      ({ handle }) => !opponentsOf(author.handle).some((one) => one.handle === handle)
    );
    return partner
      ? {
          maker: partner,
          kind: 'business',
          budget: sizeFor(postId, author.followers, partner.account.followers)
        }
      : null;
  }
  const maker = makers[0];
  if (!maker) return null;
  const line = maker.listener?.line ?? '';
  const present = [
    ...(SENDS_FOOD.includes(line) ? (['food'] as const) : []),
    ...(SENDS_THINGS.includes(line) ? (['parcel'] as const) : [])
  ];
  // To somebody with forty followers a burger is sent sooner than an invoice is asked for.
  const paid = !present.length || random.chance(first ? 0.2 : author.followers < 1_000 ? 0.35 : 0.6);
  if (!paid) return { maker, kind: random.pick(present) };
  const worth = tryService('social')?.postWorth(author.id) ?? { low: 0, high: 0 };
  const budget = budgetFor(postId, worth, author.followers);
  if (author.followers > 3_000 && random.chance(0.3))
    return {
      maker,
      kind: 'series',
      budget: { openingCents: round(budget.openingCents * 2.5), limitCents: round(budget.limitCents * 2.5) }
    };
  return { maker, kind: 'paid_post', budget };
}

const isNamedIn = (text: string, { handle, account }: Present): boolean =>
  [handle, account.name].some((name) => text.toLowerCase().includes(name.toLowerCase()));

/** What stands in the question about it. */
export function roomInWords({ maker, kind, budget, over }: Room, author: XAccount, postId: Id): string {
  const who = `@${maker.handle}`;
  const sum = budget && usd(budget.openingCents);
  // Not everybody has something up their sleeve, or nobody would be surprised by it any more.
  const open = rng(`catch:${postId}`).chance(0.45)
    ? ' They have nothing they keep for later: condition is empty.'
    : '';
  switch (kind) {
    case 'food':
      return `${who} makes one, kind "food": a meal for the player, for free, because of this post.`;
    case 'parcel':
      return `${who} makes one, kind "parcel": something small for the player, for free, because of this post.`;
    case 'credits':
      return `${who} makes one, kind "credits": ${sum} of their own credits for what the player has just started, for free.`;
    case 'business':
      return `${who} makes one, kind "business", to ${author.name}: the opening sum for the whole thing is exactly ${sum}, paid by @${maker.handle}.${open}`;
    default:
      return `${who} makes one, kind "${kind}": the player writes ${kind === 'series' ? 'three posts and puts them' : 'one post and puts it'} up on their own account @${author.handle}, never on that of ${who}, and it mentions ${who}. The opening sum${kind === 'series' ? ' for all three posts together' : ''} is exactly ${sum}.${open}${over ? ` They have read here that ${over.name} ${over.said ? `put ${over.said} on the table` : 'made an offer, but not how much, and ask or guess at most'} and want the player for themselves; they may tease ${over.name} about it.` : ''}`;
  }
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** The player reads it, and to them nobody is "the player". */
const toYou = (text: string): string =>
  text
    .replace(/\bthe player['’]s\b/gi, 'your')
    .replace(
      /\bthe player (is|has|was|does|puts|posts|writes|mentions)\b/gi,
      (_, verb: string) =>
        `you ${{ is: 'are', has: 'have', was: 'were', does: 'do' }[verb.toLowerCase()] ?? verb.replace(/s$/i, '')}`
    )
    .replace(/\bthe player\b/gi, 'you');
const STANDS = 7 * DAY;

/** They write to the address that stands in the profile, when there is one. */
const mailGiven = (author: XAccount, text: string): boolean => {
  const own = playerEmail()?.email.toLowerCase();
  return !!own && `${author.bio} ${text}`.toLowerCase().includes(own);
};

/** An offer is out: they write to the player, remember their own terms, and it stands on the Partnerships page. */
export function makeOffer(
  offer: NewOffer,
  { maker, kind, budget, provider, over }: Room,
  account: XAccount,
  postId: Id,
  postText: string,
  at: Ms
): void {
  const { actor, handle } = maker;
  const until = at + STANDS;
  const money = kind === 'paid_post' || kind === 'series' || kind === 'business';
  const text = offer.message.trim();
  if (!text) return;
  const opening = budget ? usd(budget.openingCents) : '';
  const limit = budget ? usd(budget.limitCents) : '';
  const condition = offer.condition.trim().slice(0, 200);
  const what = kind === 'credits' ? `${opening} in credits` : toYou(offer.what.trim().slice(0, 120));
  const asked = capital(toYou(offer.wants.trim().slice(0, 200)));
  // What is paid for has to be something one can check, and "the wording first" is not.
  const checkable = kind === 'business' || kind === 'credits' || isNamedIn(asked, maker);
  const wants = !money
    ? asked || capital(what)
    : checkable && asked
      ? asked
      : kind === 'series'
        ? `Three posts on your X account within three weeks, each mentions @${maker.handle}`
        : `One post on your X account that mentions @${maker.handle} and goes up within a few days`;
  const word = account.companyId ? `the company behind @${account.handle}` : playerName();
  const via = mailGiven(account, postText) && rng(`via:${postId}`).chance(0.6) ? 'email' : 'x';
  if (money && budget) {
    const deal =
      kind === 'business'
        ? `${what}. ${wants}. First offer ${opening}, paid by ${actor.name}.`
        : `${kind === 'series' ? 'Three posts, one a week,' : 'One post'} on X by @${account.handle}: ${wants}. First offer ${opening}, paid to their bank account ${kind === 'series' ? 'after the last one' : 'after the post is online'}.`;
    const duties =
      kind === 'business'
        ? 'with what each side does and by when, and the payment'
        : `with exactly two duties, ${kind === 'series' ? 'one post on X a week for three weeks' : 'the post on X'} that mentions @${handle}${kind === 'series' ? '' : ' within a few days'} and the payment after it is online`;
    saveTalk({
      actorId: actor.id,
      openedAt: at,
      by: 'them',
      ...(account.companyId && { companyId: account.companyId }),
      idea: `${actor.name} would like ${word} to ${kind === 'business' ? 'do something together' : 'post about them'}: ${deal}`,
      channel: via === 'x' ? 'x_dm' : 'email',
      said: [{ from: 'actor', text, at }],
      // They know what they want before they write; nobody has to think it up for them later.
      view: {
        who:
          kind === 'business'
            ? `The head of partnerships at ${actor.name}, who has a budget for this and closes it after a word with their boss. Businesslike, quick.`
            : `Whoever runs the social media of ${actor.name} and has a small budget of their own. Quick, informal, in the voice of the account; may close this alone.`,
        text: `We want this, today rather than next month. Opened with ${opening}; can go up to ${limit} and not a dollar beyond, never says so and moves in small steps, a little for every good argument.${over ? ` ${over.name} ${over.said ? `had offered ${over.said}` : 'made them an offer, the sum is not known to us'}; we want the player before they do.` : ''} ${condition ? `Still has to tell them before anything is signed: ${condition}. ` : ''}Once they say yes to a sum: a contract at once (send_contract) ${duties}. Walks away from rudeness, from spam and from anybody who wants more than the limit twice.`,
        at
      }
    });
    noteAbout(
      actor.id,
      `Offered ${word} ${opening} first for: ${wants}. The most is ${limit}.${condition ? ` Not mentioned yet: ${condition}` : ''}`,
      3,
      8,
      at
    );
  } else
    noteAbout(
      actor.id,
      `Offered ${word} something free: ${what}. Waits for ${kind === 'credits' ? 'a yes' : 'the address'}.`,
      3,
      6,
      at
    );

  brands.set((s) => {
    s.offers.push({
      actorId: actor.id,
      handle,
      at,
      until,
      ...(money && budget && { limitCents: budget.limitCents, openingCents: budget.openingCents })
    });
    if (!money)
      s.gifts.push({
        id: newId('gift'),
        actorId: actor.id,
        accountId: account.id,
        handle,
        name: actor.name,
        what,
        kind: kind === 'food' || kind === 'credits' ? kind : 'parcel',
        ...(provider && { provider }),
        valueCents: budget?.limitCents ?? 1500 + (hash(`${handle}:${what}`) % 6000),
        at,
        until
      });
  });
  if (via === 'email')
    deliverEmail({
      from: { name: actor.name, email: sender(actor) },
      actorId: actor.id,
      subject: `${kind === 'business' ? 'Working together' : 'Your post on X'}: ${what}`.slice(0, 90),
      text: `${text}\n\n${actor.name}`,
      category: 'primary',
      provenance: 'simulated',
      at
    });
  else bus.emit('x.stranger', { accountId: account.id, actorId: actor.id, text, at });
  bus.emit('brand.offered', {
    accountId: account.id,
    actorId: actor.id,
    handle,
    name: actor.name,
    wants: money
      ? wants
      : kind === 'credits'
        ? 'It costs you nothing. Say yes and it is yours.'
        : 'Nothing. It is a present, they only need to know where to send it.',
    gives: money ? opening : capital(what),
    ...(money && budget && { openingCents: budget.openingCents }),
    via,
    at,
    until
  });
  record({
    text: money
      ? `${actor.name} offered ${word} ${opening}: ${wants}`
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
