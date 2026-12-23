import { z } from 'zod';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { chaos, clamp, hash, rng } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { newId } from '@/kernel/ids';
import { mirror } from '@/mirror';
import { actors, noteAbout, rememberActor } from '@/world/actors';
import { agreements } from '@/world/agreements';
import { deliverEmail, playerEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { persona } from '@/world/personas';
import { playerName } from '@/world/player';
import {
  accountById,
  accountOfActor,
  findAccount,
  myId,
  patchPost,
  postingBlock,
  postLine,
  postsBy,
  standingOf,
  storedPost,
  useMyId
} from '../../engine';
import { onClaudeTask } from '../../engine/claude-task';
import { postWorth } from '../../engine/worth';
import { fileReport, AUTOMATED } from '../../engine/moderation';
import { organicViews } from './stats';
import type { Actor } from '@/contracts/actors';
import type { Agreement, Obligation } from '@/contracts/agreements';
import type { BrandOffer } from '@/contracts/brands';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { XPost } from '../../engine';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.brands': { accountId: Id };
  }
}

export interface Approach {
  /** The brand on X. */
  brandId: Id;
  id: Id;
  accountId: Id;
  actorId: Id;
  name: string;
  via: 'x' | 'email';
  /** What they want, in one line. */
  wants: string;
  at: Ms;
  /** What they put on the table first, and how long it stands. Real companies say so; the others only in their message. */
  gives?: string;
  until?: Ms;
}
export { postWorth };
export const partners = createSlice('x.partners', () => ({
  approaches: [] as Approach[],
  /** Posts the player chose not to label. */
  unlabelled: {} as Record<Id, Ms>,
  /** The player does not want offers. */
  closed: {} as Record<Id, boolean>
}));
export function useApproaches(): Approach[] {
  const id = useMyId();
  return partners.use((s) => s.approaches.filter((a) => a.accountId === id));
}

/** Brands that write per day. Nobody writes to an account nobody reads. */
export function brandsPerDay(impressions: number, buzz: number): number {
  if (impressions < 15_000) return 0;
  return clamp((impressions / 400_000) ** 0.7 * 0.35 * (1 + buzz), 0, 1.5);
}

const SYSTEM = `A company is looking for people on X to work with and has picked the player. Decide who they are and write their first message.
- An invented company with an invented name that is nobody's, whose product really fits what the player posts about: small tools, shops, local businesses, apps, events, hardware, food, whatever a person like that would realistically be offered. Never a real company or product.
- Reach decides who writes: small accounts get tiny firms that offer a free product or pocket money, large ones get marketing managers with a budget.
- opening: what they offer at first for one post, in dollars, clearly below budget unless they are generous; 0 when they only offer the product.
- wants: exactly what they need, one checkable sentence: what the post must show or mention, until when.
- catch: what they do not say at first (exclusivity, approval of the text, late payment, product with a weakness, reuse in ads). It stays true.
- message: what such a person really sends. Names the company and the product, refers to something the player posted, says what they want. 40 to 110 words, no placeholders, no links.`;

const REAL_SYSTEM = `The marketing team of a real company considers a small paid cooperation with the player. Stay with what the company publicly is and sells; invent no product, number or campaign. Decide honestly whether they would write at all: only when the player's subject and size really fit.
message: one short professional message, 40 to 90 words, no placeholders, no links. opening: first offer for one post in dollars. wants: one checkable sentence. catch: one condition they mention later.`;

const wordOf = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14);

/** An address nobody has in reality. */
async function addressFor(name: string): Promise<string> {
  const word = wordOf(name) || `brand${hash(name) % 1000}`;
  for (const ending of ['.co', 'hq.com', '-studio.com']) {
    const found = await mirror.domain(`${word}${ending}`);
    if (found && !found.registered) return `${word}${ending}`;
  }
  return `${word}-${1000 + (hash(name) % 9000)}.net`;
}

/** Real organisations the player could plausibly hear from: they know X, their subject fits, and they may be played. */
function realCandidate(topic: string | undefined): Actor | undefined {
  const fits = Object.values(actors.get().byId).filter((a) => {
    const account = a.handles.x ? findAccount(a.handles.x) : undefined;
    return a.real && a.kind === 'org' && a.simulatable && !!account?.topic && account.topic === topic;
  });
  return fits.length ? chaos.pick(fits) : undefined;
}

