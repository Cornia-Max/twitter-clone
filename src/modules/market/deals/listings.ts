import { z } from 'zod';
import { brain, BrainError, brainAvailable } from '@/brain';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { rememberActor } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { faces } from '@/world/faces';
import { usd } from '@/world/money';
import { COUNTRIES } from '@/world/names';
import { persona } from '@/world/personas';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

/** Invented start-ups for sale on Acquire.com. Haiku thinks them up and lets the market move; code keeps the numbers. */

export interface Listing {
  id: Id;
  /** Shown only after the founder let the player in. */
  name: string;
  domain: string;
  headline: string;
  description: string;
  type: string;
  country: string;
  foundedYear: number;
  team: number;
  techStack: string[];
  /** As the seller says. Trailing twelve months. */
  revenueCents: Cents;
  profitCents: Cents;
  /** Change of monthly revenue, per month. */
  growth: number;
  customers: number;
  askCents: Cents;
  previousAskCents?: Cents;
  reason: string;
  competitors: string;
  founder: { id: Id; name: string; role: string };
  /** What only the books show: never on the page, always in the seller's head. */
  truth: { revenueCents: Cents; profitCents: Cents; problems: string[]; honesty: number; floorCents: Cents };
  status: 'live' | 'under_offer' | 'sold' | 'withdrawn';
  access: 'none' | 'requested' | 'granted' | 'declined';
  note?: string;
  /** Sold by its founder without the marketplace: it stands on none of its pages. */
  direct?: boolean;
  postedAt: Ms;
  changedAt: Ms;
  views: number;
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.listings': Record<string, never>;
  }
}

export const listings = createSlice(
  'market_listings',
  () => ({
    items: {} as Record<Id, Listing>,
    saved: [] as Id[],
    hidden: [] as Id[],
    updatedAt: 0 as Ms,
    /** Last time the player looked at the marketplace. */
    seenAt: 0 as Ms,
    loading: false,
    problem: null as string | null
  }),
  {
    compact: (s) => {
      const all = Object.values(s.items).sort((a, b) => b.changedAt - a.changedAt);
      const kept = all.filter((l, i) => i < 60 || l.access !== 'none' || s.saved.includes(l.id));
      return { ...s, loading: false, problem: null, items: Object.fromEntries(kept.map((l) => [l.id, l])) };
    }
  }
);

export const TYPES = [
  'SaaS',
  'AI',
  'Ecommerce',
  'Mobile app',
  'Marketplace',
  'Digital',
  'Agency',
  'Content',
  'Crypto',
  'Shopify app'
];

/** How the real marketplaces are made up, roughly. */
const MIX = [40, 12, 14, 9, 4, 4, 5, 6, 1, 5].map((weight, i) => ({ item: TYPES[i], weight }));

export const Fresh = z.object({
  name: z.string().describe('invented; must not be a company that exists'),
  headline: z.string().describe('how the seller sums it up without the name, at most 110 characters'),
  description: z
    .string()
    .describe(
      'three to five sentences by the seller, who keeps the name to themselves here: what it does, for whom, how it gets customers, what a buyer could do with it'
    ),
  type: z.enum(TYPES as [string, ...string[]]),
  country: z.string(),
  foundedYear: z.number(),
  team: z.number().describe('people including the founder'),
  techStack: z.array(z.string()),
  revenueUsd: z.number().describe('last twelve months, as claimed'),
  profitUsd: z.number().describe('last twelve months, as claimed; can be negative'),
  growthPercent: z.number().describe('change of revenue per month, -15 to 25'),
  customers: z.number(),
  askUsd: z.number(),
  reason: z.string().describe('why they sell, as written on the page'),
  competitors: z.string(),
  realRevenueShare: z
    .number()
    .describe('0.3 to 1: part of the claimed revenue that is really there and recurring; 1 for most'),
  problems: z
    .array(z.string())
    .describe('0 to 4 things the seller knows and does not mention, concrete, with numbers'),
  lowestUsd: z.number().describe('the least they would really take'),
  founderName: z
    .string()
    .describe('invented first and last name of the founder, ordinary for that country; nobody known'),
  founderPicture: z.enum(['man', 'woman', 'none']).describe('what their profile picture shows'),
  founderRole: z.string().describe('their role and temper in a few words, e.g. "solo founder, tired, blunt"')
});

const Batch = z.object({
  updates: z
    .array(
      z.object({
        id: z.string(),
        change: z.enum(['price', 'sold', 'withdrawn', 'under_offer', 'live', 'description']),
        askUsd: z.number().nullable(),
        text: z.string().nullable().describe('new description, or what happened in at most 12 words')
      })
    )
    .describe('only what a real market would do in that time; most listings do not change'),
  listings: z.array(Fresh)
});

