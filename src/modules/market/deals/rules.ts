import { DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import type { Company } from '@/contracts/company';
import type { Sector } from '@/world/orgs';
import type { Cents, Ms } from '@/contracts/common';

/** What limits everybody at the table, however the conversation goes. Pure, so it can be tested. */

/** Nobody sells control under what it is worth, and only a little below for a small part without a say. */
export function floorCents(input: { worthCents: Cents; share: number; listed: boolean }): Cents {
  const { worthCents, share, listed } = input;
  const part = worthCents * share;
  const factor = share > 0.5 ? (listed ? 1 : 0.9) : listed ? 0.97 : 0.85;
  return Math.round(part * factor);
}

export type ApprovalKind = 'own' | 'board' | 'holders' | 'competition' | 'investment';

export interface Requirement {
  kind: ApprovalKind;
  /** Directory entry of the authority; the company itself decides about board and shareholders. */
  domain?: string;
  body: string;
  /** What the law gives them. */
  days: number;
  /** Why this deal needs it. */
  why: string;
}

/** Size of deal that has to be notified in the United States (HSR Act, 2026). */
const HSR: Cents = 13_390_000_000;
/** From here European and British authorities look at a deal. */
const EUROPE: Cents = 25_000_000_000;
const GUARDED: Sector[] = ['ai', 'chips', 'cloud', 'platform'];
const EU = ['FR', 'DE', 'SE', 'IE', 'NL', 'ES', 'IT', 'EU'];

/** Countries that look at who buys their technology, by their own laws. */
const SCREENING: Record<string, Omit<Requirement, 'kind'>> = {
  US: {
    domain: 'commerce.gov',
    body: 'Committee on Foreign Investment in the United States',
    days: 45,
    why: 'a foreign buyer wants control of American critical technology'
  },
  CN: {
    domain: 'english.www.gov.cn',
    body: 'Ministry of Commerce of the PRC',
    days: 90,
    why: 'Chinese technology and its export are subject to approval, and foreign control of an AI company to a security review'
  },
  GB: {
    domain: 'gov.uk',
    body: 'Investment Security Unit (National Security and Investment Act)',
    days: 30,
    why: 'artificial intelligence and data infrastructure are notifiable sectors'
  },
  FR: {
    domain: 'elysee.fr',
    body: "Ministère de l'Économie, contrôle des investissements étrangers",
    days: 30,
    why: 'the state protects sensitive technology from foreign control'
  },
  DE: {
    domain: 'bundesregierung.de',
    body: 'Federal Ministry for Economic Affairs, investment screening',
    days: 60,
    why: 'foreign acquisitions of key technology are screened'
  },
  CA: {
    domain: 'canada.ca',
    body: 'Investment Canada',
    days: 45,
    why: 'net benefit and national security review'
  },
  JP: {
    domain: 'japan.kantei.go.jp',
    body: 'Ministry of Finance, FEFA review',
    days: 30,
    why: 'prior notification for designated sectors'
  },
  IN: {
    domain: 'meity.gov.in',
    body: 'Government of India, foreign investment approval',
    days: 60,
    why: 'approval route'
  }
};

export interface DealFacts {
  priceCents: Cents;
  /** The part that changes hands, and what the buyer has afterwards. */
  share: number;
  after: number;
  listed: boolean;
  /** Invented start-up sold by its founder. */
  small: boolean;
  sector?: Sector;
  targetCountry?: string;
  buyerCountry: string;
  /** The board of the company that buys, when it has to agree first. */
  ownBoard?: string;
}

export function requirements(facts: DealFacts): Requirement[] {
  const { priceCents, after, listed, small, sector, targetCountry = 'US', buyerCountry } = facts;
  const own: Requirement[] = facts.ownBoard
    ? [
        {
          kind: 'own',
          body: facts.ownBoard,
          days: 2,
          why: 'the price is above what its head may decide alone'
        }
      ]
    : [];
  if (small) return own;
  const control = after > 0.5;
  const list: Requirement[] = [
    ...own,
    {
      kind: 'board',
      body: 'Board of directors',
      days: control ? 9 : 5,
      why: 'no shares are issued or sold without the board'
    }
  ];
  if (control)
    list.push(
      listed
        ? {
            kind: 'holders',
            body: 'Shareholder meeting',
            days: 40,
            why: 'a merger needs a majority of the shares'
          }
        : {
            kind: 'holders',
            body: 'Investors with protective provisions',
            days: 14,
            why: 'preferred holders vote on a sale'
          }
    );
  if (control && priceCents >= HSR)
    list.push({
      kind: 'competition',
      domain: 'ftc.gov',
      body: 'Federal Trade Commission',
      days: 30,
      why: 'the deal is above the notification threshold of the HSR Act'
    });
  if (control && priceCents >= EUROPE && EU.includes(targetCountry))
    list.push({
      kind: 'competition',
      domain: 'ec.europa.eu',
      body: 'European Commission, DG Competition',
      days: 35,
      why: 'merger control in the European Union'
    });
  if (control && priceCents >= EUROPE && targetCountry === 'GB')
    list.push({
      kind: 'competition',
      domain: 'cma.gov.uk',
      body: 'Competition and Markets Authority',
      days: 40,
      why: 'merger control in the United Kingdom'
    });
  const guard = SCREENING[targetCountry];
  if (guard && buyerCountry !== targetCountry && after >= 0.1 && sector && GUARDED.includes(sector))
    list.push({ kind: 'investment', ...guard });
  return list;
}

/** How long the buyer's people need to go through the books. */
export const diligenceTime = (priceCents: Cents, small: boolean): Ms =>
  small ? 2.5 * DAY : clamp(5 + 4 * Math.log10(Math.max(1, priceCents / 100_000_000)), 5, 28) * DAY;

/** A buyer who signs and then cannot pay owes this. */
export const breakFee = (priceCents: Cents): Cents => Math.round(priceCents * 0.04);

/* ------------------------------------------------------- money of others ----------------------------------------- */

/** What a bank will lend against a deal: half of it at most, and what the business can carry. */
export function mayLend(input: {
  cents: Cents;
  ratePercent: number;
  priceCents: Cents;
  otherDebtCents: Cents;
  yearlyProfitCents?: Cents;
}): true | string {
  const { cents, ratePercent, priceCents, otherDebtCents, yearlyProfitCents } = input;
  if (!(cents >= 100_000)) return 'the amount is missing';
  if (!(ratePercent >= 2 && ratePercent <= 30))
    return 'text has to be the yearly interest rate in percent, such as 11.5';
  if (cents + otherDebtCents > priceCents * 0.5)
    return `all loans together may not exceed half the price ($${Math.round((priceCents * 0.5 - otherDebtCents) / 100)} is left)`;
  if (yearlyProfitCents !== undefined && cents + otherDebtCents > Math.max(0, yearlyProfitCents) * 4)
    return `the company earns too little to carry that debt; at most $${Math.max(0, Math.round((yearlyProfitCents * 4 - otherDebtCents) / 100))}`;
  return true;
}

export function mayInvest(input: {
  cents: Cents;
  percent: number;
  priceCents: Cents;
  raisedCents: Cents;
  givenAway: number;
}): true | string {
  const { cents, percent, priceCents, raisedCents, givenAway } = input;
  if (!(cents >= 100_000)) return 'the amount is missing';
  if (!(percent > 0 && percent < 90)) return 'text has to be the percentage of the company they want for it';
  if (cents + raisedCents > priceCents * 0.75)
    return 'the buyer has to bring at least a quarter of the price';
  if (percent / 100 < (cents / priceCents) * 0.95) return 'nobody takes less than their part of the price';
  if (givenAway + percent / 100 > 0.85) return 'nothing would be left for the buyer';
  return true;
}

/** Same payment every month until it is paid back. */
export function monthlyPayment(cents: Cents, ratePercent: number, months: number): Cents {
  const rate = ratePercent / 1200;
  return Math.ceil(rate ? (cents * rate) / (1 - (1 + rate) ** -months) : cents / months);
}

/* ------------------------------------------------------- tender offers ------------------------------------------- */

/** Part of the outstanding shares that holders hand in, by how good the offer is and what the board tells them. */
export function tendered(input: {
  offer: number;
  price: number;
  board: 'for' | 'against' | 'silent';
  rival?: number;
}): number {
  const { offer, price, board, rival } = input;
  const best = Math.max(price, rival ?? 0);
  const premium = offer / best - 1;
  const mood = board === 'for' ? 0.1 : board === 'against' ? -0.12 : 0;
  return clamp(1 / (1 + Math.exp(-14 * (premium + mood - 0.22))), 0, 0.97) * (premium <= 0 ? 0.1 : 1);
}

/* --------------------------------------------------------- cap table --------------------------------------------- */

export type Holder = Company['holders'][number];

export const outstanding = (holders: Holder[]): number => holders.reduce((sum, h) => sum + h.shares, 0);
export function partOf(holders: Holder[], name: string): number {
  const all = outstanding(holders);
  return all ? holders.reduce((sum, h) => (h.name === name ? sum + h.shares : sum), 0) / all : 0;
}

/** Existing shares change hands; the total stays the same. `share` is a part of the whole company. */
export function sellShares(
  holders: Holder[],
  input: { from: string; to: string; share: number; paidCents: Cents }
): Holder[] {
  const { from, to, share, paidCents } = input;
  let left = Math.min(
    Math.round(outstanding(holders) * share),
    holders.reduce((sum, h) => (h.name === from ? sum + h.shares : sum), 0)
  );
  const moved = left;
  const rest = holders.flatMap((holder) => {
    if (holder.name !== from || !left) return [holder];
    const taken = Math.min(holder.shares, left);
    left -= taken;
    return holder.shares > taken ? [{ ...holder, shares: holder.shares - taken }] : [];
  });
  const buyer = rest.find((h) => h.name === to && h.class === 'common');
  if (!moved) return holders;
  return buyer
    ? rest.map((h) =>
        h === buyer
          ? { ...h, shares: h.shares + moved, investedCents: (h.investedCents ?? 0) + paidCents }
          : h
      )
    : [...rest, { name: to, shares: moved, class: 'common', investedCents: paidCents }];
}
