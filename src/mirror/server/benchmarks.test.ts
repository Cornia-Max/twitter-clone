import { describe, expect, it } from 'vitest';
import { benchmarksFromEpoch, boardFromArena, csvRows } from './benchmarks';

const NOW = Date.parse('2026-12-22');
const names = Array.from({ length: 9 }, (_, i) => `Model ${i + 1}`);
const files = {
  'model_metadata.csv': [
    'model_version,model_group,date,display_name,organization,country,accessibility,training_compute_flop',
    ',,,,,,,',
    ...names.flatMap((name, i) => [
      `m-${i}_low,${name},2026-0${i + 1}-02,${name} (low),"Lab A,Lab B",France,API access,`,
      `m-${i}_max,${name},2026-0${i + 1}-01,${name} (max),"Lab A,Lab B",France,${i ? 'API access' : 'Open weights (unrestricted)'},1e+26`
    ]),
    'old_low,Old one,2022-01-01,Old one,Lab C,Japan,API access,'
  ].join('\n'),
  'epoch_capabilities_index/eci_scores.csv':
    'Model,Display name,eci,eci_ci_low,eci_ci_high\nModel 1,Model 1,161.26,158,164.04\nGhost,Ghost,1,1,1',
  'benchmark_metadata.csv': [
    'benchmark,in_eci,source_file,score_column,scale,superseded_by',
    'GPQA diamond,True,gpqa.csv,Best,1.0,',
    'Rare,True,rare.csv,Best,1.0,',
    'Replaced,True,gpqa.csv,Best,1.0,Something newer',
    'Points of a hundred,True,hundred.csv,Best,0.01,',
    'WebDev Arena,False,,,1.0,',
    'Missing,True,missing.csv,Best,1.0,'
  ].join('\n'),
  'gpqa.csv': `Model version,Best,Notes\n${names
    .map((_, i) => `m-${i}_low,0.${50 + i},"a, ""quoted""\nnote"\nm-${i}_max,0.${70 + i},`)
    .join('\n')}\nunknown,0.99,\nold_low,,`,
  'rare.csv': 'Model version,Best\nm-0_low,0.5',
  'hundred.csv': `Model version,Best\n${names.map((_, i) => `m-${i}_max,${40 + i}`).join('\n')}`,
  'webdev_arena_external.csv': `Model version,Arena Score\n${names.map((_, i) => `m-${i}_max,${1500.4 + i}`).join('\n')}`
};

describe('real benchmark results', () => {
  it('reads quoted fields with commas, quotes and line breaks', () => {
    expect(csvRows('\ufeffa,b\r\n"1, ""x""\ny",2\r\n')).toEqual([{ a: '1, "x"\ny', b: '2' }]);
  });

  it('keeps the best result of a model and the setting it needed', () => {
    const { models, benchmarks, credit } = benchmarksFromEpoch(files, NOW);
    expect(models.map(({ name }) => name)).toEqual([...names].reverse());
    const first = models.at(-1)!;
    expect(first).toMatchObject({
      lab: 'Lab A',
      country: 'France',
      index: { score: 161.3, low: 158, high: 164 }
    });
    expect(first.releasedAt).toBe(Date.parse('2026-01-01'));
    expect(first.scores).toEqual({
      'gpqa-diamond': { score: 70, setting: 'max' },
      'points-of-a-hundred': { score: 40, setting: 'max' },
      'webdev-arena': { score: 1500.4, setting: 'max' }
    });
    expect(benchmarks.map(({ id, unit }) => [id, unit])).toEqual([
      ['gpqa-diamond', 'percent'],
      ['points-of-a-hundred', 'percent'],
      ['webdev-arena', 'elo']
    ]);
    expect(credit.licence).toBe('CC BY 4.0');
  });

  it('lists one category of an Arena board by rank', () => {
    const row = (model_name: string, category: string, rank: bigint, rating: number) => ({
      model_name,
      organization: 'openai',
      license: 'Proprietary',
      category,
      rank,
      rating,
      rating_lower: rating - 5.4,
      rating_upper: rating + 5.4,
      vote_count: 100n,
      leaderboard_publish_date: '2026-12-20'
    });
    const rows = [
      row('B', 'coding', 2n, 1500),
      row('A', 'coding', 1n, 1510.2),
      row('A', 'overall', 1n, 1400)
    ];
    const board = boardFromArena(rows, 'coding');
    expect(board.rows.map(({ name, rating, votes }) => [name, rating, votes])).toEqual([
      ['A', 1510, 100],
      ['B', 1500, 100]
    ]);
    expect(board).toMatchObject({ categories: ['coding', 'overall'], publishedAt: Date.parse('2026-12-20') });
    expect(boardFromArena(rows, 'nonsense').category).toBe('coding');
  });
});
