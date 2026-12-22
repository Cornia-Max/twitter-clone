import { strFromU8, unzipSync } from 'fflate';
import { requestOk } from './http';
import type { AiBenchmarks, ArenaBoard, BenchmarkInfo, BenchmarkedModel } from '@/contracts/mirror';

/* Real results of real models. Epoch AI collects public tests and runs its own; Arena lets people vote in blind tests.
   Both publish their tables under CC BY 4.0, so the credit travels with the numbers and is shown wherever they are. */

const LICENCE = 'CC BY 4.0';
const DAY = 86_400_000;

type Row = Record<string, string>;

/** RFC 4180: quotes, doubled quotes and line breaks inside fields. */
export function csvRows(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\ufeff/, '');
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') field += source[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      row.push(field);
      field = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else if (c !== '\r') field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  const [head = [], ...body] = rows;
  return body
    .filter((cells) => cells.length > 1)
    .map((cells) => Object.fromEntries(head.map((name, i) => [name, cells[i] ?? ''])));
}

const amount = (value: string | undefined): number | undefined => {
  const n = Number(value);
  return value?.trim() && Number.isFinite(n) ? n : undefined;
};
const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const round = (n: number, digits: number): number => Number(n.toFixed(digits));

/* What the tests ask, for those that are widely known. The others are shown by name. */
const ABOUT: Record<string, string> = {
  'gpqa-diamond': 'Graduate-level multiple-choice questions in biology, physics and chemistry',
  'frontiermath-tiers-1-3-v2-private': 'Unpublished mathematics problems up to research level',
  'frontiermath-tier-4-v2-private': 'Unpublished research-level mathematics problems, the hardest tier',
  'otis-mock-aime-2024-2025': 'Competition mathematics with integer answers',
  'simpleqa-verified': 'Short factual questions answered from memory',
  'swe-bench-verified': 'Real GitHub issues to be fixed in real repositories',
  'arc-agi': 'Abstract visual puzzles that are easy for people',
  'arc-agi-2': 'Abstract visual puzzles, second generation',
  simplebench: 'Everyday reasoning questions that people find easy',
  hle: "Humanity's Last Exam: expert questions across many fields",
  'webdev-arena': 'Websites built from a prompt, compared by people in blind tests',
  'metr-time-horizons':
    'How long the tasks are that a model finishes half of the time, in human working time',
  'chess-puzzles': 'Finding the best move in chess positions'
};
const NAMES: Record<string, string> = {
  'FrontierMath-Tiers-1-3-v2-Private': 'FrontierMath Tiers 1–3',
  'FrontierMath-Tier-4-v2-Private': 'FrontierMath Tier 4',
  'GPQA diamond': 'GPQA Diamond',
  'SWE-Bench verified': 'SWE-bench Verified',
  HLE: "Humanity's Last Exam",
  'METR Time Horizons': 'METR time horizon'
};
/** Tests outside Epoch's index whose tables are in the archive all the same. */
const ALSO: Record<string, { file: string; column: string; scale?: number; unit?: BenchmarkInfo['unit'] }> = {
  'SWE-Bench verified': { file: 'swe_bench_verified.csv', column: 'Best score (across scorers)' },
  HLE: { file: 'hle_external.csv', column: 'Accuracy' },
  CursorBench: { file: 'cursorbench_external.csv', column: 'Score' },
  DeepSWE: { file: 'deepswe_external.csv', column: 'Pass@1' },
  'WebDev Arena': { file: 'webdev_arena_external.csv', column: 'Arena Score', unit: 'elo' },
  'METR Time Horizons': { file: 'metr_time_horizons_external.csv', column: 'Time horizon', unit: 'minutes' }
};

const SETTING = /_(none|minimal|low|medium|high|xhigh|max)$/;

