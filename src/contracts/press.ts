import type { Id, Ms, Provenance } from './common';

/** An article that exists only in this world (written up from a headline). Real news is mirrored and never stored here. */
export interface SimArticle {
  id: Id;
  /** Address it is served at inside the simulated Chrome. */
  url: string;
  outlet: string;
  outletDomain: string;
  title: string;
  dek: string;
  byline: string;
  publishedAt: Ms;
  /** Markdown */
  body: string;
  heroUrl?: string;
  headlineId?: Id;
  tags: string[];
  provenance: Provenance;
  /** Who wrote it: reachable at `handles.email`. */
  authorId?: Id;
  /** The outlet as somebody who acts in the world. */
  outletId?: Id;
  /** How much it matters, 0..1: that of the headline behind it. */
  importance?: number;
  corrections?: { at: Ms; text: string }[];
  /** What was added when the story went on, newest last. */
  updates?: { at: Ms; text: string }[];
}

export interface PressService {
  articles(): SimArticle[];
  article(url: string): SimArticle | undefined;
  /** A newsroom writes about an event it has looked into itself. `outletActorId`: the paper, or one of its reporters. */
  cover?(input: { outletActorId: Id; headlineId: Id; angle: string; at: Ms }): void;
  /** These events never happened: whoever is still writing about one of them stops. */
  drop?(headlineIds: Id[]): void;
}

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** An article got a correction or an update. */
    'press.changed': { article: SimArticle; what: 'correction' | 'update'; text: string };
  }
}
