import type { TrackedRun } from '@/contracts/ml';

export interface Point {
  x: number;
  y: number;
}
export type XAxis = 'step' | 'relative' | 'wall';
export type Smoothing = 'none' | 'time' | 'gaussian' | 'average';
export type Sort = { key: string; desc: boolean };
export interface Filter {
  key: string;
  op: '=' | '!=' | '>' | '<';
  value: string;
}

/** How a project's workspace is set up. */
export interface WorkspaceView {
  /** Runs whose eye is closed. */
  hidden: string[];
  xAxis: XAxis;
  smoothing: Smoothing;
  /** 0 to 1. */
  amount: number;
  /** Keeps the raw line behind the smooth one. */
  showRaw: boolean;
  group: string;
  sort: Sort;
  filters: Filter[];
  /** Columns taken off the runs table. */
  offColumns: string[];
  logY: string[];
  closedSections: string[];
  /** Panels somebody removed. */
  removed: string[];
}
export const NO_VIEW: WorkspaceView = {
  hidden: [],
  xAxis: 'step',
  smoothing: 'none',
  amount: 0.6,
  showRaw: true,
  group: '',
  sort: { key: 'created', desc: true },
  filters: [],
  offColumns: [],
  logY: [],
  closedSections: [],
  removed: []
};

/** In the order of the runs, oldest first; from the workspace of a public project. */
export const RUN_COLOURS = [
  '#f0629a',
  '#e57439',
  '#87cebf',
  '#da4cd1',
  '#ffb341',
  '#5bc5db',
  '#229487',
  '#ffb39a',
  '#a0c75c',
  '#b1674e',
  '#5387dd',
  '#7d54b2',
  '#e87b9f',
  '#4c9f70',
  '#c2a13e',
  '#479a5f'
];

/* ----------------------------------------------------- smoothing --------------------------------------------------- */

/** The names and formulas are those of W&B's line plots, from its documentation. */
export function smooth(points: readonly Point[], how: Smoothing, amount: number): Point[] {
  if (how === 'none' || amount <= 0 || points.length < 2) return [...points];
  if (how === 'time') {
    const weight = Math.min(Math.sqrt(amount), 0.999);
    const range = points[points.length - 1].x - points[0].x || 1;
    let last = 0;
    let debias = 0;
    return points.map(({ x, y }, i) => {
      // Measured against the width of the chart, so runs that log rarely are smoothed like those that log often.
      const change = i ? ((x - points[i - 1].x) / range) * 1000 : 0;
      const w = Math.pow(weight, change);
      last = last * w + y;
      debias = debias * w + 1;
      return { x, y: last / debias };
    });
  }
  const reach = Math.max(1, Math.round((amount * points.length) / (how === 'gaussian' ? 6 : 8)));
  return points.map(({ x }, i) => {
    let sum = 0;
    let total = 0;
    const wide = how === 'gaussian' ? reach * 3 : reach;
    for (let k = Math.max(0, i - wide); k <= Math.min(points.length - 1, i + wide); k++) {
      const w = how === 'gaussian' ? Math.exp(-((k - i) ** 2) / (2 * reach * reach)) : 1;
      sum += points[k].y * w;
      total += w;
    }
    return { x, y: sum / total };
  });
}

/* ------------------------------------------------------ metrics ---------------------------------------------------- */

export function metricsOf(runs: readonly TrackedRun[]): string[] {
  const names = new Set<string>();
  for (const run of runs) for (const entry of run.history) for (const name in entry.values) names.add(name);
  return [...names].filter((name) => !name.startsWith('_')).sort((a, b) => a.localeCompare(b));
}
/** 'train/loss' belongs to the section "train", 'loss' to "Charts". */
export const sectionOf = (metric: string): string =>
  metric.includes('/') ? metric.slice(0, metric.indexOf('/')) : 'Charts';

/** `Charts` first, then by name. */
export function sectionsOf(metrics: readonly string[]): { name: string; metrics: string[] }[] {
  const sections = new Map<string, string[]>();
  for (const metric of metrics) {
    const list = sections.get(sectionOf(metric));
    if (list) list.push(metric);
    else sections.set(sectionOf(metric), [metric]);
  }
  return [...sections]
    .map(([name, list]) => ({ name, metrics: list }))
    .sort(
      (a, b) => Number(b.name === 'Charts') - Number(a.name === 'Charts') || a.name.localeCompare(b.name)
    );
}

