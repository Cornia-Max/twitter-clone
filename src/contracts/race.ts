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
  params?: number;
  blurb: string;
  /** 'mirrored' for models that exist in reality, 'simulated' for releases that happen only in this world. */
  provenance: Provenance;
  /** Player models point at their artifact and endpoint. */
  artifactId?: Id;
}

/** Who is ahead. Keeps moving whether or not the player does anything. */
export interface RaceService {
  labs(): Lab[];
  models(): LabModel[];
  model(id: string): LabModel | undefined;
  /** Arena-style ranking, best first. */
  leaderboard(
    category?: 'overall' | 'coding' | 'math' | 'writing'
  ): { model: LabModel; elo: number; votes: number; rank: number }[];
  /** Best score a serious buyer could get elsewhere at or below this price; decides demand for the player's API. */
  bestAt(maxOutputPerMUsd: number): LabModel | undefined;
}
