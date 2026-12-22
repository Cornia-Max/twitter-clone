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
}

export interface PressService {
  articles(): SimArticle[];
  article(url: string): SimArticle | undefined;
}
