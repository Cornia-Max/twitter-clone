/** Pure geometry for the charts: scales, ticks, downsampling, paths. */

export interface Point {
  x: number;
  /** Null leaves a gap in the line. */
  y: number | null;
}
export type Domain = readonly [number, number];

export const linear =
  ([d0, d1]: Domain, [r0, r1]: Domain) =>
  (value: number): number =>
    d1 === d0 ? (r0 + r1) / 2 : r0 + ((value - d0) / (d1 - d0)) * (r1 - r0);

/** Round step (1, 2, 2.5, 5 × 10ⁿ) that gives about `count` intervals. */
export function niceStep(span: number, count: number): number {
  if (!(span > 0)) return 1;
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10) * power;
}

const tidy = (value: number): number => Number(value.toPrecision(12));

/** Ticks at round numbers inside [min, max]. */
export function ticks(min: number, max: number, count: number): number[] {
  if (min === max) return [min];
  const step = niceStep(max - min, count);
  const out: number[] = [];
  for (let i = Math.ceil(min / step - 1e-9); i * step <= max + step * 1e-9; i++) out.push(tidy(i * step));
  return out;
}

/** Widens a range to round numbers. Starts at zero when the data is all positive and not far from it. */
export function niceDomain(min: number, max: number, count: number, fromZero: boolean): Domain {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (fromZero) [min, max] = [Math.min(0, min), Math.max(0, max)];
  if (min === max) {
    const pad = Math.abs(min) * 0.1 || 1;
    [min, max] = min >= 0 && min - pad < 0 ? [0, max + pad] : [min - pad, max + pad];
  }
  const step = niceStep(max - min, count);
  // A sliver below zero (refunds under revenue) gets half a step instead of a whole empty one.
  const low = min < 0 && max > 0 && -min < step / 2 ? -0.5 : Math.floor(min / step + 1e-9);
  const high = max > 0 && min < 0 && max < step / 2 ? 0.5 : Math.ceil(max / step - 1e-9);
  return [tidy(low * step), tidy(high * step)];
}

/** Fewer lines for few whole things: nobody counts 0.4 visitors. */
export const wholeRows = (rows: number, highest: number, values: Iterable<number | null>): number => {
  for (const value of values) if (value !== null && !Number.isInteger(value)) return rows;
  return Math.max(1, Math.min(rows, Math.ceil(highest)));
};

/** Decades, with 2 and 5 in between when the range is short. */
export function logTicks(min: number, max: number, count: number): number[] {
  const [lo, hi] = [Math.floor(Math.log10(min) + 1e-9), Math.ceil(Math.log10(max) - 1e-9)];
  const factors = hi - lo <= 2 ? [1, 2, 5] : [1];
  const every = Math.max(1, Math.ceil((hi - lo) / Math.max(1, count)));
  const out: number[] = [];
  for (let e = lo; e <= hi; e += every)
    for (const factor of factors) {
      const value = tidy(factor * 10 ** e);
      if (value >= min * (1 - 1e-9) && value <= max * (1 + 1e-9)) out.push(value);
    }
  return out.length > 1 ? out : [min, max];
}

const S = 1000;
const M = 60 * S;
const H = 60 * M;
const D = 24 * H;
const STEPS = [
  S,
  5 * S,
  15 * S,
  30 * S,
  M,
  5 * M,
  15 * M,
  30 * M,
  H,
  3 * H,
  6 * H,
  12 * H,
  D,
  2 * D,
  3 * D,
  7 * D,
  14 * D
];

export interface TimeTicks {
  ticks: number[];
  format: (at: number) => string;
}
const LABEL = {
  second: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  minute: { hour: 'numeric', minute: '2-digit' },
  hour: { hour: 'numeric' },
  day: { month: 'short', day: 'numeric' },
  month: { month: 'short' },
  year: { year: 'numeric' }
} satisfies Record<string, Intl.DateTimeFormatOptions>;

const formatter = (options: Intl.DateTimeFormatOptions): ((at: number) => string) => {
  const intl = new Intl.DateTimeFormat('en-US', options);
  return (at) => intl.format(at).replace(/\u202f/g, ' ');
};

