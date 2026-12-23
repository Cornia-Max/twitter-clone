import type { Id, Ms } from '@/contracts/common';
import type { Plan } from './plan';

/** Something one company holds that others cannot do without. */
export type GripId =
  | 'sign_in'
  | 'apple_sign_in'
  | 'store_app'
  | 'ios_app'
  | 'search'
  | 'safe_browsing'
  | 'mail'
  | 'video'
  | 'cloud'
  | 'model'
  | 'x_account'
  | 'x_links'
  | 'payouts'
  | 'repo'
  | 'server'
  | 'site'
  | 'domain'
  | 'machine'
  | 'supply'
  | 'workspace'
  | 'data'
  | 'orders'
  | 'contract';

/** How hard: from small to the end of it. */
export interface Mode {
  id: string;
  /** In plain words, after the name of the thing: 'nobody can use it'. */
  what: string;
  /** 1 a nuisance, 2 hurts, 3 cuts off. */
  force: 1 | 2 | 3;
}

export interface Grip {
  id: GripId;
  /** 'Continue with Google' */
  name: string;
  /** What it is, for somebody who has never thought about it. */
  about: string;
  modes: Mode[];
}

/** Whoever can be hit with it, and what exactly is meant. */
export interface Target {
  /** Actor id, id of a company the player founded, or 'player'. */
  id: Id;
  name: string;
  /** What is held up there: 'Claude', 'tidewell.com'. */
  thing: string;
  /** Addresses, services or apps by which the place itself asks. */
  keys: string[];
  /** Why they need it, one line. */
  why?: string;
}

export interface Hold {
  id: Id;
  grip: GripId;
  mode: string;
  by: Id;
  byName: string;
  on: Id;
  onName: string;
  thing: string;
  keys: string[];
  /** Names of countries, when it is only for people there. */
  countries?: string[];
  /** When it was decided, when it begins, when it ends by itself. */
  at: Ms;
  from: Ms;
  until: Ms;
  /** What they say publicly. */
  said: string;
  /** What they wrote to the one hit. */
  notice: string;
  /** Why they really do it. Known inside only, until somebody talks. */
  truth: string;
  fightId?: Id;
  headlineId?: Id;
  /** 'Until I let go': it has no date of its own. */
  open?: boolean;
  /** What the one hit tells its own users at the place. */
  answer?: { at: Ms; text: string };
  /** A way round it that works from then on. */
  around?: { at: Ms; text: string };
  endedAt?: Ms;
  /** Who ended it and how, one sentence. */
  end?: string;
  /** Because of a rule the player broke: which one, and what has to be put right. */
  rule?: { name: string; what: string; url: string };
  appeals?: Appeal[];
}

export interface Appeal {
  id: Id;
  at: Ms;
  text: string;
  dueAt: Ms;
  decided?: { at: Ms; granted: boolean; text: string };
}

export interface FightStep {
  at: Ms;
  /** Who did it. */
  by: Id;
  text: string;
  /** Only the two sides know. */
  quiet?: boolean;
}

export interface Offer {
  by: Id;
  text: string;
  cents: number;
  /** Who pays that money. Offers from before this was kept are paid by whoever made them. */
  payer?: Id;
  at: Ms;
}

export interface Around {
  /** Whose engineers. Absent in older worlds: those of the one hit first. */
  by?: Id;
  text: string;
  days: number;
  cents: number;
  startedAt?: Ms;
}

export interface Case {
  id: Id;
  by: Id;
  law: 'authority' | 'court';
  /** 'the European Commission' */
  where: string;
  about: string;
  at: Ms;
  dueAt: Ms;
  /** What it is about: these were held up when it was filed. */
  holds: Id[];
  ruled?: { at: Ms; stop: boolean; text: string };
}

/** Two companies that go at each other, from the first blow to the end. */
export interface Fight {
  id: Id;
  /** Who began, and who was hit first. */
  a: Id;
  b: Id;
  at: Ms;
  steps: FightStep[];
  turns: number;
  /** Terms on the table that would end it. */
  offer?: Offer;
  /** A way round it, planned or being built. `by`: whose engineers. */
  plan?: Around;
  /** The same of the other side, when both are held up. */
  otherPlan?: Around;
  /** Brought before a judge or an authority, oldest first. */
  cases?: Case[];
  /** What reaches the support of the one hit, when the player runs it. */
  tickets?: { id: Id; at: Ms; name: string; text: string }[];
  over?: { at: Ms; how: string };
}

/** A decision that is being thought about: against whom, the wish, how long, and the paper once it is written. */
export interface Sheet {
  who: Id;
  text: string;
  days: string;
  /** Their people are asked since then. */
  askedAt?: Ms;
  plan?: Plan;
}