const SYSTEM = `You run the supply side of an online marketplace where founders sell small internet companies. You invent the listings and let the market live.
Every listing is a particular business somebody really could have built: a narrow customer, a plain way of making money, odd but true-sounding details. No two alike, no fashionable filler, no famous names. Sizes differ widely: most earn $10k to $400k a year and ask $20k to $900k, a few are larger, some have no revenue at all. Asking prices follow what buyers pay (two to five times yearly profit, more when growing, little without revenue), but sellers are human: some dream, some are desperate.
Most sellers are honest and forget to mention something. Some dress up the numbers: a one-off deal counted as recurring, a churned customer still in the chart, a founder who does everything unpaid, one client that makes half the revenue, traffic from a source that is drying up. Put that into realRevenueShare and problems, never into the description.
Listings that hang around get cheaper, get sold to others or are taken down. Good ones go within days.`;

const LIVE = 14;
const EVERY = 20 * HOUR;

export const founderId = (listingId: Id): Id => `founder:${listingId}`;

function founderOf(id: Id, domain: string, fresh: z.infer<typeof Fresh>): Actor {
  const base = persona(`founder:${id}`);
  const name = fresh.founderName.trim() || base.name;
  return rememberActor({
    ...base,
    id: founderId(id),
    name,
    avatarUrl: faces().any(id, fresh.founderPicture),
    location: fresh.country.trim(),
    occupation: `Founder of ${fresh.name}, for sale on Acquire.com`,
    headline: `Founder of ${fresh.name}. ${fresh.founderRole}`,
    voice: `${base.voice}; writes to a possible buyer: short, concrete, a little guarded`,
    handles: { email: `${slug(name.split(' ')[0].normalize('NFKD'))}@${domain}` }
  });
}

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'startup';

export function toListing(
  fresh: z.infer<typeof Fresh>,
  at: Ms,
  /** A founder the player knows already, with the address they write from. */
  known?: { founder: Actor; domain: string }
): Listing {
  const id = newId('lst');
  const r = rng(id);
  const cents = (value: number): Cents => Math.round(value) * 100;
  const revenue = Math.max(0, fresh.revenueUsd);
  const ask = clamp(fresh.askUsd, 5000, 40_000_000);
  const real = clamp(fresh.realRevenueShare, 0.2, 1);
  const domain = known?.domain ?? `${slug(fresh.name)}.${r.pick(['com', 'io', 'app', 'co', 'so'])}`;
  const founder = known?.founder ?? founderOf(id, domain, fresh);
  return {
    id,
    name: fresh.name.trim(),
    domain,
    headline: fresh.headline.trim(),
    description: fresh.description.trim(),
    type: fresh.type,
    country: fresh.country.trim(),
    foundedYear: clamp(Math.round(fresh.foundedYear), 1998, new Date(at).getFullYear()),
    team: clamp(Math.round(fresh.team), 1, 80),
    techStack: fresh.techStack.slice(0, 7),
    revenueCents: cents(revenue),
    profitCents: cents(Math.min(fresh.profitUsd, revenue)),
    growth: clamp(fresh.growthPercent, -15, 25) / 100,
    customers: Math.max(0, Math.round(fresh.customers)),
    askCents: cents(ask),
    reason: fresh.reason.trim(),
    competitors: fresh.competitors.trim(),
    founder: { id: founder.id, name: founder.name, role: fresh.founderRole.trim() },
    truth: {
      revenueCents: cents(revenue * real),
      profitCents: cents(Math.min(fresh.profitUsd, revenue) - revenue * (1 - real)),
      problems: fresh.problems.slice(0, 4),
      honesty: founder.traits.warmth,
      floorCents: cents(clamp(fresh.lowestUsd, ask * 0.45, ask))
    },
    status: 'live',
    access: known ? 'granted' : 'none',
    ...(known && { direct: true }),
    postedAt: at,
    changedAt: at,
    views: r.int(3, 140)
  };
}

/** What the page may say before the founder let the player in: sellers forget that their own name is a secret. */
export const publicText = (l: Listing, text: string): string =>
  l.access === 'granted' || l.status === 'sold'
    ? text
    : text
        .replace(new RegExp(l.domain.replace(/\./g, '\\.'), 'gi'), 'our website')
        .replace(new RegExp(l.name.replace(/[^\p{L}\p{N} ]/gu, '.'), 'gi'), 'The company');

const line = (l: Listing): string =>
  `${l.id}: ${l.name}, ${l.type}, asks ${usd(l.askCents)}, claims ${usd(l.revenueCents)} revenue, listed ${Math.round((clock.now() - l.postedAt) / DAY)} days ago, ${l.status}`;

/** Things the player has in hand are decided in the conversation, not by the market. */
const busy = (l: Listing, taken: Id[]): boolean => taken.includes(l.id);

let inHand: () => Id[] = () => [];
export const setInHand = (ids: () => Id[]): void => void (inHand = ids);

/** What the next sellers built and where they live. Left to itself, Haiku always thinks of the same few. */
const sellers = (count: number): string => {
  const r = rng(`sellers:${listings.get().updatedAt}:${clock.now()}`);
  return Array.from({ length: count }, () => `${r.weighted(MIX)} from ${r.weighted(COUNTRIES)}`).join('; ');
};

