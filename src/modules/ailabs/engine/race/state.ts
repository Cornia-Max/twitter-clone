import { createSlice } from '@/kernel/slice';
import type { Capability, Id, Ms } from '@/contracts/common';
import type { DataCredit } from '@/contracts/mirror';
import type { LabModel, OpenLicense, TestResult } from '@/contracts/race';
import type { TestCurve } from './capability';

/** What its maker, or somebody who tested it, changed about a model in this world. */
export interface Change {
  inputPerMUsd?: number;
  outputPerMUsd?: number;
  retiredAt?: Ms;
  openWeights?: true;
  license?: OpenLicense;
  params?: number;
  at: Ms;
}

/** One line of a published rating list. */
export interface Rated {
  id: string;
  rating: number;
  low: number;
  high: number;
  votes: number;
}

interface RaceState {
  /** Models that exist in reality, with what their results say they can do. */
  real: LabModel[];
  measured: Record<string, true>;
  /** When reality was last looked at, and when that first happened. */
  realAt: Ms;
  startedAt: Ms;
  sims: LabModel[];
  changes: Record<string, Change>;
  /** How often a lab kept its next model back. */
  attempts: Record<Id, number>;
  curves: TestCurve[];
  /** Rating points and votes a day on the Arena list, to place models there that only this world has. */
  arena: { points: Rated[]; perDay: number; credit: DataCredit | null };
  arenaLists: Partial<Record<'coding' | 'math' | 'writing', Rated[]>>;
  /** Personal impressions of people who tried a model, newest first. */
  tried: { modelId: string; actorId: Id; at: Ms }[];
}

export const race = createSlice<RaceState>(
  'ailabs_race',
  () => ({
    real: [],
    measured: {},
    realAt: 0,
    startedAt: 0,
    sims: [],
    changes: {},
    attempts: {},
    curves: [],
    arena: { points: [], perDay: 400, credit: null },
    arenaLists: {},
    tried: []
  }),
  {
    compact: (s) => ({
      ...s,
      sims: s.sims.slice(-160),
      tried: s.tried.slice(0, 200)
    })
  }
);

let merged:
  { real: LabModel[]; sims: LabModel[]; changes: Record<string, Change>; all: LabModel[] } | undefined;
/** Every model of the world, newest first. */
export function allModels(): LabModel[] {
  const { real, sims, changes } = race.get();
  if (merged?.real === real && merged.sims === sims && merged.changes === changes) return merged.all;
  const all = [...sims, ...real]
    .map((model) => {
      const change = changes[model.id];
      return change
        ? {
            ...model,
            inputPerMUsd: change.inputPerMUsd ?? model.inputPerMUsd,
            outputPerMUsd: change.outputPerMUsd ?? model.outputPerMUsd,
            retiredAt: change.retiredAt ?? model.retiredAt,
            openWeights: change.openWeights ?? model.openWeights,
            license: change.license ?? model.license,
            params: change.params ?? model.params,
            ...(change.params !== undefined && !model.params && { sizeInvented: true as const }),
            changedAt: change.at
          }
        : model;
    })
    .sort((a, b) => b.releasedAt - a.releasedAt);
  merged = { real, sims, changes, all };
  return all;
}

export const modelById = (id: string): LabModel | undefined => allModels().find((model) => model.id === id);
export const liveModels = (): LabModel[] => allModels().filter((model) => !model.retiredAt);

export const addResults = (id: string, results: TestResult[]): void =>
  race.set((s) => {
    s.sims = s.sims.map((model) =>
      model.id === id ? { ...model, results: [...(model.results ?? []), ...results].slice(-16) } : model
    );
  });

export const changeModel = (id: string, change: Change): void =>
  race.set((s) => {
    s.changes = { ...s.changes, [id]: { ...s.changes[id], ...change } };
  });

/** Everything a vector says, for prompts: 'reasoning 81, coding 84, …'. */
export const inWords = (capability: Capability): string =>
  Object.entries(capability)
    .map(([key, value]) => `${key} ${Math.round(value)}`)
    .join(', ');
