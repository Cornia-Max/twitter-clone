import type { Actor } from './actors';
import type { Id, Ms } from './common';

/** How fast the world moves by itself, and what that costs. */
export interface WorldPace {
  /** When somebody next gets the chance to do something. Null while nothing can happen (no key, no budget). */
  nextAt: Ms | null;
  /** Current distance between two such moments. */
  everyMs: Ms;
  /** Why it is as slow or as fast as it is, for people. */
  because: string;
  /** People and organisations who have heard something and have not made up their mind. */
  waiting: number;
  /** Real money, today. */
  spentUsd: number;
  /** The most the world may spend on living by itself today. */
  shareUsd: number;
  /** Average over the last hours in which it was awake. */
  usdPerHour: number;
}

/** The free will of the world: everyone acts by themselves, with what they really can do (src/world/powers.ts). */
export interface AgencyService {
  /**
   * Something happened that these people or organisations would care about. Each decides for itself, in its own time,
   * whether to do anything. Most do nothing.
   */
  stir(input: {
    actorIds: Id[];
    /** What happened, factual, with names and numbers. */
    about: string;
    /** They notice within this time. Default: some hours. */
    within?: Ms;
    /** The headline this is about, so that what they do can be followed back to it. */
    because?: Id;
    /** Their own wages or job hang on it: they think about it before anything they only read about. */
    pressing?: boolean;
  }): void;
  /** It turned out that something never happened: whoever has heard of it and not acted yet does not act on it any more. */
  forget?(isAboutIt: (heard: string) => boolean): void;
  /** The one actor behind a name, a domain or an X handle, with real facts about them. */
  meet(nameOrDomain: string): Promise<Actor | null>;
  /**
   * What is really known about an organisation: what it is, its real posts and news of the last days, and what it did in
   * this world. Lines for a prompt; '' for people and unknown ones. Cached for hours.
   */
  dossier(actorId: Id): Promise<string>;
  pace(): WorldPace;
}
