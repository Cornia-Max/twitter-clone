import type { Cents, Id, Ms } from './common';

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
}

/** Buying and selling companies, whole or in shares. */
export interface MarketService {
  /** Real price where there is one (delayed quotes), in US cents. Null for private companies. */
  quote(
    ticker: string
  ): Promise<{ priceCents: Cents; previousCents: Cents; currency: string; at: Ms } | null>;
  /** What a buyer would have to pay for all of it, from public facts, and how it was estimated. */
  valuation(companyId: Id): Promise<{ cents: Cents; basis: string } | null>;
}
