import type { Cents, Id, Ms } from './common';

/**
 * What an effect changes. `revenue`, `customers` and `costs` are relative (0.1 = ten percent more), `growth` is per month,
 * `reputation` and `mood` are points between 0 and 1, `spend` is cents a month and `people` is heads.
 */
export type Lever = 'revenue' | 'customers' | 'costs' | 'growth' | 'reputation' | 'mood' | 'spend' | 'people';

/** Something that moved the business, with its cause. */
export interface Effect {
  id: Id;
  at: Ms;
  on: Lever;
  by: number;
  /** Days until it is fully felt. */
  rampDays: number;
  /** Half-life after that, in days. Without it the change stays. */
  fadeDays?: number;
  why: string;
}

/** A company as a business at one moment. Everything after it follows from time and `Effect`s. */
export interface Business {
  at: Ms;
  /** Per month. */
  revenueCents: Cents;
  customers: number;
  /** Per month; settles towards a slow long-run rate counted from `growthFrom`. */
  growth: number;
  growthFrom: Ms;
  headcount: number;
  /** Per month, taxes and benefits included. */
  payrollCents: Cents;
  /** Part of every dollar of revenue that serving it costs. */
  variable: number;
  /** Rent, software, everything else, per month. */
  fixedCents: Cents;
  cashCents: Cents;
  reputation: number;
  mood: number;
}

/** Money that moved once: a project, a dividend, a settlement. Signed, from the company's point of view. */
export interface LedgerEntry {
  id: Id;
  at: Ms;
  cents: Cents;
  what: string;
  kind:
    'capital' | 'dividend' | 'project' | 'severance' | 'hiring' | 'legal' | 'incident' | 'merger' | 'other';
}

/** A number about a company and where it comes from. */
export interface Figure {
  label: string;
  value: string;
  /** Where it comes from, in one sentence. */
  basis: string;
  url?: string;
  /** `public`: somebody published it. `estimate`: worked out from public hints. `books`: from the accounts at the sale. */
  kind: 'public' | 'estimate' | 'books';
}

export interface MonthClose {
  from: Ms;
  to: Ms;
  revenueCents: Cents;
  variableCents: Cents;
  payrollCents: Cents;
  otherCents: Cents;
  /** Net of the ledger entries of that month. */
  oneOffCents: Cents;
  cashCents: Cents;
  customers: number;
  headcount: number;
  reputation: number;
  mood: number;
  /** What the finance lead wrote. */
  report?: { by: Id; at: Ms; title: string; body: string };
}

/** What the rest of the world may ask about the companies the player runs. */
export interface HqService {
  /** Companies the player decides over right now: bought ones and their own. */
  firms(): { id: Id; name: string; own: boolean; since: Ms; url: string }[];
  /** Actors who work there. Empty for a company the player does not run. */
  staff(companyId: Id): { actorId: Id; title: string; department: string; lead: boolean }[];
  /** Money that is there today, or null when nobody knows. */
  cash(companyId: Id): Cents | null;
  /** The company pays or receives something. False when it does not have the money. */
  book(input: { companyId: Id; cents: Cents; what: string; kind: LedgerEntry['kind']; at?: Ms }): boolean;
  /** Something happened to a company that its customers, staff or books feel. */
  affect(companyId: Id, effect: Omit<Effect, 'id' | 'at'> & { at?: Ms }): void;
  /** Asks the company to do something, in the player's words. Somebody there answers for it. */
  order(companyId: Id, text: string): Id | null;
}

declare module '@/kernel/services' {
  interface Services {
    hq: HqService;
  }
}
