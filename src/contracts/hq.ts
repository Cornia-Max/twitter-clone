import type { Cents, Id, Ms } from './common';

/**
 * What an effect changes. `revenue`, `customers` and `costs` are relative (0.1 = ten percent more), `growth` is per month,
 * `reputation` and `mood` are points between 0 and 1, `spend` is cents a month and `people` is heads.
 */
export type Lever =
  | 'revenue'
  | 'customers'
  | 'costs'
  | 'growth'
  | 'reputation'
  | 'mood'
  /** Cents a month: what is paid to staff, and everything else. */
  | 'payroll'
  | 'spend'
  | 'people';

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
  /** Its product is a model. How many people use one and what that earns is not simulated: revenue stays as it was. */
  flat?: boolean;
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

/** A company the player runs, as everybody who works there knows it. */
export interface FirmInside {
  id: Id;
  name: string;
  domain?: string;
  /** Exists in reality: everything said here in its name is simulated. */
  real: boolean;
  own: boolean;
  /** Its files and its staff are there. */
  ready: boolean;
  since: Ms;
  logoUrl?: string;
  accent: string;
  /** What its people call their internal console. */
  tool: string;
  description: string;
  sector: string;
  offices: string[];
  products: { name: string; what: string }[];
  departments: { name: string; count: number }[];
  headcount: number;
}

/** Something the owner wants done, on its page in the console. */
export interface FirmRequest {
  id: Id;
  companyId: Id;
  title: string;
  text: string;
  /** Who answers for it. */
  withId?: Id;
  /** 'failed': the work was done, and nothing of it came about. `result` says why. */
  stage: 'talking' | 'proposed' | 'running' | 'done' | 'failed' | 'refused' | 'dropped';
  plan?: { text: string; cents: Cents; days: number };
  movedAt: Ms;
  result?: string;
  url: string;
}

/** The chair of an organisation that exists, given and taken by its board. */
export interface SeatService {
  /** The board puts the player at the top. Letter, contract, badge and news follow by themselves. */
  take(companyId: Id): SeatResult;
  stepDown(companyId: Id): SeatResult;
  /** Within a day after stepping down the chair is still free. */
  canReturn(companyId: Id): boolean;
  takeBack(companyId: Id): SeatResult;
  /** Something the board hears about sooner or later. `weight` 0..1: 1 brings a meeting forward by itself. */
  note(companyId: Id, text: string, weight: number): void;
}
export type SeatResult = { ok: true } | { ok: false; message: string };

/** What the rest of the world may ask about the companies the player runs. */
export interface HqService {
  /** Companies the player decides over right now: bought ones and their own. */
  firms(): { id: Id; name: string; own: boolean; since: Ms; url: string }[];
  /** The actor who acts as the company itself. Null for one the player does not run. */
  mind(companyId: Id): Id | null;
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
  inside(companyId: Id): FirmInside | null;
  /**
   * The conversation between the player and somebody who works there: in the company's Slack once there is one, in the
   * console until then. `text` is what the player says in it now. Null when they do not work there.
   */
  reach(companyId: Id, actorId: Id, text?: string): { app: string; path: string } | null;
  /** The company from the inside, as lines for a prompt that only its own people see. */
  facts(companyId: Id): string;
  /** Somebody who works there, for a prompt: job, boss, what they think of the owner, what they keep to themselves. */
  insider(actorId: Id): string;
  requests(companyId: Id): FirmRequest[];
  /** Somebody there puts a plan for something the owner wants on the table. Returns the request. */
  propose(input: {
    companyId: Id;
    actorId: Id;
    wanted: string;
    plan: { text: string; cents: Cents; days: number };
  }): Id | null;
  /** The owner's yes or no to a plan. */
  decide(requestId: Id, yes: boolean): { ok: true } | { ok: false; message: string };
  /** What broke or went wrong inside, newest first. */
  incidents(companyId: Id): { id: Id; at: Ms; title: string; detail: string; open: boolean; url: string }[];
  /** People who have worked there all along and now get a face. Names of real staff are refused. Null for those. */
  enlist(
    companyId: Id,
    people: {
      name: string;
      title: string;
      department: string;
      picture: 'man' | 'woman';
      age: number;
      city: string;
      sinceYear: number;
      /** Per year. */
      salaryUsd: number;
      voice: string;
      stance: string;
      mood: number;
      temper: number;
    }[]
  ): (Id | null)[];
  /** The owner fires somebody. */
  dismiss(companyId: Id, actorId: Id, reason: string, severance: boolean): boolean;
  /** Something changed how somebody feels at work, -1..1. */
  moveMood(actorId: Id, by: number): void;
  /** Running an organisation without owning it. Who sits where: `seats` in src/world/seats.ts. */
  seats: SeatService;
}

declare module '@/kernel/services' {
  interface Services {
    hq: HqService;
  }
}
