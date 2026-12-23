import { DAY } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { chairOf } from '../inside/lab';
import { indexOf } from './capability';
import { labEntry } from './labs';
import { nameKey } from './names';
import { liveModels, modelById } from './state';
import type { DataCredit } from '@/contracts/mirror';
import type { LabModel, TestResult } from '@/contracts/race';

/** One model in a chart, with the results that exist for it. */
export interface Compared {
  id?: string;
  name: string;
  labId: string;
  results: Pick<TestResult, 'test' | 'score'>[];
  /** A model of the real world, with results somebody really published. */
  real?: boolean;
  /** The chart is about this one too: it stays in when others have to go. */
  must?: boolean;
}

/* Published results of real models. The mirror keeps them; here they only wait to be drawn, so nothing of it is saved. */
let rows = new Map<string, Compared['results']>();
let credit: DataCredit | undefined;

/** Has the published results at hand. Cheap to call: the mirror answers from its cache. */
export async function readRows(): Promise<void> {
  const tests = await mirror.aiBenchmarks().catch(() => null);
  if (!tests) return;
  const names = new Map(
    tests.benchmarks.flatMap(({ id, name, unit }) => (unit === 'percent' ? [[id, name]] : []))
  );
  rows = new Map(
    tests.models.map((model) => [
      nameKey(model.name),
      Object.entries(model.scores).flatMap(([id, { score }]) => {
        const test = names.get(id);
        return test ? [{ test, score: Math.round(score * 10) / 10 }] : [];
      })
    ])
  );
  credit = tests.credit;
}
export const rowsCredit = (): string => credit?.text ?? 'Epoch AI';

/** What was really measured for a model, or claimed by its maker in this world. Never an estimate. */
export function resultsFor(model: LabModel): Compared['results'] {
  if (model.provenance === 'mirrored') return rows.get(nameKey(model.name)) ?? [];
  const maker = labEntry(model.labId)?.name;
  const own = (model.results ?? []).filter(({ by }) => by === maker);
  return (own.length ? own : (model.results ?? [])).map(({ test, score }) => ({ test, score }));
}

export const compared = (model: LabModel): Compared => ({
  id: model.id,
  name: model.name,
  labId: model.labId,
  results: resultsFor(model),
  real: model.provenance === 'mirrored'
});

const FRESH = 120 * DAY;

/**
 * Whom a maker puts next to its new model: the model it replaces, then the strongest rivals of the day. The newest one of
 * the lab the player runs is among them when it is out and of that class, as in every chart a rival draws up.
 */
export function comparedWith(model: LabModel, most = 2): Compared[] {
  const shown = new Set(resultsFor(model).map(({ test }) => test));
  const usable = (other: LabModel): boolean =>
    other.id !== model.id && resultsFor(other).some(({ test }) => shown.has(test));
  const before = model.replaces ? modelById(model.replaces) : undefined;
  const strength = indexOf(model.capability);
  const rivals = liveModels()
    .filter(
      (other) =>
        other.labId !== model.labId && usable(other) && model.releasedAt - other.releasedAt < 2.5 * FRESH
    )
    // A small model stands next to others of its size, not next to the best there is.
    .sort(
      (a, b) =>
        Math.max(0, strength - indexOf(a.capability)) * 1.4 +
        Math.abs(indexOf(a.capability) - strength) -
        (Math.max(0, strength - indexOf(b.capability)) * 1.4 + Math.abs(indexOf(b.capability) - strength))
    )
    .filter(({ labId }) => (labEntry(labId)?.fame ?? 0) >= 0.45);
  const ours = liveModels()
    .filter(
      (other) =>
        other.labId !== model.labId &&
        chairOf(other.labId) &&
        usable(other) &&
        other.releasedAt <= model.releasedAt &&
        model.releasedAt - other.releasedAt < FRESH
    )
    .sort((a, b) => b.releasedAt - a.releasedAt)[0];
  const picked: LabModel[] = ours ? [ours] : [];
  for (const other of rivals)
    if (picked.length < most && !picked.some(({ labId }) => labId === other.labId)) picked.push(other);
  return [...(before && usable(before) ? [before] : []), ...picked].map((other) => ({
    ...compared(other),
    must: other.id === ours?.id
  }));
}
