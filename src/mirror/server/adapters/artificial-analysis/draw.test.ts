import { describe, expect, it } from 'vitest';
import type { Props } from '../flight';
import { cellOf } from './cells';
import { evaluationParts } from './charts';
import { barsOf, stepBack } from './draw';
import type { Entry } from './sources';

const entry = (model: string, record: Props): Entry => ({
  id: model,
  model,
  name: model,
  fullName: model,
  logos: [],
  color: '#cc785c',
  lab: 'Heron Labs',
  record
});

describe('barsOf', () => {
  const sum = {
    value: 'total',
    label: 'dollars',
    order: 'shortest first',
    parts: [
      { label: 'input', value: 'input', tone: 0 },
      { label: 'answer', value: 'answer', tone: 1 }
    ]
  } as const;

  it('leaves out models without a number, and keeps the order of the chart', () => {
    const list = [entry('b', { total: 9 }), entry('none', { total: null }), entry('a', { total: 4 })];
    const bars = barsOf(list, { ...sum, parts: undefined });
    expect(bars.map(({ model, label }) => [model, label])).toEqual([
      ['a', '$4.00'],
      ['b', '$9.00']
    ]);
  });

  it('draws no parts that do not add up', () => {
    const whole = entry('whole', { total: 4, input: 1, answer: 3 });
    const broken = entry('broken', { total: 9, input: 1, answer: 3 });
    const bars = barsOf([whole, broken], { ...sum, parts: [...sum.parts] });
    expect(bars.map(({ model }) => model)).toEqual(['whole']);
    expect(bars[0].parts!.map(({ label }) => label)).toEqual(['$1.00', '$3.00']);
  });
});

describe('stepBack', () => {
  const entries = [entry('own', { score: 3 }), entry('other', { score: 2 })];
  const bars = barsOf(entries, { value: 'score', label: 'whole', order: 'highest first' });

  it('fades every model but the one the page is about', () => {
    expect(stepBack(bars, entries, ['own']).map(({ model, faded }) => [model, faded])).toEqual([
      ['own', false],
      ['other', true]
    ]);
  });

  it('changes nothing on a page about all of them', () => {
    expect(stepBack(bars, entries, undefined)).toEqual(bars);
    expect(stepBack(bars, entries, [])).toEqual(bars);
  });
});

describe('evaluationParts', () => {
  const sentence = 'The index incorporates 3 evaluations: AA-Report v1.1, Deep-Dive 2, and Long Haul';

  it('names each part as the page describes them, the first one on top', () => {
    const parts = evaluationParts(sentence, ['aa-report', 'deep-dive-2', 'long-haul']);
    expect(parts.map(({ label }) => label)).toEqual(['Long Haul', 'Deep-Dive 2', 'AA-Report v1.1']);
    expect(parts.map(({ value }) => value)).toEqual(
      [2, 1, 0].map((i) => `intelligenceIndexCostPerTask.evaluations.${i}.weightedCostPerTask`)
    );
  });

  it('has none when the words and the data are about different things', () => {
    expect(evaluationParts(sentence, ['aa-report', 'long-haul', 'deep-dive-2'])).toEqual([]);
    expect(evaluationParts(sentence, ['aa-report', 'deep-dive-2'])).toEqual([]);
    expect(evaluationParts('', [])).toEqual([]);
  });
});

describe('cellOf', () => {
  it('finds the score of a benchmark, and the range it lies in', () => {
    const cell = cellOf('/evaluations/gdpval-aa', 'GDPval-AA')!;
    const list = [entry('a', { gdpval: 1532.4, gdpvalInterval: { lower: 1519.6, upper: 1545.2 } })];
    const [{ label, note }] = barsOf(list, { ...cell, order: 'highest first' });
    expect([label, note]).toEqual(['1532', '95% CI 1520 to 1545']);
  });

  it('finds the score of an index, where the site hatches no bars', () => {
    const cell = cellOf('/indexes/legal-work', 'Legal Work Index')!;
    const [{ label }] = barsOf([entry('a', { capabilities: { legalWork: 71.6 } })], {
      ...cell,
      order: 'highest first'
    });
    expect([label, cell.unmarked]).toEqual(['72', true]);
  });

  it('knows nothing about others', () => {
    expect(cellOf('/evaluations/constructor', '')).toBeUndefined();
    expect(cellOf('/models/heron-5', '')).toBeUndefined();
  });
});
