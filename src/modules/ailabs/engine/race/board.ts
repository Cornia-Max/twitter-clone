import { clock, DAY } from '@/kernel/clock';
import { indexOf } from './capability';
import { measured, votesAfter } from './elo';
import { arenaStrength } from './reality';
import { tests } from '../tests/state';
import { allModels, race } from './state';
import type { LabModel, RaceService } from '@/contracts/race';
import type { Ms } from '@/contracts/common';

type Category = NonNullable<Parameters<RaceService['leaderboard']>[0]>;
export interface Placed {
  model: LabModel;
  elo: number;
  low: number;
  high: number;
  votes: number;
  rank: number;
}

/** How the simulated public has voted on a model that only exists in this world. Same moment, same answer. */
export function placeOf(
  model: LabModel,
  category: Category = 'overall',
  now: Ms = clock.now()
): Omit<Placed, 'rank'> {
  const { arena } = race.get();
  const share = category === 'overall' ? 1 : category === 'coding' ? 0.3 : 0.12;
  const votes = votesAfter((now - model.releasedAt) / DAY, arena.perDay * share);
  const { capability } = model;
  // People vote for how an answer reads as much as for what the model can do.
  const index =
    category === 'overall'
      ? indexOf(capability) * 0.5 + indexOf(all(capability.chat)) * 0.5
      : indexOf(
          all(
            category === 'coding'
              ? capability.coding
              : category === 'math'
                ? capability.math
                : capability.writing
          )
        );
  const strength = arenaStrength(index, category === 'overall' ? undefined : category);
  const { rating, low, high } = measured(strength, votes, `${model.id}:${category}`);
  return { model, elo: rating, low, high, votes };
}
const all = (value: number): LabModel['capability'] => ({
  reasoning: value,
  coding: value,
  math: value,
  knowledge: value,
  writing: value,
  chat: value,
  safety: value,
  multilingual: value
});

/** Fewer votes than this and a model is not listed yet, as on the real list. */
export const ENOUGH_VOTES = 600;

/** Arena puts a model on its list some time after its release: votes have to come in first. */
export const onArena = ({ id, unmeasured }: LabModel): boolean => {
  if (unmeasured) return false;
  const { due, found } = tests.get();
  return due[id]?.arena === undefined || !!found[id]?.arena;
};

/** Published ratings untouched, plus the models of this world with votes of their own. */
export function leaderboard(category: Category = 'overall'): Placed[] {
  const { arena, arenaLists, sims } = race.get();
  const published = category === 'overall' ? arena.points : (arenaLists[category] ?? []);
  const byId = new Map(allModels().map((model) => [model.id, model]));
  return [
    ...published.flatMap(({ id, rating, low, high, votes }) => {
      const model = byId.get(id);
      return model ? [{ model, elo: rating, low, high, votes }] : [];
    }),
    ...sims
      .filter(onArena)
      .map((model) => placeOf(byId.get(model.id) ?? model, category))
      .filter(({ votes }) => votes >= ENOUGH_VOTES * (category === 'overall' ? 1 : 0.3))
  ]
    .sort((a, b) => b.elo - a.elo)
    .map((entry, i) => ({ ...entry, rank: i + 1 }));
}
