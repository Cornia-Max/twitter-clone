import { DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { nameKey } from './names';
import type { Capability, CapabilityKey } from '@/contracts/common';
import type { AiBenchmarks, AiModelItem, ArenaBoard } from '@/contracts/mirror';

/**
 * One scale for everything that was ever measured: the Epoch Capabilities Index. Each test and each Arena list is laid on
 * it by mean and spread of the models that have both, then grouped by what it asks for.
 */

const TESTS: Partial<Record<CapabilityKey, string[]>> = {
  reasoning: [
    'arc-agi',
    'arc-agi-2',
    'simplebench',
    'critpt-v2',
    'hle',
    'mystery-game-puzzles',
    'apex-agents'
  ],
  coding: [
    'webdev-arena',
    'terminal-bench',
    'swe-bench-verified',
    'weirdml',
    'weirdml-v3',
    'mirrorcode',
    'frontiercode',
    'frontierswe',
    'deepswe'
  ],
  math: [
    'otis-mock-aime-2024-2025',
    'frontiermath-tiers-1-3-v2-private',
    'frontiermath-tier-4-v2-private',
    'proofbench'
  ],
  knowledge: ['gpqa-diamond', 'simpleqa-verified', 'hle']
};

export type ArenaCategory = 'overall' | 'coding' | 'math' | 'creative_writing' | 'non_english';
const LISTS: Partial<Record<CapabilityKey, ArenaCategory>> = {
  chat: 'overall',
  coding: 'coding',
  math: 'math',
  writing: 'creative_writing',
  multilingual: 'non_english'
};
export const CAPABILITY_KEYS: CapabilityKey[] = [
  'reasoning',
  'coding',
  'math',
  'knowledge',
  'writing',
  'chat',
  'safety',
  'multilingual'
];

/** Where the index sits in the middle of our 0..100 scale, and how wide that scale is. */
const MIDDLE = 134;
const WIDTH = 21;
export const toScale = (index: number): number =>
  Math.round(1000 / (1 + Math.exp(-(index - MIDDLE) / WIDTH))) / 10;
export const toIndex = (score: number): number => {
  const share = clamp(score, 0.5, 99.5) / 100;
  return MIDDLE + WIDTH * Math.log(share / (1 - share));
};

/** All-round strength of a model on the index scale. */
export const indexOf = ({ reasoning, coding, math, knowledge }: Capability): number =>
  toIndex(reasoning * 0.35 + coding * 0.3 + math * 0.15 + knowledge * 0.2);

/** Moves a whole vector by so many points of the index. `by` can bend single skills. */
export const shifted = (
  from: Capability,
  points: number,
  by: Partial<Record<CapabilityKey, number>> = {}
): Capability =>
  Object.fromEntries(
    CAPABILITY_KEYS.map((key) => [key, toScale(toIndex(from[key]) + points + (by[key] ?? 0))])
  ) as unknown as Capability;

const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = (values: number[], middle: number): number =>
  Math.sqrt(mean(values.map((value) => (value - middle) ** 2)));
const logit = (percent: number): number => {
  const share = clamp(percent, 0.5, 99.5) / 100;
  return Math.log(share / (1 - share));
};

type Scale = (raw: number) => number;
/** The straight line that gives `values` the mean and spread of the index among the same models. */
function scaleOf(pairs: { raw: number; index: number }[]): Scale | null {
  if (pairs.length < 8) return null;
  const middle = mean(pairs.map((p) => p.raw));
  const width = spread(
    pairs.map((p) => p.raw),
    middle
  );
  const indexMiddle = mean(pairs.map((p) => p.index));
  const indexWidth = spread(
    pairs.map((p) => p.index),
    indexMiddle
  );
  return width ? (raw) => indexMiddle + ((raw - middle) / width) * indexWidth : null;
}

/** How a public test answers to the index, so that a model nobody could measure gets the score its strength implies. */
export interface TestCurve {
  id: string;
  name: string;
  slope: number;
  base: number;
}
export const scoreOn = ({ slope, base }: TestCurve, index: number): number =>
  Math.round(1000 / (1 + Math.exp(-(base + slope * index)))) / 10;

export function testCurves({ benchmarks, models }: AiBenchmarks): TestCurve[] {
  return benchmarks
    .filter((test) => test.unit === 'percent' && test.about)
    .flatMap(({ id, name }) => {
      const points = models.flatMap((model) =>
        model.index && model.scores[id] ? [{ x: model.index.score, y: logit(model.scores[id].score) }] : []
      );
      if (points.length < 20) return [];
      const x = mean(points.map((p) => p.x));
      const y = mean(points.map((p) => p.y));
      const slope =
        mean(points.map((p) => (p.x - x) * (p.y - y))) / (mean(points.map((p) => (p.x - x) ** 2)) || 1);
      return slope > 0 ? [{ id, name, slope, base: y - slope * x }] : [];
    });
}

/** Solves the small systems of a least-squares fit. */
function solve(matrix: number[][], right: number[]): number[] {
  const rows = matrix.map((row, i) => [...row, right[i]]);
  const size = rows.length;
  for (let i = 0; i < size; i++) {
    const pivot = rows
      .slice(i)
      .reduce((best, row, k) => (Math.abs(row[i]) > Math.abs(rows[best][i]) ? k + i : best), i);
    [rows[i], rows[pivot]] = [rows[pivot], rows[i]];
    if (Math.abs(rows[i][i]) < 1e-9) return Array<number>(size).fill(0);
    for (let k = 0; k < size; k++) {
      if (k === i) continue;
      const factor = rows[k][i] / rows[i][i];
      for (let j = i; j <= size; j++) rows[k][j] -= factor * rows[i][j];
    }
  }
  return rows.map((row, i) => row[size] / row[i]);
}

const features = (model: AiModelItem, now: number): number[] => [
  1,
  (now - model.createdAt) / (30 * DAY),
  Math.log(Math.max(0.02, model.outputPerMUsd)),
  model.openWeights ? 1 : 0
];

export interface Estimate {
  capability: Capability;
  /** Rests on published results, not on age and price. */
  measured: boolean;
}

/**
 * What every listed model can do. Measured ones from their results; a variant ('… Pro') from the model it is a variant of;
 * the rest from what age, price and openness say about the measured ones, corrected by how its vendor usually does.
 */
export function estimateAll(
  models: AiModelItem[],
  tests: AiBenchmarks | null,
  lists: Partial<Record<ArenaCategory, ArenaBoard | null>>
): Record<string, Estimate> {
  const results = new Map((tests?.models ?? []).map((model) => [nameKey(model.name), model]));
  const ratings = Object.fromEntries(
    Object.entries(lists).map(([category, board]) => {
      const best = new Map<string, number>();
      for (const row of board?.rows ?? []) {
        const key = nameKey(row.name);
        best.set(key, Math.max(best.get(key) ?? 0, row.rating));
      }
      return [category, best];
    })
  ) as Partial<Record<ArenaCategory, Map<string, number>>>;

  const testScales = new Map<string, Scale | null>();
  for (const { id, unit } of tests?.benchmarks ?? []) {
    const raw = unit === 'percent' ? logit : (value: number): number => value;
    const scale = scaleOf(
      (tests?.models ?? []).flatMap((model) =>
        model.index && model.scores[id]
          ? [{ raw: raw(model.scores[id].score), index: model.index.score }]
          : []
      )
    );
    testScales.set(id, scale && ((value): number => scale(raw(value))));
  }
  const listScales = new Map(
    Object.entries(ratings).map(([category, rated]) => [
      category,
      scaleOf(
        [...(rated ?? [])].flatMap(([key, raw]) => {
          const index = results.get(key)?.index?.score;
          return index ? [{ raw, index }] : [];
        })
      )
    ])
  );

  const found: Record<string, Estimate> = {};
  const indices = new Map<string, number>();
  for (const { id, name } of models) {
    const key = nameKey(name);
    const result = results.get(key);
    const evidence: Partial<Record<CapabilityKey, number[]>> = {};
    for (const skill of CAPABILITY_KEYS) {
      const seen = (TESTS[skill] ?? []).flatMap((test) => {
        const score = result?.scores[test]?.score;
        const scale = testScales.get(test);
        return score !== undefined && scale ? [scale(score)] : [];
      });
      const list = LISTS[skill];
      const rating = list && ratings[list]?.get(key);
      const scale = list && listScales.get(list);
      if (rating && scale) seen.push(scale(rating));
      if (seen.length) evidence[skill] = seen;
    }
    const all = Object.values(evidence).flat();
    if (!all.length && !result?.index) continue;
    const centre = result?.index?.score ?? mean(all);
    indices.set(id, centre);
    found[id] = { measured: true, capability: vectorOf(centre, evidence) };
  }

  const known = models.filter((model) => found[model.id]);
  const now = Math.max(...models.map((model) => model.createdAt), 0);
  const weights = known.length >= 12 ? fit(known, indices, now) : null;
  const residuals = new Map<string, number[]>();
  if (weights)
    for (const model of known) {
      const off = (indices.get(model.id) ?? 0) - dot(weights, features(model, now));
      residuals.set(model.vendor, [...(residuals.get(model.vendor) ?? []), off]);
    }
  for (const model of models) {
    if (found[model.id]) continue;
    const parent = known
      .filter((other) => model.name.startsWith(`${other.name} `))
      .sort((a, b) => b.name.length - a.name.length)[0];
    if (parent) {
      const dearer = model.outputPerMUsd > parent.outputPerMUsd * 1.2;
      const cheaper = model.outputPerMUsd < parent.outputPerMUsd * 0.8;
      const capability = shifted(found[parent.id].capability, dearer ? 1.5 : cheaper ? -3 : 0);
      found[model.id] = { measured: false, capability };
      continue;
    }
    const usual = residuals.get(model.vendor);
    const guess = weights
      ? dot(weights, features(model, now)) + (usual ? (mean(usual) * usual.length) / (usual.length + 3) : -6)
      : MIDDLE;
    found[model.id] = { measured: false, capability: vectorOf(clamp(guess, 90, 172), {}) };
  }
  return found;
}

const dot = (a: number[], b: number[]): number => a.reduce((sum, value, i) => sum + value * b[i], 0);

function fit(models: AiModelItem[], indices: Map<string, number>, now: number): number[] {
  const rows = models.map((model) => features(model, now));
  const size = rows[0].length;
  const matrix = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (__, j) =>
      rows.reduce((sum, row) => sum + row[i] * row[j], i === j ? 0.5 : 0)
    )
  );
  return solve(
    matrix,
    Array.from({ length: size }, (_, i) =>
      rows.reduce((sum, row, k) => sum + row[i] * (indices.get(models[k].id) ?? 0), 0)
    )
  );
}

/** Single results are noisy, so the all-round index counts as much as one and a half of them. */
function vectorOf(centre: number, evidence: Partial<Record<CapabilityKey, number[]>>): Capability {
  const of = (key: CapabilityKey): number => {
    const seen = evidence[key] ?? [];
    return toScale((seen.reduce((sum, value) => sum + value, 0) + centre * 1.5) / (seen.length + 1.5));
  };
  return {
    reasoning: of('reasoning'),
    coding: of('coding'),
    math: of('math'),
    knowledge: of('knowledge'),
    writing: of('writing'),
    chat: of('chat'),
    // Nobody publishes a comparable number for it. Everyone gets the same middle, moved a little by how they talk.
    safety: Math.round(50 + of('chat') * 0.2),
    multilingual: of('multilingual')
  };
}