/** The logo of an invented company: its first letter, cut out of its colour. */
export function brandMark(name: string, colour: string): string {
  const r = rng(`mark:${name}`);
  const ground = /^#[0-9a-f]{6}$/i.test(colour) ? colour : `hsl(${r.int(0, 359)} 62% 38%)`;
  const letter = /[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase() ?? 'A';
  const shape = r.pick([
    '<circle cx="50" cy="50" r="30" fill="#fff"/>',
    '<rect x="22" y="22" width="56" height="56" rx="15" fill="#fff"/>',
    '<path d="M50 16 84 50 50 84 16 50Z" fill="#fff"/>',
    ''
  ]);
  const text = `<text x="50" y="50" dy=".36em" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-weight="800" font-size="${shape ? 38 : 58}" fill="${shape ? ground : '#fff'}">${letter}</text>`;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${ground}"/>${shape}${text}</svg>`)}`;
}

export async function brandWrites(accountId: Id, at: Ms): Promise<void> {
  const account = accountById(accountId);
  if (!account || postingBlock(accountId) || partners.get().closed[accountId]) return;
  const worth = postWorth(accountId, at);
  const impressions = organicViews(accountId, at - 28 * DAY, at);
  const recent = postsBy(accountId, at)
    .filter((p) => !p.repostOfId)
    .slice(0, 8);
  const { topic } = recent.find((p) => p.topic) ?? {};
  const real = impressions > 3_000_000 && chaos.chance(0.18) ? realCandidate(topic) : undefined;
  const budget = Math.max(2500, Math.round(chaos.float(worth.low, worth.high)));
  const known = partners
    .get()
    .approaches.slice(-12)
    .map(({ name }) => name);
  const brandSchema = {
    message: z.string(),
    subject: z.string(),
    opening: z.number(),
    wants: z.string(),
    catch: z.string(),
    signedBy: z.string().describe('first and last name of an invented employee')
  };
  const prompt = [
    `<player>@${account.handle} (${account.name}), ${account.followers.toLocaleString('en-US')} followers, bio: ${account.bio || 'none'}\nA usual post is seen ${worth.views.toLocaleString('en-US')} times; ${Math.round(impressions).toLocaleString('en-US')} impressions in 28 days.</player>`,
    `<posts>\n${recent.map((p) => `- ${postLine(p, { limit: 220, numbers: true })}`).join('\n')}\n</posts>`,
    `Budget for one post: at most ${usd(budget)}.`,
    known.length > 0 && `Companies that wrote before, never again: ${known.join(', ')}`,
    real && `<company>${real.name}: ${real.bio ?? ''}</company>`
  ]
    .filter(Boolean)
    .join('\n');

  let actor: Actor;
  let offer: {
    message: string;
    subject: string;
    opening: number;
    wants: string;
    catch: string;
    signedBy: string;
  };
  if (real) {
    const answer = await brain.json({
      task: 'x.brands',
      lane: 'react',
      system: REAL_SYSTEM,
      prompt,
      schema: z.object({ writes: z.boolean(), ...brandSchema }),
      maxTokens: 1500
    });
    if (!answer.writes) return;
    actor = real;
    offer = answer;
  } else {
    const answer = await brain.json({
      task: 'x.brands',
      lane: 'react',
      system: SYSTEM,
      prompt,
      schema: z.object({
        company: z.string(),
        product: z.string().describe('what it sells, one concrete sentence'),
        tone: z.string().describe('how they write, a few words'),
        followers: z.number().describe('followers of the company on X'),
        colour: z.string().describe('colour of its logo, #rrggbb'),
        ...brandSchema
      }),
      maxTokens: 1800
    });
    const name = answer.company.trim().slice(0, 40);
    if (!name) return;
    const domain = await addressFor(name);
    actor = rememberActor({
      ...persona(`brand:${name}:${accountId}`),
      id: `org:brand:${wordOf(name)}`,
      kind: 'org',
      name,
      real: false,
      handles: { x: wordOf(name), email: `partnerships@${domain}` },
      website: `https://${domain}`,
      avatarUrl: brandMark(name, answer.colour),
      headline: undefined,
      occupation: undefined,
      age: undefined,
      bio: answer.product.trim().slice(0, 200),
      interests: topic ? [topic] : [],
      voice: `marketing at a company, signs as ${answer.signedBy}; ${answer.tone}`,
      reach: Math.round(clamp(answer.followers, 40, 400_000))
    });
    offer = answer;
  }
  noteAbout(
    actor.id,
    `Wants a paid partnership with ${playerName()} on X: ${offer.wants.slice(0, 200)} Offered ${offer.opening > 0 ? usd(Math.round(offer.opening * 100)) : 'the product for free'} first, can go up to ${usd(budget)} for one post and not beyond. Not mentioned yet: ${offer.catch.slice(0, 160)} Once agreed, a contract through DocuSign: one X post by the player that mentions them, payment after it is online.`,
    4,
    8
  );
  const text = offer.message.trim().slice(0, 1500);
  const mail = playerEmail();
  const via = mail && chaos.chance(0.45) ? 'email' : 'x';
  if (via === 'email') {
    if (
      !deliverEmail({
        from: {
          name: `${offer.signedBy} at ${actor.name}`,
          email: actor.handles.email ?? `press@${wordOf(actor.name)}.net`
        },
        actorId: actor.id,
        subject: offer.subject.trim().slice(0, 120) || `Working with ${account.name}`,
        text: `${text}\n\n${offer.signedBy}\n${actor.name}`,
        category: 'primary',
        provenance: actor.real ? 'simulated' : 'fictional',
        at
      })
    )
      return;
  } else bus.emit('x.stranger', { accountId, actorId: actor.id, text, at: at + 5000 });
  const brandId = accountOfActor(actor).id;
  partners.set((s) => {
    s.approaches = [
      {
        id: newId('pitch'),
        accountId,
        brandId,
        actorId: actor.id,
        name: actor.name,
        via,
        wants: offer.wants.slice(0, 200),
        at
      } as Approach,
      ...s.approaches
    ].slice(0, 60);
  });
  record({
    text: `${actor.name} asked ${playerName()} for a paid partnership on X.`,
    who: [actor.id],
    weight: 0.25,
    at,
    mine: true
  });
}

/** A real company made an offer, under a post or by message: it stands in the same list. */
function noteOffer({
  accountId,
  actorId,
  handle,
  name,
  wants,
  gives,
  via = 'x',
  at,
  until
}: BrandOffer): void {
  const brandId = findAccount(handle)?.id;
  if (!brandId) return;
  partners.set((s) => {
    s.approaches = [
      { id: newId('pitch'), accountId, brandId, actorId, name, via, wants, gives, at, until },
      ...s.approaches
    ].slice(0, 60);
  });
}

/** When a brand last looked at an account. */
const looked = new Map<Id, Ms>();

/** Looks twice a day whether some brand has noticed the account. */
export function scoutBrands(accountId: Id, at: Ms): void {
  // Whoever skips two weeks finds the few offers that count, and everything else that happened does not wait behind them.
  if (!clock.speed() && Math.abs(at - (looked.get(accountId) ?? 0)) < 4 * DAY) return;
  const impressions = organicViews(accountId, at - 28 * DAY, at);
  const rate = brandsPerDay(impressions, standingOf(accountId).buzz);
  if (!rng(`brands:${accountId}:${Math.floor(at / (12 * HOUR))}`).chance(1 - Math.exp(-rate / 2))) return;
  looked.set(accountId, at);
  schedule(
    'x.brands',
    { accountId },
    { at: at + chaos.float(5, 300) * MINUTE, key: `x.brands:${accountId}` }
  );
}

/* ------------------------------------------------------ contracts ------------------------------------------------ */

export interface PostDeal {
  agreement: Agreement;
  duty: Obligation;
}
/** Contracts in which the player promised a post on X. */
export function postDeals(items = agreements.get().items): PostDeal[] {
  return Object.values(items)
    .filter(({ status }) => status !== 'declined' && status !== 'withdrawn')
    .flatMap((agreement) =>
      agreement.obligations
        .filter(({ by, check }) => by === 'player' && check?.kind === 'x_post')
        .map((duty) => ({ agreement, duty }))
    )
    .sort((a, b) => b.agreement.offeredAt - a.agreement.offeredAt);
}

const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export const mentionsAny = (text: string, words: string[]): boolean =>
  words.some((word) => plain(word).length > 1 && plain(text).includes(plain(word)));

/** Labels a post somebody pays for. X and the law want it to say so. */
function labelPaid(post: XPost): void {
  if (post.replyToId || post.repostOfId) return;
  const deal = postDeals().find(
    ({ agreement, duty }) =>
      // The deals module may have ticked it off already.
      (duty.evidence === `post:${post.id}` ||
        (agreement.status === 'signed' && (duty.status === 'open' || duty.status === 'missed'))) &&
      agreement.obligations.some(({ by, check }) => by === 'counterparty' && check?.kind === 'payment') &&
      duty.check?.kind === 'x_post' &&
      mentionsAny(`${post.text} ${post.article?.title ?? ''}`, duty.check.mentions)
  );
  if (deal) patchPost(post.id, (p) => void (p.paidBy = deal.agreement.counterpartyName));
}

/** Taking the label off an advert is a risk: somebody may notice. */
export function setPaidLabel(postId: Id, brand: string | null): void {
  const post = storedPost(postId);
  if (!post) return;
  patchPost(postId, (p) => {
    if (brand) p.paidBy = brand;
    else delete p.paidBy;
  });
  partners.set((s) => {
    if (brand) delete s.unlabelled[postId];
    else s.unlabelled[postId] = clock.now();
  });
  if (!brand && chaos.chance(0.35))
    fileReport({
      postId,
      accountId: post.authorId,
      byId: AUTOMATED,
      reason: 'spam',
      detail: 'undisclosed paid promotion',
      at: clock.now()
    });
}

export const setOffersOpen = (open: boolean, accountId = myId()): void => {
  if (accountId) partners.set((s) => void (s.closed[accountId] = !open));
};

export function startPartners(): Unsubscribe[] {
  provide('x.offers', { open: (accountId) => !partners.get().closed[accountId] });
  return [
    onClaudeTask('x.brands', ({ accountId }, at) =>
      brandWrites(accountId, Math.max(at, clock.now() - 6 * HOUR))
    ),
    bus.on('x.posted', labelPaid),
    bus.on('brand.offered', noteOffer),
    // Nobody pays for it, so nothing on it says so.
    bus.on('brand.refused', ({ postId }) => {
      if (storedPost(postId)) patchPost(postId, (p) => void delete p.paidBy);
    })
  ];
}
