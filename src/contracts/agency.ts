import type { Actor } from './actors';
import type { Id, Ms } from './common';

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
  }): void;
  /** The one actor behind a name, a domain or an X handle, with real facts about them. */
  meet(nameOrDomain: string): Promise<Actor | null>;
}
