import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { takeOffSite } from './artificial-analysis';
import { estimateAll, indexOf, testCurves } from './capability';
import { ratingLine, votesPerDay } from './elo';
import { labOfModelId } from './labs';
import { bornAt, isSideline, nameKey } from './names';
import { race } from './state';
import type { AiBenchmarks, AiModelItem, ArenaBoard } from '@/contracts/mirror';
import type { LabModel } from '@/contracts/race';
import type { Ms } from '@/contracts/common';
import type { Rated } from './state';

const FRESH_FOR = 6 * HOUR;
const RETRY = 10 * MINUTE;

export const isListed = ({ id, name, outputPerMUsd, modalities }: AiModelItem): boolean =>
  Boolean(labOfModelId(id)) &&
  !isSideline(id, name) &&
  outputPerMUsd > 0 &&
  (modalities.length === 0 || modalities.includes('text'));

/** The published lists name a model once per thinking setting. The best one stands for it. */
export function ratingsById(board: ArenaBoard | null, models: Pick<LabModel, 'id' | 'name'>[]): Rated[] {
  const byName = new Map(models.map((model) => [nameKey(model.name), model.id]));
  const best = new Map<string, Rated>();
  for (const { name, rating, low, high, votes } of board?.rows ?? []) {
    const id = byName.get(nameKey(name));
    if (id && rating > (best.get(id)?.rating ?? 0)) best.set(id, { id, rating, low, high, votes });
  }
  return [...best.values()];
}

export function toLabModels(
  items: AiModelItem[],
  tests: AiBenchmarks | null,
  lists: Parameters<typeof estimateAll>[2]
): { models: LabModel[]; measured: Record<string, true> } {
  const listed = items
    .filter(isListed)
    .map((item) => ({ ...item, createdAt: bornAt(item.name, item.createdAt) }));
  const estimates = estimateAll(listed, tests, lists);
  return {
    measured: Object.fromEntries(
      listed.filter(({ id }) => estimates[id].measured).map(({ id }) => [id, true as const])
    ),
    models: listed.map((item) => ({
      id: item.id,
      labId: labOfModelId(item.id)?.id ?? item.vendor,
      name: item.name,
      releasedAt: item.createdAt,
      capability: estimates[item.id].capability,
      contextLength: item.contextLength,
      inputPerMUsd: item.inputPerMUsd,
      outputPerMUsd: item.outputPerMUsd,
      openWeights: Boolean(item.openWeights),
      blurb: item.description.slice(0, 280),
      provenance: 'mirrored'
    }))
  };
}

let looking: Promise<void> | undefined;
let failedAt: Ms = 0;

async function look(): Promise<void> {
  const [items, tests, overall, coding, math, creative, others] = await Promise.all([
    mirror.aiModels(),
    mirror.aiBenchmarks(),
    mirror.arena('text'),
    mirror.arena('text', 'coding'),
    mirror.arena('text', 'math'),
    mirror.arena('text', 'creative_writing'),
    mirror.arena('text', 'non_english')
  ]);
  if (!items.length) {
    failedAt = clock.now();
    return;
  }
  // A source that is down for a moment must not wipe out what it said before.
  if (!tests && race.get().curves.length) {
    failedAt = clock.now();
    return;
  }
  const { models, measured } = toLabModels(items, tests, {
    overall,
    coding,
    math,
    creative_writing: creative,
    non_english: others
  });
  const known = new Set(race.get().real.map((model) => model.id));
  const first = !race.get().realAt;
  const now = clock.now();
  const names = new Set(models.map((model) => nameKey(model.name)));
  // Reality has the last word: a release imagined here gives way to the real model of the same name.
  const overtaken = race.get().sims.filter((model) => names.has(nameKey(model.name)));
  const released = new Map(models.map((model) => [nameKey(model.name), model.releasedAt]));
  race.set((s) => {
    // Models that left the list stay in history, but nobody sells them any more.
    const gone = s.real
      .filter((model) => !models.some((other) => other.id === model.id))
      .map((model) => ({ ...model, retiredAt: model.retiredAt ?? now }));
    s.real = [...models, ...gone];
    s.measured = measured;
    s.realAt = now;
    s.startedAt ||= now;
    s.sims = s.sims.filter((model) => !names.has(nameKey(model.name)));
    if (tests) s.curves = testCurves(tests);
    if (overall)
      s.arena = {
        points: ratingsById(overall, models),
        perDay: Math.round(votesPerDay(overall, (name) => released.get(nameKey(name)))),
        credit: overall.credit
      };
    s.arenaLists = {
      coding: coding ? ratingsById(coding, models) : s.arenaLists.coding,
      math: math ? ratingsById(math, models) : s.arenaLists.math,
      writing: creative ? ratingsById(creative, models) : s.arenaLists.writing
    };
  });
  for (const { id } of overtaken) takeOffSite(id);
  if (first) return;
  for (const model of models)
    if (!known.has(model.id) && model.releasedAt > now - 10 * DAY) bus.emit('race.release', model);
}

/** Looks at the real models when what is known is old. Cheap to call: the mirror keeps its answers. */
export function lookAtReality(force = false): Promise<void> {
  const now = clock.now();
  if (!force && (now - race.get().realAt < FRESH_FOR || now - failedAt < RETRY)) return Promise.resolve();
  looking ??= look().finally(() => (looking = undefined));
  return looking;
}

/** Arena points a model of this strength would settle at. */
export function arenaStrength(capabilityIndex: number, category?: 'coding' | 'math' | 'writing'): number {
  const { arena, arenaLists, real } = race.get();
  const byId = new Map(real.map((model) => [model.id, model]));
  const points = (category && arenaLists[category]?.length ? arenaLists[category] : arena.points).flatMap(
    ({ id, rating }) => {
      const model = byId.get(id);
      return model ? [{ index: indexOf(model.capability), rating }] : [];
    }
  );
  return ratingLine(points)(capabilityIndex);
}
