import { indexOf } from './capability';
import { leaderboard } from './board';
import { LABS } from './labs';
import { importanceOf } from './releases';
import { clock, DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { said, unsaid } from './said';
import { allModels, liveModels, modelById } from './state';
import type { Lab, RaceService } from '@/contracts/race';

/** How fast a lab is moving: how much it shipped lately, and how close it is to the front. */
export function momentumOf(labId: string): number {
  const now = clock.now();
  const models = liveModels();
  const own = models.filter((model) => model.labId === labId);
  if (!own.length) return 0;
  const front = Math.max(...models.map((model) => indexOf(model.capability)));
  const best = Math.max(...own.map((model) => indexOf(model.capability)));
  const shipped = own.filter((model) => model.releasedAt > now - 90 * DAY).length;
  return Math.round(clamp(0.7 - (front - best) * 0.025 + Math.min(4, shipped) * 0.075, 0.05, 1) * 100) / 100;
}

const labs = (): Lab[] =>
  LABS.filter(({ id }) => allModels().some((model) => model.labId === id)).map(
    ({ id, brand, name, xHandle, chatHost }) => ({
      id,
      brand,
      name,
      xHandle,
      chatHost,
      momentum: momentumOf(id)
    })
  );

export const raceService: RaceService = {
  labs,
  models: allModels,
  model: modelById,
  said,
  unsaid,
  importance: (model) => importanceOf(model, liveModels()),
  leaderboard: (category) =>
    leaderboard(category).map(({ model, elo, votes, rank }) => ({ model, elo, votes, rank }))
};