/** Ticks on local clock and calendar boundaries: full hours, midnights, first of the month, new year. */
export function timeTicks(min: number, max: number, count: number): TimeTicks {
  const span = Math.max(1, max - min);
  const step = STEPS.find((s) => span / s <= count);
  const out: number[] = [];
  if (step) {
    const at = new Date(min);
    if (step < D) {
      // Counting from midnight keeps 3 h steps on 3, 6, 9… in every timezone.
      const midnight = at.setHours(0, 0, 0, 0);
      for (let t = midnight + Math.ceil((min - midnight) / step) * step; t <= max; t += step) out.push(t);
    } else {
      at.setHours(0, 0, 0, 0);
      const days = step / D;
      if (at.getTime() < min) at.setDate(at.getDate() + 1);
      for (; at.getTime() <= max; at.setDate(at.getDate() + days)) out.push(at.getTime());
    }
    const midnights = out.filter((t) => new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0);
    const clockTime = formatter(step < M ? LABEL.second : step < H ? LABEL.minute : LABEL.hour);
    const day = formatter(LABEL.day);
    return {
      ticks: out,
      format: (t) => (step >= D || (midnights.includes(t) && span > D / 2) ? day(t) : clockTime(t))
    };
  }
  const months = [1, 2, 3, 6, 12].find((m) => span / (m * 30.44 * D) <= count);
  if (months) {
    const at = new Date(min);
    at.setHours(0, 0, 0, 0);
    at.setDate(1);
    at.setMonth(Math.floor(at.getMonth() / months) * months);
    for (; at.getTime() <= max; at.setMonth(at.getMonth() + months))
      if (at.getTime() >= min) out.push(at.getTime());
    const [month, year] = [formatter(LABEL.month), formatter(LABEL.year)];
    return { ticks: out, format: (t) => (new Date(t).getMonth() === 0 ? year(t) : month(t)) };
  }
  const years = Math.max(1, niceStep(span / (365.25 * D), count));
  const last = new Date(max).getFullYear();
  for (let y = Math.ceil(new Date(min).getFullYear() / years) * years; y <= last; y += years) {
    const t = new Date(y, 0, 1).getTime();
    if (t >= min) out.push(t);
  }
  return { ticks: out, format: formatter(LABEL.year) };
}

/** Index of the point whose x is closest. Points must be sorted by x. */
export function nearest(points: readonly { x: number }[], x: number): number {
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x < x) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && x - points[lo - 1].x <= points[lo].x - x ? lo - 1 : lo;
}

/**
 * At most about `4 × buckets` points that draw the same picture: first, lowest, highest and last of every column of
 * pixels. Spikes survive, which averaging would hide.
 */
export function downsample(points: readonly Point[], buckets: number): readonly Point[] {
  if (points.length <= buckets * 4 || buckets < 2) return points;
  const start = points[0].x;
  const width = (points[points.length - 1].x - start) / buckets || 1;
  const out: Point[] = [];
  let i = 0;
  while (i < points.length) {
    const bucket = Math.floor((points[i].x - start) / width);
    const first = i;
    let low = i;
    let high = i;
    let gap = -1;
    for (; i < points.length && Math.floor((points[i].x - start) / width) === bucket; i++) {
      const y = points[i].y;
      if (y === null) {
        gap = i;
        continue;
      }
      if (points[low].y === null || y < points[low].y!) low = i;
      if (points[high].y === null || y > points[high].y!) high = i;
    }
    const keep = new Set([first, low, high, i - 1]);
    if (gap >= 0) keep.add(gap);
    for (const index of [...keep].sort((a, b) => a - b)) out.push(points[index]);
  }
  return out;
}

export type Curve = 'linear' | 'smooth' | 'step';
const px = (n: number): string => String(Math.round(n * 100) / 100);