/** One metric of one run. Relative time is in seconds. */
export function pointsOf(run: TrackedRun, metric: string, axis: XAxis): Point[] {
  const points: Point[] = [];
  for (const { step, at, values } of run.history) {
    const y = values[metric];
    if (Number.isFinite(y))
      points.push({ x: axis === 'step' ? step : axis === 'wall' ? at : (at - run.startedAt) / 1000, y });
  }
  return points;
}

export interface Line {
  id: string;
  name: string;
  color: string;
  points: Point[];
  /** How many runs it stands for. */
  runs: number;
}

/** The mean of several lines, at every x any of them has, each filled in between its own points. */
export function meanOf(lines: readonly Point[][]): Point[] {
  const filled = lines.filter((points) => points.length > 0);
  const xs = [...new Set(filled.flatMap((points) => points.map(({ x }) => x)))].sort((a, b) => a - b);
  const at = filled.map(() => 0);
  return xs.map((x) => {
    let sum = 0;
    let n = 0;
    filled.forEach((points, k) => {
      while (at[k] < points.length - 1 && points[at[k] + 1].x <= x) at[k]++;
      const here = points[at[k]];
      const next = points[at[k] + 1];
      if (x < points[0].x || (!next && x > here.x)) return;
      sum += next && x > here.x ? here.y + ((next.y - here.y) * (x - here.x)) / (next.x - here.x) : here.y;
      n++;
    });
    return { x, y: sum / n };
  });
}

/* ---------------------------------------------- columns, filters, order -------------------------------------------- */

export type Cell = string | number | boolean | null | undefined;

/** 'name', 'state', 'created', 'runtime', 'group', 'config.lr', 'summary.loss', 'tags'. */
export function valueOf(run: TrackedRun, key: string, now: number): Cell {
  if (key.startsWith('config.')) return run.config[key.slice(7)];
  if (key.startsWith('summary.')) return summaryOf(run)[key.slice(8)];
  if (key === 'created') return run.startedAt;
  if (key === 'runtime') return (run.finishedAt ?? now) - run.startedAt;
  if (key === 'state') return run.state;
  if (key === 'group') return run.group;
  if (key === 'job') return run.jobId;
  return run.name;
}

/** What a script sets itself wins over the last value it logged. */
export function summaryOf(run: TrackedRun): Record<string, string | number> {
  const summary: Record<string, string | number> = {};
  for (const { values } of run.history) for (const name in values) summary[name] = values[name];
  return { ...summary, ...run.summary };
}

export function columnsOf(runs: readonly TrackedRun[]): string[] {
  const config = new Set<string>();
  const summary = new Set<string>();
  for (const run of runs) {
    for (const key in run.config) config.add(`config.${key}`);
    for (const key in summaryOf(run)) if (!key.startsWith('_')) summary.add(`summary.${key}`);
  }
  return ['created', 'runtime', 'group', ...[...config].sort(), ...[...summary].sort()];
}

export function matches(run: TrackedRun, { key, op, value }: Filter, now: number): boolean {
  const found = valueOf(run, key, now);
  if (op === '=' || op === '!=')
    return (String(found ?? '').toLowerCase() === value.trim().toLowerCase()) === (op === '=');
  if (found === undefined || found === null) return false;
  const [a, b] = [Number(found), Number(value)];
  return op === '>' ? a > b : a < b;
}

export function sortRuns(runs: readonly TrackedRun[], { key, desc }: Sort, now: number): TrackedRun[] {
  return [...runs].sort((a, b) => {
    const [x, y] = [valueOf(a, key, now), valueOf(b, key, now)];
    // Runs without a value go last, whichever way the column is sorted.
    if (x === undefined || x === null) return y === undefined || y === null ? 0 : 1;
    if (y === undefined || y === null) return -1;
    const order =
      typeof x === 'number' && typeof y === 'number'
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true });
    return desc ? -order : order;
  });
}

/** Names that match a pattern; text that is not a valid pattern is searched as it is. */
export function finder(query: string): (text: string) => boolean {
  if (!query.trim()) return () => true;
  try {
    const pattern = new RegExp(query, 'i');
    return (text) => pattern.test(text);
  } catch {
    return (text) => text.toLowerCase().includes(query.toLowerCase());
  }
}

export function showValue(value: Cell): string {
  if (value === undefined || value === null || value === '') return '-';
  if (typeof value !== 'number') return String(value);
  if (Number.isInteger(value)) return String(value);
  return Math.abs(value) < 1e-3 || Math.abs(value) >= 1e7
    ? value.toExponential(3).replace(/\.?0+e/, 'e')
    : String(Number(value.toFixed(5)));
}
