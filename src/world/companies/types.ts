import type { Company } from '@/contracts/company';

/**
 * What founding and keeping a company takes in one country. All sums are in the money of that country, whole units. They
 * are the rules of this game, taken from public pages; `sources` says from where and `open` says what nobody looked up.
 */

/** What it is for, how much, and what stands under it in small print. */
export type Amount = [label: string, units: number, note?: string];

export interface Step {
  text: string;
  /** Calendar days, as it normally takes. */
  days: number;
  /** company: from here on it exists. tax: its tax number is there. account: the capital lies in an account of its own. */
  gives?: 'company' | 'tax' | 'account';
}

export interface Form {
  id: string;
  /** What people say: GmbH, Limited. */
  short: string;
  /** What it is, in English. */
  long: string;
  type: Extract<Company['type'], 'LLC' | 'C Corporation'>;
  /** What is put behind the name, and what else is taken there. */
  ending: string;
  also?: string[];
  fees: Amount[];
  /** Share capital: the least there may be, and how much of it has to lie in the bank before the registration. */
  capital?: { least: number; paidPart: number };
  steps: Step[];
  /** One short sentence: for whom. */
  text: string;
}

export interface Way {
  id: string;
  text: string;
  fee?: number;
  /** Paid again every year. */
  yearly?: boolean;
  days?: number;
  /** Something has to be typed: what stands in the empty field. */
  asks?: string;
}
/** Something the law wants besides a name and money, as one plain question. The first way is the one most people take. */
export interface Want {
  id: string;
  when: 'always' | 'abroad' | 'alone';
  ask: string;
  ways: Way[];
}

/** What a late filing costs. `perMonth` is added for every month begun, `most` is where it ends. */
export interface Late {
  flat?: number;
  perMonth?: number;
  most?: number;
  text: string;
}
export interface DutySheet {
  id: 'register' | 'tax';
  title: string;
  /** 'a+28d' after the birthday of the company, 'y+9m' after the end of the year, '04-15' on that day of the next year. */
  due: string;
  /** Every how many years, one unless it says so. */
  every?: number;
  /** 0: the first one comes in the year of the founding already. */
  first?: 0;
  /** What the filing itself costs. The profit tax comes on top of it. */
  fee?: number;
  late: Late;
  /** After so many months without it the register strikes the company off. */
  ends?: number;
  /** Where nobody is struck off: what the owner has to pay out of their own pocket, and when. */
  personal?: { months: number; units: number; text: string };
}

export interface Bank {
  id: string;
  name: string;
  days: number;
  /** Lowest deposit to open it. */
  least?: number;
  /** What they are like with a new company, for the player and for whoever decides there. */
  text: string;
  /** They want to see the owner in person when the owner lives elsewhere. */
  inPerson?: boolean;
}

export interface Sheet {
  /** ISO code of the country, or 'US-WY' for a state. */
  id: string;
  /** Of the flag. */
  flag: string;
  name: string;
  /** Its name in a sentence, where that differs: 'the Netherlands'. */
  inside?: string;
  currency: string;
  forms: Form[];
  /** What a name may not be, and words nobody gets without permission. */
  names: string;
  words: string[];
  /** Who may found, in one sentence. */
  who: string;
  /** What one needs, in some words, for the list of countries. */
  needs: string;
  wants: Want[];
  register: string;
  taxOffice: string;
  numbers: { register: string; tax: string; taxLong: string };
  papers: { certificate: string; articles: string; extract: string; standing: string; standingFee: number };
  /** Share of the profit. */
  profit: { rate: number; text: string };
  sales?: { name: string; rate: number; over: number | null; text?: string };
  /** What an employer pays on top of a salary. */
  social: { rate: number | null; text: string };
  duties: DutySheet[];
  banks: Bank[];
  cards: { stripe: 'yes' | 'preview' | 'no'; text: string };
  sources: [what: string, url: string][];
  looked: string;
  /** What was written down without a source. */
  open: string[];
  /** Worked out on demand, and nobody has checked it. */
  worked?: boolean;
}
