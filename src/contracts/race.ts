import type { Capability, Id, Ms, Provenance } from './common';

export interface Lab {
  id: Id;
  /** Brand key when there is one: 'anthropic', 'openai', 'google'... The player's own company is 'player'. */
  brand: string;
  name: string;
  xHandle?: string;
  /** Public chat product, e.g. 'claude.ai'. */
  chatHost?: string;
  /** 0..1 how fast they are moving right now. */
  momentum: number;
}

/** On what terms weights are given away. 'own': the maker's conditions, 'research': no business with it. */
export type OpenLicense = 'apache-2.0' | 'mit' | 'own' | 'research';

export interface LabModel {
  id: string;
  labId: Id;
  name: string;
  releasedAt: Ms;
  capability: Capability;
  contextLength: number;
  inputPerMUsd: number;
  outputPerMUsd: number;
  openWeights: boolean;
  /** On what terms, where its maker opened the weights in this world. */
  license?: OpenLicense;
  params?: number;
  /** Its maker never said how large it is: `params` was made up in this world when the weights were given away. */
  sizeInvented?: true;
  blurb: string;
  /** 'mirrored' for models that exist in reality, 'simulated' for releases that happen only in this world. */
  provenance: Provenance;
  /** Player models point at their artifact and endpoint. */
  artifactId?: Id;
  /** Results on well-known tests, with who measured them. Only for models that exist in this world alone. */
  results?: TestResult[];
  /** The model it takes the place of in its maker's line-up. */
  replaces?: string;
  /** Switched off by its maker. It still counts in history, nobody can call it any more. */
  retiredAt?: Ms;
  /** Something its maker changed in this world only: a price, the end of a real model. */
  changedAt?: Ms;
}

/** Percent of a public test. `by` is the maker for its own claims, else the organisation that checked them. */
export interface TestResult {
  test: string;
  score: number;
  by: string;
  at: Ms;
}

/** Who is ahead. Keeps moving whether or not the player does anything. */
export interface RaceService {
  labs(): Lab[];
  models(): LabModel[];
  model(id: string): LabModel | undefined;
  /** 0..1 how much the world cares about its release: who made it, and how far it moves the front or its own maker. */
  importance(model: LabModel): number;
  /** Arena-style ranking, best first. */
  leaderboard(
    category?: 'overall' | 'coding' | 'math' | 'writing'
  ): { model: LabModel; elo: number; votes: number; rank: number }[];
}
