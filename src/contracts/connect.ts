import type { Id, Ms } from './common';

/** Something a piece of code reads from its environment. */
export interface NeedKey {
  /** 'STRIPE_SECRET_KEY' */
  name: string;
  /** What it is, in a few words. */
  label: string;
  /** Shown empty in the field: 'sk_test_…' */
  example: string;
  /** Dots in the field and everywhere else. */
  secret: boolean;
  /** The code works without it, only less well. */
  optional?: boolean;
  /** Where the player finds it: an address of this world. */
  where?: string;
}

/** The project that is being connected. Read only: values go in through what a connector returns. */
export interface Site {
  projectId: Id;
  /** 'Larkfield' */
  name: string;
  /** 'https://larkfield-psi.vercel.app' */
  address: string;
  env: Record<string, string>;
  /** Every variable its code reads. */
  names: string[];
  /** Text of a file, by absolute path. */
  file(path: string): string | undefined;
}

/** The account of the player that would be used, and why this one. */
export interface Pick {
  name: string;
  /** Half a sentence: 'your company account, live payments are on'. */
  why: string;
  /** Works, but with a limit the player should know: 'Payments are in test mode until Stripe has checked the company.' */
  limit?: string;
}

/** What was set up at the service for this project, so that it can be taken back. */
export interface Attachment {
  service: string;
  /** Account it belongs to. */
  account: string;
  at: Ms;
  /** Names of the variables it filled. Their values are only in the project's environment. */
  env: string[];
  /** One line of what is there now: 'Pro at $19 a month, test payment went through'. */
  detail: string;
  limit?: string;
  /** The test request did not go through, and why. */
  trouble?: string;
  /** Ids at the service: key, endpoint, database. Never a secret. */
  refs: Record<string, string>;
  /** Typed in by hand: there is nothing to take back at the service. */
  byHand?: boolean;
}

/** A service that can be connected to a project by itself. One small file in the module that owns the service. */
export interface Connector {
  /** 'stripe' */
  id: string;
  name: string;
  /** Key into the brand registry. */
  brand: string;
  /** 'Payments and subscriptions' */
  what: string;
  /** Lower goes first: a database is there before the payments that are written into it. */
  order: number;
  /** Whether a variable with this name is one of this service's. */
  reads(name: string): boolean;
  /** Whether the project uses the service. */
  wanted(site: Site): boolean;
  keys(site: Site): NeedKey[];
  /** Null when what was typed can be right, otherwise what is wrong with it in one sentence. */
  problem(name: string, value: string): string | null;
  account(site: Site): Pick | null;
  /** What the player does when there is no account. One tap; the player's decision, never taken for them. */
  open: {
    text: string;
    label: string;
    run(): Promise<void> | void;
    /** Opens one on the spot with what is known about the player, when they said that v0 does everything. */
    make?(site?: Site): Promise<void>;
  };
  /** Makes what is missing at the service and returns the values. Doing it twice gives the same things, not two of them. */
  attach(
    site: Site,
    earlier?: Attachment
  ): Promise<{ env: Record<string, string>; detail: string; refs: Record<string, string> }>;
  /** The project asks for something else than what was set up: another price, a new address. */
  stale?(site: Site, attachment: Attachment): boolean;
  /** One real request with the values in the environment. Resolves with what to add to the line, rejects with why not. */
  check(site: Site): Promise<string>;
  /**
   * What is still missing before the service works for real visitors too, sent in with what the company has on file.
   * `open` is where the player adds what nobody else can know.
   */
  activate?(site: Site): Promise<{ ok: boolean; text: string; open?: string }>;
  /** Takes the key back at the service. What visitors wrote into it stays. */
  detach(attachment: Attachment, site: Site): Promise<void> | void;
}

export interface Need {
  service: string;
  name: string;
  brand: string;
  what: string;
  keys: NeedKey[];
  /** All required values are there. */
  met: boolean;
  /** Nothing in this world hands this one out: only the player knows the value. */
  own?: boolean;
}
