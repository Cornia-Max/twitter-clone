import type { Id, Ms, Unsubscribe } from '@/contracts/common';

export type HelperApp = 'gmail' | 'messages' | 'slack' | 'x' | 'x_dm' | 'linkedin' | 'discord' | 'console';

export interface Line {
  mine: boolean;
  /** Who wrote it, where several do. */
  name?: string;
  text: string;
  at: Ms;
  /** Names of files that came with it. */
  files?: string[];
}

/** A conversation as the player sees it. Nothing in it that only the other side knows. */
export interface Talk {
  app: HelperApp;
  /** Which conversation of the app: a thread, a number, a channel, a post. */
  ref: string;
  /** Who is answered. */
  with: string;
  actorId?: Id;
  address?: string;
  subject?: string;
  /** Oldest first. Empty for something new. */
  lines: Line[];
  /** The newest message, so that nothing is written twice for the same one. */
  stamp: string;
  /** Where it is said and how one writes there: 'An email', 'A reply on X, under 280 characters'. */
  place: string;
  maxLength?: number;
  /** Anybody can read the answer. */
  open?: boolean;
  /** Papers of the company can go along. */
  papers?: boolean;
  /** The company the player speaks for in it (src/world/inname). Missing where they speak for themselves. */
  companyId?: Id;
  /** Only this place knows it: what a plan costs, who sits in the channel. */
  facts?: string;
  /** What the app itself has noticed: suspected spam, an address that is not theirs. */
  warning?: string;
  /** Nobody reads an answer: automatic senders. */
  closed?: boolean;
  steps?: Step[];
}

/** Something that can be done with one tap, besides answering. */
export interface Step {
  id: string;
  /** The words on the button: 'Pay $500.00 from Chase checking ••6789' */
  label: string;
  /** What it does, for whoever advises. */
  what: string;
  /** Says what came of it, or throws an error with the reason. */
  run: (input: { text?: string; hours?: number }) => string | Promise<string>;
}

/** What an app lets the helper do in it. Registered at the start, so it also works while the app is closed. */
export interface Place {
  read: (ref: string) => Talk | undefined | Promise<Talk | undefined>;
  /** Sends as the player. Returns why it could not. */
  send: (ref: string, text: string, papers: string[]) => string | undefined | Promise<string | undefined>;
  path: (ref: string) => string;
  /** Calls back when somebody has written to the player, for "Answer for me". */
  listen?: (arrived: (ref: string) => void) => Unsubscribe;
  /** Whether `listen` hears this one. Missing where it hears all of them: in a channel people mostly talk to each other. */
  hears?: (ref: string) => boolean;
  /** Whoever wrote since then and has no answer yet, the most important first. */
  waiting?: (since: Ms) => string[];
}

export interface Answer {
  /** Two to four words: 'Say no', 'Ask for a discount'. */
  label: string;
  text: string;
  /** The same in the player's language, when it is written in another one. */
  means?: string;
  /** Papers of the cabinet that go along. */
  papers: string[];
}

export interface Suggested {
  stamp: string;
  at: Ms;
  answers: Answer[];
  /** What they wrote, when it is in another language. */
  theirs?: string;
  warning?: string;
  /** Somebody tries to cheat them. Any other warning is only something to know before answering. */
  alarm?: boolean;
}

export interface Course {
  title: string;
  follows: string;
  step: string;
  /** The answer that goes with it. */
  answer?: Answer;
  hours?: number;
}

export interface Advice {
  stamp: string;
  at: Ms;
  wants: string;
  stake: string;
  courses: Course[];
  /** Index of the one it would take. */
  best: number;
  why: string;
  sure: 'sure' | 'leaning' | 'guess';
  unknown: string;
  warning?: string;
  alarm?: boolean;
  /** Title of the course that was taken. */
  done?: string;
}

/** One conversation the helper answers by itself. */
export interface Standing {
  app: HelperApp;
  ref: string;
  with: string;
  on: boolean;
  /** The limits in the player's words. */
  rule: string;
  since: Ms;
  /** The newest message that was dealt with. */
  stamp?: string;
  /** Why it stopped and waits for the player. */
  waits?: string;
  /** Only here because everybody is answered: the player never chose this conversation. */
  all?: boolean;
}

/** Who else decides for the player and answers a conversation instead: the autopilot of a company. */
export interface Deputy {
  /** 'Anthropic' */
  name: string;
  app: string;
  path: string;
}

export interface Sent {
  id: Id;
  at: Ms;
  app: HelperApp;
  ref: string;
  with: string;
  text: string;
}
