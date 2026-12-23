import { resultsOf } from '../../race/releases';
import type { LabModel, TestResult } from '@/contracts/race';
import type { Ms } from '@/contracts/common';

/**
 * What a site measured in the tests it runs, by the name of the test. The only source for a model of a lab of this
 * world: a test that is missing there stays missing on the page.
 */
export function measured(model: LabModel, by: string, at: Ms, tests: string[]): Record<string, number> {
  const all = resultsOf(model.capability, by, at, model.id);
  return Object.fromEntries(
    all.filter(({ test }) => tests.includes(test)).map(({ test, score }) => [test, score])
  );
}

export const asResults = (scores: Record<string, number>, by: string, at: Ms): TestResult[] =>
  Object.entries(scores).map(([test, score]) => ({ test, score, by, at }));

export const isoDay = (at: Ms): string => new Date(at).toISOString().slice(0, 10);
