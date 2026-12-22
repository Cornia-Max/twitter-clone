import type { Id, Ms } from '@/contracts/common';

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
  offer?: { by: Id; text: string; cents: number; at: Ms };
  /** A way round that the staff of the player could build. */
  plan?: { text: string; days: number; cents: number; startedAt?: Ms };
  /** What reaches the support of the one hit, when the player runs it. */
  tickets?: { id: Id; at: Ms; name: string; text: string }[];
  over?: { at: Ms; how: string };
}