/** Runs of consecutive drawable points; nulls split them. */
export function segments(
  points: readonly Point[],
  x: (v: number) => number,
  y: (v: number) => number
): [number, number][][] {
  const out: [number, number][][] = [];
  let run: [number, number][] = [];
  for (const point of points) {
    const py = point.y === null ? NaN : y(point.y);
    if (Number.isFinite(py)) run.push([x(point.x), py]);
    else if (run.length) {
      out.push(run);
      run = [];
    }
  }
  if (run.length) out.push(run);
  return out;
}

/** `smooth` is a monotone cubic: it never overshoots the data. */
export function linePath(run: readonly [number, number][], curve: Curve = 'linear'): string {
  if (!run.length) return '';
  const start = `M${px(run[0][0])},${px(run[0][1])}`;
  if (curve === 'step')
    return (
      start +
      run
        .slice(1)
        .map(([x, y]) => `H${px(x)}V${px(y)}`)
        .join('')
    );
  if (curve === 'linear' || run.length < 3)
    return (
      start +
      run
        .slice(1)
        .map(([x, y]) => `L${px(x)},${px(y)}`)
        .join('')
    );
  const slope = (i: number): number => {
    const dx = run[i + 1][0] - run[i][0];
    return dx ? (run[i + 1][1] - run[i][1]) / dx : 0;
  };
  const tangent = run.map((_, i) => {
    if (i === 0) return slope(0);
    if (i === run.length - 1) return slope(i - 1);
    const [a, b] = [slope(i - 1), slope(i)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let path = start;
  for (let i = 1; i < run.length; i++) {
    const third = (run[i][0] - run[i - 1][0]) / 3;
    path += `C${px(run[i - 1][0] + third)},${px(run[i - 1][1] + tangent[i - 1] * third)} ${px(run[i][0] - third)},${px(run[i][1] - tangent[i] * third)} ${px(run[i][0])},${px(run[i][1])}`;
  }
  return path;
}

/** A bar with a rounded data end and a square foot. */
export function barPath(
  x: number,
  y: number,
  width: number,
  height: number,
  end: 'top' | 'bottom' | 'left' | 'right' | 'none',
  radius = 4
): string {
  const r = Math.min(radius, width / 2, height / 2);
  const [w, h] = [Math.max(0, width), Math.max(0, height)];
  if (r <= 0 || end === 'none') return `M${px(x)},${px(y)}h${px(w)}v${px(h)}h${px(-w)}z`;
  const q = (dx: number, dy: number, first: 'x' | 'y'): string =>
    first === 'x' ? `q${px(dx)},0 ${px(dx)},${px(dy)}` : `q0,${px(dy)} ${px(dx)},${px(dy)}`;
  if (end === 'top')
    return `M${px(x)},${px(y + h)}v${px(r - h)}${q(r, -r, 'y')}h${px(w - 2 * r)}${q(r, r, 'x')}v${px(h - r)}z`;
  if (end === 'bottom')
    return `M${px(x)},${px(y)}v${px(h - r)}${q(r, r, 'y')}h${px(w - 2 * r)}${q(r, -r, 'x')}v${px(r - h)}z`;
  if (end === 'right')
    return `M${px(x)},${px(y)}h${px(w - r)}${q(r, r, 'x')}v${px(h - 2 * r)}${q(-r, r, 'y')}h${px(r - w)}z`;
  return `M${px(x + w)},${px(y)}h${px(r - w)}${q(-r, r, 'x')}v${px(h - 2 * r)}${q(r, r, 'y')}h${px(w - r)}z`;
}

/** Ring slice from `from` to `to` (fractions of a turn, starting at 12 o'clock). */
export function arcPath(
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  from: number,
  to: number
): string {
  const sweep = Math.min(to - from, 0.99999);
  const at = (r: number, turn: number): string => {
    const angle = turn * 2 * Math.PI - Math.PI / 2;
    return `${px(cx + r * Math.cos(angle))},${px(cy + r * Math.sin(angle))}`;
  };
  const large = sweep > 0.5 ? 1 : 0;
  const end = from + sweep;
  return `M${at(outer, from)}A${outer},${outer} 0 ${large} 1 ${at(outer, end)}L${at(inner, end)}A${inner},${inner} 0 ${large} 0 ${at(inner, from)}z`;
}
