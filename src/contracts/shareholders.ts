import type { Cents, Id, Ms } from './common';

/** Investors with preferred stock have a say when the player's whole company is sold. */
export type Consent = { state: 'free' | 'waiting' } | { state: 'refused'; by: string; why: string };

export interface ShareholdersService {
  /** A contract for the sale of the whole company is out. Everybody who has to agree hears of it and decides. */
  askForSale(sale: { agreementId: Id; companyId: Id; buyer: string; cents: Cents; at: Ms }): void;
  /** 'free' when nobody has a say, or all have agreed. */
  consentTo(agreementId: Id): Consent;
  /** What each holder gets of a price for the whole company: investors at least what they paid, before everybody else. */
  split(companyId: Id, cents: Cents): Record<string, Cents>;
}

declare module '@/kernel/services' {
  interface Services {
    shareholders: ShareholdersService;
  }
}