/** Turns Epoch's archive into one entry per model with its best result in every test that recent models have taken. */
export function benchmarksFromEpoch(files: Record<string, string>, now: number): AiBenchmarks {
  const read = (name: string): Row[] => (files[name] ? csvRows(files[name]) : []);
  const models = new Map<string, BenchmarkedModel>();
  const versions = new Map<string, string>();
  for (const row of read('model_metadata.csv')) {
    const name = row.model_group?.trim();
    if (!name || !row.model_version) continue;
    versions.set(row.model_version, name);
    const releasedAt = Date.parse(row.date) || 0;
    const known = models.get(name);
    if (known) known.releasedAt = Math.min(known.releasedAt || releasedAt, releasedAt || known.releasedAt);
    else
      models.set(name, {
        name,
        lab: row.organization.split(',')[0].trim(),
        country: row.country.split(',')[0].trim() || undefined,
        releasedAt,
        openWeights: /open weights/i.test(row.accessibility),
        access: row.accessibility || undefined,
        trainingFlop: amount(row.training_compute_flop),
        scores: {}
      });
  }
  for (const row of read('epoch_capabilities_index/eci_scores.csv')) {
    const model = models.get(row['Display name']) ?? models.get(row.Model);
    const score = amount(row.eci);
    if (model && score !== undefined)
      model.index = {
        score: round(score, 1),
        low: round(amount(row.eci_ci_low) ?? score, 1),
        high: round(amount(row.eci_ci_high) ?? score, 1)
      };
  }

  const benchmarks: BenchmarkInfo[] = [];
  for (const meta of read('benchmark_metadata.csv')) {
    const also = ALSO[meta.benchmark];
    const file = also?.file ?? meta.source_file;
    const column = also?.column ?? meta.score_column;
    const unit = also?.unit ?? 'percent';
    if (!file || !column || meta.superseded_by) continue;
    const id = slug(meta.benchmark);
    const scale = unit === 'percent' ? 100 * (also ? (also.scale ?? 1) : (amount(meta.scale) ?? 1)) : 1;
    const taken = new Set<BenchmarkedModel>();
    for (const row of read(file)) {
      const model = models.get(versions.get(row['Model version']) ?? '');
      const value = amount(row[column]);
      if (!model || value === undefined) continue;
      const score = round(value * scale, 1);
      const setting = SETTING.exec(row['Model version'])?.[1];
      if (score > (model.scores[id]?.score ?? -1))
        model.scores[id] = setting ? { score, setting } : { score };
      taken.add(model);
    }
    const recent = [...taken].filter((model) => now - model.releasedAt < 365 * DAY).length;
    if (recent < 8) for (const model of taken) delete model.scores[id];
    else
      benchmarks.push({
        id,
        name: NAMES[meta.benchmark] ?? meta.benchmark,
        about: ABOUT[id],
        unit,
        models: taken.size
      });
  }

  const listed = [...models.values()]
    .filter(
      (model) => (model.index || Object.keys(model.scores).length) && now - model.releasedAt < 900 * DAY
    )
    .sort((a, b) => b.releasedAt - a.releasedAt);
  return {
    credit: {
      text: 'Epoch AI, ‘Capabilities & benchmarking’',
      url: 'https://epoch.ai/benchmarks',
      licence: LICENCE
    },
    newestAt: listed[0]?.releasedAt ?? 0,
    benchmarks: benchmarks.sort((a, b) => b.models - a.models),
    models: listed
  };
}

export async function aiBenchmarks(): Promise<AiBenchmarks> {
  const { body } = await requestOk('https://epoch.ai/data/benchmark_data.zip', {
    maxBytes: 12_000_000,
    strictSize: true,
    timeoutMs: 25_000
  });
  const unpacked = unzipSync(new Uint8Array(body), {
    filter: ({ name, originalSize }) =>
      name.endsWith('.csv') && !name.endsWith('processed_data_for_eci.csv') && originalSize < 2_000_000
  });
  const files = Object.fromEntries(Object.entries(unpacked).map(([name, bytes]) => [name, strFromU8(bytes)]));
  const answer = benchmarksFromEpoch(files, Date.now());
  // An archive that was reorganised is no news: keep the last good answer instead.
  if (answer.models.length < 20 || answer.benchmarks.length < 5)
    throw new Error('Epoch AI changed its tables');
  return answer;
}

/* ------------------------------------------------------ Arena ----------------------------------------------------- */

type ArenaRow = Record<string, string | number | bigint | null>;

/** Rows as the dataset has them, one per model and category. */
export function boardFromArena(rows: ArenaRow[], category: string): Omit<ArenaBoard, 'credit' | 'board'> {
  const categories = [...new Set(rows.map((row) => String(row.category ?? 'overall')))];
  const wanted = categories.includes(category) ? category : (categories[0] ?? 'overall');
  const own = rows.filter((row) => String(row.category ?? 'overall') === wanted);
  const n = (value: ArenaRow[string] | undefined): number => Number(value ?? 0);
  return {
    category: wanted,
    categories,
    publishedAt: Math.max(0, ...own.map((row) => Date.parse(String(row.leaderboard_publish_date)) || 0)),
    rows: own
      .map((row) => ({
        rank: n(row.rank),
        name: String(row.model_name ?? ''),
        lab: String(row.organization ?? ''),
        licence: String(row.license ?? ''),
        rating: round(n(row.rating ?? row.score), row.rating === undefined ? 3 : 0),
        low: round(n(row.rating_lower ?? row.score_ci_lower), row.rating === undefined ? 3 : 0),
        high: round(n(row.rating_upper ?? row.score_ci_upper), row.rating === undefined ? 3 : 0),
        votes: n(row.vote_count ?? row.observation_count)
      }))
      .filter(({ name }) => name)
      .sort((a, b) => a.rank - b.rank || b.rating - a.rating)
  };
}

export async function arena(board: string, category: string): Promise<ArenaBoard> {
  const [{ body }, { parquetReadObjects }] = await Promise.all([
    requestOk(
      `https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset/resolve/main/${board}/latest-00000-of-00001.parquet`,
      { maxBytes: 6_000_000, strictSize: true, timeoutMs: 20_000 }
    ),
    import('hyparquet')
  ]);
  const rows = (await parquetReadObjects({ file: new Uint8Array(body).buffer })) as ArenaRow[];
  return {
    credit: {
      text: 'Arena leaderboard dataset',
      url: 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset',
      licence: LICENCE
    },
    board,
    ...boardFromArena(rows, category)
  };
}
