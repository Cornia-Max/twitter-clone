import type { Cents, Id, Ms } from './common';
import type { Email } from './comms';

/** What an invented company earns, as its new owner finds it in the books after closing. */
export interface BusinessFacts {
  description: string;
  sector: string;
  foundedYear?: number;
  /** Per month, at the time of the purchase. */
  revenueCents: Cents;
  profitCents: Cents;
  /** Change of revenue per month, 0.02 = grows two percent. */
  growth: number;
  customers: number;
  staff: number;
  techStack: string[];
  /** What due diligence or the first weeks brought to light. */
  problems: string[];
  /** Still open business of the previous owner: a handover until then. */
  handoverUntil?: Ms;
  founderId?: Id;
  logoSvg?: string;
}

/** What the player owns of a company other than their own. */
export interface Holding {
  /** Actor of the company. */
  companyId: Id;
  name: string;
  domain?: string;
  /** Exchange ticker when it is listed: 'NVDA'. */
  ticker?: string;
  /** Part of the whole company, 0..1. */
  share: number;
  /** Listed companies. */
  shares?: number;
  costCents: Cents;
  since: Ms;
  /** The player decides there: a completed takeover or a majority. Opens its X account, staff, numbers and moderation. */
  control: boolean;
  /** Purchase agreement. */
  agreementId?: Id;
  /** Invented companies only; for real ones there are public facts. */
  business?: BusinessFacts;
  /** The player was put in charge by the board and did not buy it. `since` is the first day in the chair. */
  seat?: { title: string; since: Ms };
  /** It belongs to a company the player runs, not to the player: `share` is 0 then, and it goes when that chair goes. */
  parent?: { companyId: Id; name: string; share: number };
}

/** An attempt to buy a company or a part of it, from the first question to the closing or the last no. */
export interface PursuitView {
  id: Id;
  /** The company of the player that buys. Missing when they buy for themselves. */
  buyerId?: Id;
  companyId: Id;
  name: string;
  /** Part of the company the player is after, 0..1. */
  share: number;
  stage:
    | 'opening'
    | 'talks'
    | 'letter'
    | 'diligence'
    | 'signing'
    | 'approvals'
    | 'tender'
    | 'closing'
    | 'owned'
    | 'over';
  /** Agreed price, or the player's latest bid, for that part. */
  priceCents?: Cents;
  openedAt: Ms;
  /** Where the player can follow it. */
  url: string;
}

/** Buying and selling companies, whole or in shares. */
export interface MarketService {
  /** Price of a listed share in this world, in US cents (the real one is `realCents`). Null for private companies. */
  quote(ticker: string): Promise<{
    priceCents: Cents;
    previousCents: Cents;
    currency: string;
    at: Ms;
    realCents: Cents;
  } | null>;
  /** What a buyer would have to pay for all of it, from public facts, and how it was estimated. */
  valuation(companyId: Id): Promise<{ cents: Cents; basis: string } | null>;
  /** How much this world's own events have moved a share: 1 = like in reality. */
  worldFactor(ticker: string, at?: Ms): number;
  pursuits(): PursuitView[];
  /**
   * The player wants to buy a company or a part of it and says so in `message`. The company answers by mail in its own
   * time, or not at all. Any other way to reach them (mail, X, a dinner) works as well.
   */
  approach(input: { companyId: Id; share: number; bidCents?: Cents; message: string; buyerId?: Id }): Id;
  /** A mail of the player that offers to buy the company it goes to is read there by the owners' people. True: it was. */
  offerByMail?(mail: Email, address: string): boolean;
  /** Whether that is what it says, before anybody knows whose address it is. */
  readsAsOffer?(mail: Email, address: string): boolean;
}
