import type { Company } from '@/contracts/company';
import type { Cents } from '@/contracts/common';

export type Holder = Company['holders'][number];

/** Money for a promise of shares: converts at the next priced round. */
export interface Safe {
  holder: string;
  investedCents: Cents;
  /** Post-money valuation cap. */
  capCents?: Cents;
  /** 0.2 = twenty percent off the price of the next round. */
  discount?: number;
}

export const fullyDiluted = (holders: Holder[]): number =>
  holders.reduce((total, { shares }) => total + shares, 0);
/** Nobody can hold shares that were never authorized: the charter is raised in whole millions when more are promised. */
export const authorized = ({
  holders,
  sharesAuthorized
}: Pick<Company, 'holders' | 'sharesAuthorized'>): number =>
  Math.max(sharesAuthorized, Math.ceil(fullyDiluted(holders) / 1e6) * 1e6);
export const shareOf = (holders: Holder[], name: string): number => {
  const all = fullyDiluted(holders);
  return all ? holders.filter((h) => h.name === name).reduce((s, h) => s + h.shares, 0) / all : 0;
};

export interface PricedRound {
  investor: string;
  investedCents: Cents;
  preMoneyCents: Cents;
  /** Options that must be free after the round, as a part of all shares then. */
  optionPool?: number;
  /** What earlier preferred holders paid per share and still get protected on (broad-based weighted average). */
  protectedPrices?: Record<string, number>;
}
export interface RoundResult {
  holders: Holder[];
  /** Cents per share. */
  priceCents: number;
  postMoneyCents: Cents;
  safeShares: Record<string, number>;
  /** Shares that holders of earlier rounds got on top because this one was cheaper. */
  antiDilution: Record<string, number>;
  downRound: boolean;
}

const POOL = 'Option pool';

/** Shares that make `part` of the whole when they are added to `others`. */
const toOwn = (part: number, others: number): number => (part * others) / (1 - part);

/**
 * A priced round. SAFEs are post-money: each owns invested / cap of everything before the new money, at least, or converts
 * at the discounted price when that is better. The pre-money valuation counts converted SAFEs and the enlarged pool, which
 * is how investors write it.
 */
export function priceRound(holders: Holder[], safes: Safe[], round: PricedRound): RoundResult {
  const base = holders.filter(({ class: kind }) => kind !== 'safe').map((h) => ({ ...h }));
  const issued = fullyDiluted(base);
  const post = round.preMoneyCents + round.investedCents;
  const investorPart = round.investedCents / post;

  // The price depends on how many shares the SAFEs become, and that on the price: settle it by repetition.
  let price = round.preMoneyCents / Math.max(1, issued);
  let converted: number[] = safes.map(() => 0);
  let poolAdded = 0;
  const pooled = base.filter(({ name }) => name === POOL).reduce((s, h) => s + h.shares, 0);
  for (let i = 0; i < 60; i++) {
    const before = issued + poolAdded + converted.reduce((a, b) => a + b, 0);
    price = round.preMoneyCents / before;
    const capped = safes.map(({ investedCents, capCents }) =>
      capCents ? Math.min(0.9, investedCents / capCents) : 0
    );
    const cappedTotal = Math.min(
      0.9,
      capped.reduce((a, b) => a + b, 0)
    );
    const capitalisation = issued / (1 - cappedTotal);
    converted = safes.map(({ investedCents, discount = 0 }, n) =>
      Math.max(capped[n] * capitalisation, investedCents / (price * (1 - discount)))
    );
    const wanted = round.optionPool ?? 0;
    if (wanted > 0) {
      const others = issued - pooled + converted.reduce((a, b) => a + b, 0);
      const pool = (wanted * others) / Math.max(0.05, 1 - wanted - investorPart);
      poolAdded = Math.max(0, pool - pooled);
    }
  }
  const newShares = Math.round(round.investedCents / price);

  const antiDilution: Record<string, number> = {};
  let downRound = false;
  for (const [name, paid] of Object.entries(round.protectedPrices ?? {})) {
    if (paid <= price) continue;
    downRound = true;
    const owned = base
      .filter((h) => h.name === name && h.class === 'preferred')
      .reduce((s, h) => s + h.shares, 0);
    const outstanding = issued;
    // New conversion price = old × (outstanding + shares the new money would have bought at the old price) / (outstanding + new).
    const adjusted = (paid * (outstanding + round.investedCents / paid)) / (outstanding + newShares);
    antiDilution[name] = Math.round(owned * (paid / adjusted - 1));
  }

  const result = base.map((h) =>
    h.class === 'preferred' && antiDilution[h.name] ? { ...h, shares: h.shares + antiDilution[h.name] } : h
  );
  if (poolAdded >= 1) {
    const pool = result.find(({ name }) => name === POOL);
    if (pool) pool.shares += Math.round(poolAdded);
    else result.push({ name: POOL, shares: Math.round(poolAdded), class: 'option' });
  }
  const safeShares: Record<string, number> = {};
  safes.forEach(({ holder, investedCents }, i) => {
    const shares = Math.round(converted[i]);
    safeShares[holder] = (safeShares[holder] ?? 0) + shares;
    result.push({ name: holder, shares, class: 'preferred', investedCents });
  });
  result.push({
    name: round.investor,
    shares: newShares,
    class: 'preferred',
    investedCents: round.investedCents
  });
  return { holders: result, priceCents: price, postMoneyCents: post, safeShares, antiDilution, downRound };
}

