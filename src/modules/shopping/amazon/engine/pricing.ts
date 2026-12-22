import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { headlines } from '@/world/headlines';
import { localDate } from '../../shared/zone';
import { businessPercent } from './business-price';
import { saleAt } from './sales';
import { shelves } from './state';
import type { Cents, Ms } from '@/contracts/common';
import type { Product } from './types';

export interface Price {
  cents: Cents;
  /** Crossed out. Only when it is really lower than usual. */
  listCents?: Cents;
  /** Whole percent below the list price. */
  off?: number;
  /** 'Limited time deal' */
  deal?: string;
  /** Only with Prime. */
  primeOnly?: boolean;
  /** Marketplace sellers ask more than usual because the thing is hard to get. */
  scalped?: boolean;
}

export interface Stock {
  /** Pieces somebody could order right now. */
  left: number;
  /** When the next delivery is expected, if there are none. */
  backAt?: Ms;
}

const SHORTAGE = /\b(gpus?|graphics cards?|nvidia|chips?|semiconductors?|tsmc|taiwan)\b/i;
const TROUBLE =
  /\b(shortage|short supply|sold out|export (ban|control)s?|tariffs?|halts?|blockade|earthquake|fire|stops? shipping|embargo)\b/i;

/** News that makes graphics cards scarce for weeks: 0..0.5. */
function shortageInTheNews(at: Ms): number {
  let worst = 0;
  for (const { title, facts, at: when, importance } of headlines.get().items) {
    const age = at - when;
    if (age < 0 || age > 45 * DAY) continue;
    const text = `${title} ${facts}`;
    if (SHORTAGE.test(text) && TROUBLE.test(text))
      worst = Math.max(worst, (0.2 + 0.3 * importance) * (1 - age / (45 * DAY)));
  }
  return worst;
}

/** 0 on every shelf .. 1 nowhere to be had. */
export function scarcityOf(product: Product, at: Ms = clock.now()): number {
  if (!product.skuId) return 0;
  const inClouds = shelves.get().scarcity.bySku[product.skuId] ?? 0.35;
  return clamp(inClouds * 0.6 + shortageInTheNews(at), 0, 1);
}

/** Whole days since 1970 at the player's home. */
const dayNumber = (at: Ms): number => {
  const { year, month, day } = localDate(at);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY);
};

/** Ends in .99 or a round amount, like the usual price does. */
function neat(cents: Cents, like: Cents): Cents {
  if (cents < 300) return Math.max(1, Math.round(cents));
  const tail = like % 100;
  const rounded = Math.floor(cents / 100) * 100 + tail;
  return Math.max(99, rounded > cents + 50 ? rounded - 100 : rounded);
}

/**
 * Today's price: the usual one, a slow drift of a few percent, today's sales and, for graphics cards, what the market
 * will bear. The same for everybody at the same moment, so a price in the cart can be checked again later.
 */
export function priceOf(product: Product, at: Ms = clock.now(), choice: number[] = []): Price {
  const extra = (product.options ?? []).reduce(
    (sum, { values }, i) => sum + (values[choice[i] ?? 0]?.plusCents ?? 0),
    0
  );
  const usual = product.cents + extra;
  const today = dayNumber(at);
  const phase = (hash(product.id) % 628) / 100;
  const drift = product.dept === 'Books' ? 0.02 : 0.035;
  const wave = Math.sin(today / 9 + phase) * drift + Math.sin(today / 31 + phase * 2) * drift;
  const market = neat(usual * (1 + wave), usual);
  const scarcity = scarcityOf(product, at);
  // Above half empty shelves the marketplace starts to ask what it likes.
  const greed = product.fulfilled ? 0 : Math.max(0, scarcity - 0.45) * 0.9;
  if (greed > 0.03) return { cents: neat(market * (1 + greed), usual), scalped: true };

  const sale = saleAt(at);
  // A deal lasts three days; big sales have the same deals from the first to the last day.
  const round = sale.share > 0.2 ? sale.name + localDate(at).year : String(Math.floor(today / 3));
  const luck = rng(`deal:${product.id}:${round}`);
  const never = scarcity > 0.4 || product.freight || product.brand === 'Apple' ? 0.25 : 1;
  if (luck.chance(sale.share * never)) {
    // Nobody gives a third off cards that people wait for.
    const depth = product.skuId ? luck.float(0.05, 0.11) : luck.float(sale.depth[0], sale.depth[1]);
    const cents = neat(market * (1 - depth), usual);
    const listCents = Math.max(product.listCents ?? 0, usual);
    const off = Math.round((1 - cents / listCents) * 100);
    if (off >= 5) return { cents, listCents, off, deal: sale.badge, ...(sale.prime && { primeOnly: true }) };
  }
  const list = product.listCents ? product.listCents + extra : 0;
  const off = list ? Math.round((1 - market / list) * 100) : 0;
  return off >= 5 ? { cents: market, listCents: list, off } : { cents: market };
}

/** What this customer pays for one piece. */
export function unitCents(
  product: Product,
  { at = clock.now(), choice = [] as number[], quantity = 1, prime = false, business = false } = {}
): Cents {
  const base = prime ? priceOf(product, at, choice).cents : priceWithoutDeal(product, at, choice);
  return business ? Math.round(base * (1 - businessPercent(product, quantity) / 100)) : base;
}

/** For people who are not members. */
export function priceWithoutDeal(product: Product, at: Ms, choice: number[] = []): Cents {
  const price = priceOf(product, at, choice);
  return price.primeOnly && price.listCents ? price.listCents : price.cents;
}

/** Restocks every few days, sells out in between. */
export function stockOf(product: Product, at: Ms = clock.now()): Stock {
  if (product.dept === 'Books') return { left: 60 };
  const scarcity = scarcityOf(product, at);
  const today = dayNumber(at);
  const cycle = 4 + (hash(`cycle:${product.id}`) % 7);
  const into = (today + hash(product.id)) % cycle;
  const luck = rng(`stock:${product.id}:${Math.floor((today + hash(product.id)) / cycle)}`);
  const big = product.cents > 150_000 || product.freight || product.renewed;
  const start = big ? luck.int(3, 14) : luck.int(20, 400);
  const speed = luck.float(0.1, 0.55) + scarcity * 0.9;
  const left = Math.floor(start * (1 - (into + localDate(at).hour / 24) * speed * (big ? 0.55 : 0.35)));
  if (left > 0) return { left: Math.min(left, 400) };
  const backAt = at + (cycle - into) * DAY;
  return { left: 0, backAt: backAt - (backAt % HOUR) };
}
