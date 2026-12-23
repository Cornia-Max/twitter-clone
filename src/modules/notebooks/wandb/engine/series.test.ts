import { describe, expect, it } from 'vitest';
import {
  columnsOf,
  finder,
  matches,
  meanOf,
  metricsOf,
  pointsOf,
  sectionsOf,
  showValue,
  smooth,
  sortRuns
} from './series';
import type { TrackedRun } from '@/contracts/hub';

const run = (id: string, extra: Partial<TrackedRun> = {}): TrackedRun => ({
  id,
  entity: 'me',
  name: id,
  project: 'p',
  config: { lr: 0.1 },
  state: 'finished',
  startedAt: 1000,
  finishedAt: 5000,
  history: [
    { step: 0, at: 1000, values: { loss: 4, 'val/loss': 5 } },
    { step: 10, at: 3000, values: { loss: 2 } },
    { step: 20, at: 5000, values: { loss: 1, acc: 0.5 } }
  ],
  summary: {},
  ...extra
});

describe('smoothing', () => {
  const points = Array.from({ length: 50 }, (_, x) => ({ x, y: x % 2 }));
  it('leaves a constant line alone, whatever the method', () => {
    const flat = points.map(({ x }) => ({ x, y: 3 }));
    for (const how of ['time', 'gaussian', 'average'] as const)
      for (const { y } of smooth(flat, how, 0.8)) expect(y).toBeCloseTo(3, 9);
  });
  it('starts at the first value and calms a noisy line', () => {
    const calm = smooth(points, 'time', 0.99);
    expect(calm[0].y).toBe(points[0].y);
    const wave = (list: { y: number }[]): number =>
      Math.max(...list.slice(20).map(({ y }) => y)) - Math.min(...list.slice(20).map(({ y }) => y));
    expect(wave(calm)).toBeLessThan(wave(points) / 2);
  });
  it('does nothing when it is off', () => {
    expect(smooth(points, 'none', 0.9)).toEqual(points);
    expect(smooth(points, 'time', 0)).toEqual(points);
  });
});

describe('metrics', () => {
  it('finds them, puts them into sections and reads each axis', () => {
    expect(metricsOf([run('a')])).toEqual(['acc', 'loss', 'val/loss']);
    expect(sectionsOf(['acc', 'loss', 'val/loss']).map(({ name }) => name)).toEqual(['Charts', 'val']);
    expect(pointsOf(run('a'), 'loss', 'step').map(({ x }) => x)).toEqual([0, 10, 20]);
    expect(pointsOf(run('a'), 'loss', 'relative').map(({ x }) => x)).toEqual([0, 2, 4]);
    expect(pointsOf(run('a'), 'acc', 'wall')).toEqual([{ x: 5000, y: 0.5 }]);
  });
  it('averages a group, also where a line has no point of its own', () => {
    const mean = meanOf([
      [
        { x: 0, y: 0 },
        { x: 10, y: 10 }
      ],
      [
        { x: 0, y: 2 },
        { x: 5, y: 2 },
        { x: 10, y: 2 }
      ]
    ]);
    expect(mean).toEqual([
      { x: 0, y: 1 },
      { x: 5, y: 3.5 },
      { x: 10, y: 6 }
    ]);
  });
  it('ends a group where only the longer run goes on', () => {
    expect(
      meanOf([
        [{ x: 0, y: 1 }],
        [
          { x: 0, y: 3 },
          { x: 4, y: 7 }
        ]
      ])
    ).toEqual([
      { x: 0, y: 2 },
      { x: 4, y: 7 }
    ]);
  });
});

describe('the runs table', () => {
  const runs = [
    run('b', { config: { lr: 0.01 } }),
    run('a', { config: {} }),
    run('c', { config: { lr: 0.5 } })
  ];
  it('sorts, and keeps runs without a value at the end', () => {
    const names = (desc: boolean): string =>
      sortRuns(runs, { key: 'config.lr', desc }, 0)
        .map(({ id }) => id)
        .join('');
    expect(names(false)).toBe('bca');
    expect(names(true)).toBe('cba');
  });
  it('filters', () => {
    expect(
      runs.filter((item) => matches(item, { key: 'config.lr', op: '>', value: '0.1' }, 0)).map(({ id }) => id)
    ).toEqual(['c']);
    expect(runs.filter((item) => matches(item, { key: 'state', op: '!=', value: 'Finished' }, 0))).toEqual(
      []
    );
    expect(finder('^a')('abc')).toBe(true);
    expect(finder('(')('f(x)')).toBe(true);
  });
  it('has a column for every setting and result', () => {
    expect(columnsOf(runs)).toEqual([
      'created',
      'runtime',
      'group',
      'config.lr',
      'summary.acc',
      'summary.loss',
      'summary.val/loss'
    ]);
  });
  it('writes numbers the way a person wants to read them', () => {
    expect([
      showValue(0.123456789),
      showValue(3e-5),
      showValue(12),
      showValue(null),
      showValue(true)
    ]).toEqual(['0.12346', '3e-5', '12', '-', 'true']);
  });
});