/** Options for somebody new, as a part of everything (basis points). Free ones from the pool go first. */
export function grantOptions(
  holders: Holder[],
  name: string,
  equityBps: number
): { holders: Holder[]; shares: number } {
  const all = fullyDiluted(holders);
  if (!all || equityBps <= 0) return { holders, shares: 0 };
  const pool = holders.find((h) => h.name === POOL);
  const wanted = Math.round((all * equityBps) / 10_000);
  const fromPool = Math.min(wanted, pool?.shares ?? 0);
  const missing = wanted - fromPool;
  const issued = missing ? Math.round(toOwn(missing / all, all - fromPool)) : 0;
  const next = holders
    .map((h) => (h === pool ? { ...h, shares: h.shares - fromPool } : h))
    .filter((h) => h.shares > 0 || h.class === 'safe');
  return {
    holders: [...next, { name, shares: fromPool + issued, class: 'option' }],
    shares: fromPool + issued
  };
}

const CLIFF_MONTHS = 12;
const VESTING_MONTHS = 48;
/** Four years with a one-year cliff, like nearly everybody's. */
export const vestedPart = (months: number): number =>
  months < CLIFF_MONTHS ? 0 : Math.min(1, Math.floor(months) / VESTING_MONTHS);

/** Somebody left: what had not vested goes back. */
export function forfeit(holders: Holder[], name: string, months: number): Holder[] {
  const kept = vestedPart(months);
  return holders
    .map((h) => (h.name === name && h.class === 'option' ? { ...h, shares: Math.round(h.shares * kept) } : h))
    .filter((h) => h.shares > 0 || h.class === 'safe');
}

/**
 * Who gets what when the whole company is sold: an investor takes back what they paid before anybody else, or their part
 * of the price like everybody, whichever is more. SAFEs count as the shares they would have become at their cap.
 */
export function waterfall(holders: Holder[], safes: Safe[], priceCents: Cents): Record<string, Cents> {
  const issued = holders.filter((h) => h.class !== 'safe' && h.shares > 0 && h.name !== POOL);
  const common = fullyDiluted(issued);
  const promised = safes.reduce((sum, s) => sum + (s.capCents ? s.investedCents / s.capCents : 0), 0);
  const claims = [
    ...issued.map((h) => ({
      name: h.name,
      shares: h.shares,
      first: h.class === 'preferred' ? (h.investedCents ?? 0) : 0
    })),
    ...safes.map((s) => ({
      name: s.holder,
      shares: s.capCents ? ((s.investedCents / s.capCents) * common) / Math.max(0.1, 1 - promised) : 0,
      first: s.investedCents
    }))
  ];
  // Whoever is better off with their money back steps out of the sharing, which changes it for the others.
  const paidBack = new Set<(typeof claims)[number]>();
  for (let changed = true; changed;) {
    changed = false;
    const rest = Math.max(0, priceCents - [...paidBack].reduce((sum, c) => sum + c.first, 0));
    const sharing = claims.filter((c) => !paidBack.has(c));
    const all = sharing.reduce((sum, c) => sum + c.shares, 0);
    for (const c of sharing)
      if (c.first > (all ? (rest * c.shares) / all : 0)) {
        paidBack.add(c);
        changed = true;
      }
  }
  const owed = [...paidBack].reduce((sum, c) => sum + c.first, 0);
  const enough = owed > priceCents ? priceCents / owed : 1;
  const rest = Math.max(0, priceCents - owed);
  const all = claims.filter((c) => !paidBack.has(c)).reduce((sum, c) => sum + c.shares, 0);
  const out: Record<string, Cents> = {};
  for (const c of claims)
    out[c.name] =
      (out[c.name] ?? 0) + Math.round(paidBack.has(c) ? c.first * enough : all ? (rest * c.shares) / all : 0);
  return out;
}