export async function updateListings(lane: 'live' | 'ambient' = 'ambient'): Promise<void> {
  if (listings.get().loading) return;
  listings.set((s) => {
    s.loading = true;
    s.problem = null;
  });
  try {
    const now = clock.now();
    const taken = inHand();
    const live = Object.values(listings.get().items).filter(
      (l) => !l.direct && (l.status === 'live' || l.status === 'under_offer')
    );
    const open = live.filter((l) => !busy(l, taken));
    const days = listings.get().updatedAt ? (now - listings.get().updatedAt) / DAY : 0;
    const wanted = clamp(Math.max(LIVE - live.length, Math.round(days / 4)), live.length ? 1 : 9, 9);
    const { updates, listings: added } = await brain.json({
      task: 'market.listings',
      lane,
      system: SYSTEM,
      maxTokens: 14_000,
      prompt: [
        worldBrief({ only: [], news: 3 }),
        open.length > 0 &&
          `<live_listings>\n${open.map(line).join('\n')}\n</live_listings>\nSince the last look ${days.toFixed(1)} days went by. Use their ids in updates.`,
        `Add ${wanted} new listings, posted during that time. What they are and where the founder lives: ${sellers(wanted)}. Most sell worldwide or to the largest market of their language; where somebody lives is rarely what the business is about. Each does something else than the ones above.`
      ]
        .filter(Boolean)
        .join('\n'),
      schema: Batch
    });
    const names = new Set(Object.values(listings.get().items).map(({ name }) => name.toLowerCase()));
    const fresh = added
      .slice(0, 10)
      .filter(({ name, askUsd }) => name.trim() && askUsd > 0 && !names.has(name.trim().toLowerCase()))
      .map((item, i) =>
        toListing(item, Math.round(now - (days ? Math.min(days, 6) : 6) * DAY * ((i + 0.4) / (wanted + 1))))
      );
    listings.set((s) => {
      for (const { id, change, askUsd, text } of updates) {
        const target = s.items[id];
        if (!target || !open.some((l) => l.id === id)) continue;
        target.changedAt = now;
        if (change === 'price' && askUsd && askUsd > 0) {
          const next = Math.round(clamp(askUsd * 100, target.askCents * 0.5, target.askCents * 1.4));
          target.previousAskCents = target.askCents;
          target.askCents = next;
          target.truth.floorCents = Math.min(target.truth.floorCents, next);
        } else if (change === 'description' && text) target.description = text;
        else if (
          change === 'sold' ||
          change === 'withdrawn' ||
          change === 'under_offer' ||
          change === 'live'
        ) {
          target.status = change;
          target.note = text ?? undefined;
        }
      }
      for (const item of fresh) s.items[item.id] = item;
      for (const item of Object.values(s.items)) item.views += rng(`${item.id}:${now}`).int(2, 60);
      s.updatedAt = now;
    });
    for (const { id, change, askUsd } of updates) {
      const item = listings.get().items[id];
      if (!item || !listings.get().saved.includes(id)) continue;
      if (change === 'price' && askUsd)
        notify({
          appId: 'chrome',
          title: 'Price change on a saved startup',
          body: `${item.headline}: now ${usd(item.askCents)}`,
          url: `https://app.acquire.com/startups/${id}`
        });
      if (change === 'sold')
        notify({
          appId: 'chrome',
          title: 'A saved startup was sold',
          body: item.headline,
          url: `https://app.acquire.com/startups/${id}`
        });
    }
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    listings.set((s) => void (s.problem = error.message));
    if (lane === 'live') return;
    throw error;
  } finally {
    listings.set((s) => void (s.loading = false));
  }
}

/** Looked at the marketplace: from now on it lives, and it is filled the first time. */
export function openMarketplace(): void {
  const { updatedAt, loading } = listings.get();
  const now = clock.now();
  listings.set((s) => void (s.seenAt = now));
  if (loading) return;
  if (!updatedAt || now - updatedAt > 3 * DAY) void updateListings('live');
  schedule('market.listings', {}, { at: Math.max(now + HOUR, updatedAt + EVERY), key: 'market.listings' });
}

export const setListing = (id: Id, edit: (draft: Listing) => void): void =>
  listings.set((s) => {
    const target = s.items[id];
    if (!target) return;
    edit(target);
    target.changedAt = clock.now();
  });
export const toggleSaved = (id: Id): void =>
  listings.set(
    (s) => void (s.saved = s.saved.includes(id) ? s.saved.filter((x) => x !== id) : [id, ...s.saved])
  );

/** Nobody looked for two weeks: the marketplace does not cost anything then. */
const FORGOTTEN = 14 * DAY;
export const startListings = (): Unsubscribe[] => [
  onTask('market.listings', async () => {
    if (clock.now() - listings.get().seenAt > FORGOTTEN) return;
    if (!brainAvailable('ambient')) return { retryIn: 3 * HOUR };
    try {
      await updateListings();
    } catch {
      return { retryIn: 3 * HOUR };
    }
    schedule('market.listings', {}, { in: EVERY, key: 'market.listings' });
  })
];
