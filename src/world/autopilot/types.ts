import type { Cents, Id, Ms } from '@/contracts/common';

/** What it may touch. Each is alone, asked about, or left to the player. */
export type Area = 'mail' | 'customers' | 'bills' | 'hiring' | 'posts' | 'website' | 'papers' | 'desk';
export type Leave = 'alone' | 'ask' | 'off';

export interface Rule {
  id: Id;
  text: string;
  /** `taught`: from "I would have done it differently". */
  from: 'player' | 'taught';
  at: Ms;
}

/** What the player set. Everything it may do comes from here. */
export interface Limits {
  aim: string;
  perDecisionCents: Cents;
  perDayCents: Cents;
  /** Up to there it says yes to money that comes in. */
  perDealCents: Cents;
  areas: Record<Area, Leave>;
  /** "Accept by itself": nothing is asked any more, not even what is always the player's. */
  accept?: boolean;
  /** No limit for money but what the accounts hold. */
  free?: boolean;
  /** The most of the day's budget for Claude it may use, 0..1. */
  share: number;
}

export interface Pilot extends Limits {
  companyId: Id;
  name: string;
  on: boolean;
  /** One stretch of work. What was thought or planned in an earlier one is never carried out. */
  run: Id;
  since: Ms;
  stoppedAt?: Ms;
  /** What was already out when it was stopped, in one sentence. */
  parting?: string;
  rules: Rule[];
  /** People and matters the player keeps for themselves. */
  mine: { id: Id; label: string }[];
  /** What was dealt with, by matter: the state it was in then. */
  handled: Record<Id, string>;
  /** Questions the player gave back to it, by matter: the state they were in. */
  given?: Record<Id, string>;
  /** What the player wants done with a matter that is looked at once more. */
  wishes: Record<Id, string>;
  /** Why it is quiet although it is on. */
  quiet?: string;
  lookedAt?: Ms;
  /** When the player last looked at what it did, and when they last left the phone. */
  seenAt?: Ms;
  leftAt?: Ms;
  /** The last day it started something by itself: 2027-01-04. */
  ownDay?: string;
}

/** What Claude filled in for an act. */
export interface Input {
  text?: string;
  /** A sum the act needs: what is refunded, offered. */
  cents?: Cents;
  papers?: string[];
  /** The other thing an act needs: a title, a person, an id from its list. */
  pick?: string;
  /** What the player said themselves about this matter. It goes further than the limits. */
  wish?: string;
}

/** How something can be taken back. The function belongs to whoever did it and is found by `kind`. */
export interface Undo {
  kind: string;
  ref: string;
  until?: Ms;
}
export interface Done {
  /** What came of it, when that is more than the line says. */
  text?: string;
  app?: string;
  path?: string;
  undo?: Undo;
  cents?: Cents;
}

export interface Act {
  id: string;
  area: Area;
  /** For whoever decides: 'sends an answer, written in text'. */
  what: string;
  /** What it costs the company at the moment it is done. */
  cents?: (input: Input) => Cents;
  /** What it binds the company to. */
  binds?: (input: Input) => Cents;
  /** What comes in: the limit for deals counts, not the one for spending. */
  brings?: boolean;
  /** Always the player's own decision, and why. */
  own?: string;
  /** Changes nothing outside: may be done whatever the limits say. */
  still?: boolean;
  /** Text of it goes to somebody. */
  says?: boolean;
  /** Stays on the list that long before it is done, and can be called off. */
  wait?: Ms;
  /** Puts what Claude wrote into the shape it will have: gaps, length, papers. `facts` is all it was told about it. */
  fit?: (input: Input, facts: string) => Input;
  /** Throws an error with the reason when it cannot be done. `on` says whether it is still wanted. */
  run: (input: Input, on: () => boolean) => Done | Promise<Done>;
}

/** Something that wants a decision. */
export interface Matter {
  /** The same as long as it is the same thing: 'talk:gmail:<thread>'. */
  id: Id;
  area: Area;
  title: string;
  /** Who it is with. */
  actorId?: Id;
  address?: string;
  at: Ms;
  dueAt?: Ms;
  /** The state it is in. A new one makes it worth another look. */
  stamp: string;
  facts: string;
  /** What can go along, the same for every mail. */
  papers?: string;
  /** What others wrote in it, to judge sums and threats by. */
  theirs?: string;
  /** What happened, for the player, where nobody wrote it to them. */
  story?: string;
  /** What an app noticed: spam, an address that is not theirs. */
  warning?: string;
  app: string;
  path: string;
  acts: Act[];
}

export interface Source {
  id: string;
  list: (pilot: Pilot) => Matter[] | Promise<Matter[]>;
  /** Conversations that belong to a matter of its own: applicants, for whoever hires. */
  takes?: (app: string, ref: string) => boolean;
  /** What can be started without anybody asking. */
  starts?: (pilot: Pilot) => Act[];
  /** What whoever decides has to know about the company from there. */
  facts?: (pilot: Pilot) => string[];
  /** More that can be done in the matter of another source. */
  more?: (matter: Matter, pilot: Pilot) => Act[];
}

export interface Choice {
  id: string;
  /** Two to four words, for the button. */
  label: string;
  /** Done one after the other. None: nothing is done. */
  acts: { act: string; input: Input }[];
}

export type Status = 'planned' | 'done' | 'left' | 'called_off' | 'taken_back' | 'failed' | 'blocked';

export interface LogLine {
  id: Id;
  companyId: Id;
  run: Id;
  at: Ms;
  /** When it will be, or was, carried out. */
  doneAt?: Ms;
  area: Area;
  status: Status;
  title: string;
  /** What was decided, in the words for the player. */
  what: string;
  why: string;
  matter: Id;
  stamp: string;
  actorId?: Id;
  act: string;
  input: Input;
  /** Only after that line is done. */
  after?: Id;
  /** It was started. When the page dies in the middle, nothing is done twice. */
  began?: boolean;
  /** It would have been a question, and why. The player lets it decide those, too. */
  unasked?: string;
  /** Money comes in by it: the limit for deals counts, not the one for spending. */
  income?: boolean;
  /** Only says that an answer comes. */
  holding?: boolean;
  /** The player said yes to it. The limits do not count for it any more. */
  approved?: boolean;
  cents: Cents;
  /** What it promised in words. The bill for it is still to come. */
  promised?: Cents;
  app: string;
  path: string;
  undo?: Undo;
  /** What came of it, or why not. */
  note?: string;
  /** What the player would have done. */
  taught?: string;
}

export interface Ask {
  id: Id;
  companyId: Id;
  run: Id;
  at: Ms;
  title: string;
  /** What happened. */
  what: string;
  /** What it would do. The first of the choices. */
  why: string;
  /** Why it does not decide this alone. */
  because: string;
  choices: Choice[];
  /** What the other side was told in the meantime. */
  held?: string;
  /** What is done when nobody answers. Never what costs or binds. */
  careful?: string;
  dueAt: Ms;
  matter: Id;
  stamp: string;
  area: Area;
  actorId?: Id;
  cents: Cents;
  app: string;
  path: string;
  status: 'open' | 'answered' | 'lapsed' | 'called_off';
  answer?: string;
}

export interface Word {
  mine: boolean;
  text: string;
  at: Ms;
}

/** One day in a few lines. */
export interface DaySum {
  companyId: Id;
  day: string;
  at: Ms;
  decided: number;
  spentCents: Cents;
  earnedCents: Cents;
  open: number;
  /** What it decided, in a few words each. Days from before that was kept have none. */
  did?: string[];
}
