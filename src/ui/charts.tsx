import { useId, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  arcPath,
  barPath,
  downsample,
  linear,
  linePath,
  logTicks,
  nearest,
  niceDomain,
  segments,
  ticks,
  wholeRows,
  timeTicks
} from './chart-math';
import { compact } from './format';
import { useSize } from './gestures';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { Curve, Domain, Point } from './chart-math';

export type { Point } from './chart-math';

export interface Series {
  name: string;
  /** Any CSS colour. Defaults to the next of eight colour-blind-safe hues (`--chart-1` … `--chart-8`). */
  color?: string;
  points: readonly Point[];
}

export interface ReferenceLine {
  y: number;
  label: string;
}

interface FrameProps {
  className?: string;
  /** Total height in px, axis and legend included, reserved before anything is drawn. */
  height?: number;
  /** What the chart shows, for screen readers. */
  label?: string;
}

export interface LineChartProps extends FrameProps {
  series: readonly Series[];
  /** `time` when the x values look like timestamps. */
  xType?: 'time' | 'number';
  /** Fixed ranges; found from the data by default. */
  xDomain?: Domain;
  yDomain?: Domain;
  /** Logarithmic y axis. Values at or below zero cannot be drawn on it. */
  yLog?: boolean;
  /** Start y at zero. Default: only for `area`. */
  yZero?: boolean;
  /** Fills under the lines. */
  area?: boolean;
  curve?: Curve;
  formatX?: (x: number) => string;
  formatY?: (y: number) => string;
  /** Text in the tooltip, when it should be more exact than the axis. */
  tooltipX?: (x: number) => string;
  tooltipY?: (y: number, series: Series) => string;
  xLabel?: string;
  yLabel?: string;
  referenceLines?: readonly ReferenceLine[];
  /** Shown by default for two or more series. */
  legend?: boolean;
  strokeWidth?: number;
  hideAxes?: boolean;
  /** Instead of the chart when there is no data. */
  empty?: ReactNode;
}

/** Eight hues in an order whose neighbours stay apart under every common colour blindness, per theme. */
const THEME =
  '[--c1:#257de0] [--c2:#f47230] [--c3:#00b894] [--c4:#f2a600] [--c5:#ee7fac] [--c6:#008a17] [--c7:#6a4ce2] [--c8:#ec4647] [--c-surface:#ffffff] dark:[--c1:#338ced] dark:[--c2:#e76624] dark:[--c3:#00a888] dark:[--c4:#d28e05] dark:[--c5:#e24d8b] dark:[--c6:#0aac23] dark:[--c7:#9887ef] dark:[--c8:#eb6263] dark:[--c-surface:#191919]';
const SURFACE = 'var(--chart-surface, var(--c-surface))';
const slot = (i: number): string => (i < 8 ? `var(--chart-${i + 1}, var(--c${i + 1}))` : 'currentColor');
/** Furniture is mixed from the text colour, so it sits right on any host page. */
const GRID = 'color-mix(in srgb, currentColor 11%, transparent)';
const AXIS = 'color-mix(in srgb, currentColor 28%, transparent)';
const MUTED = 'color-mix(in srgb, currentColor 66%, transparent)';
const FONT = 11;
const textWidth = (text: string): number => text.length * FONT * 0.58;

export const formatTick = (value: number, top: number): string =>
  Math.abs(top) >= 10_000
    ? compact(value)
    : value.toLocaleString('en-US', {
        maximumFractionDigits: Math.abs(top) < 0.01 ? 6 : Math.abs(top) < 1 ? 4 : 2
      });

const WHEN = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
});
const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const exact = (value: number): string =>
  Math.abs(value) >= 1000 ? Math.round(value).toLocaleString('en-US') : String(Number(value.toPrecision(4)));

function Legend({
  items,
  hidden,
  onToggle,
  line
}: {
  items: { name: string; color: string }[];
  hidden: ReadonlySet<string>;
  onToggle: (name: string) => void;
  line: boolean;
}): React.JSX.Element {
  return (
    <div className='flex h-6 shrink-0 items-start gap-x-4 overflow-x-auto no-scrollbar text-xs'>
      {items.map(({ name, color }) => (
        <button
          key={name}
          type='button'
          aria-pressed={!hidden.has(name)}
          className={cn('flex shrink-0 items-center gap-1.5', hidden.has(name) && 'line-through opacity-45')}
          style={{ color: MUTED }}
          onClick={() => onToggle(name)}
        >
          <span
            className='w-3 shrink-0 rounded-full'
            style={{ background: color, height: line ? 2 : 10, borderRadius: line ? 2 : 3 }}
          />
          {name}
        </button>
      ))}
    </div>
  );
}

interface TipRow {
  name: string;
  color: string;
  value: string;
}
function Tooltip({
  x,
  width,
  title,
  rows
}: {
  x: number;
  width: number;
  title: string;
  rows: TipRow[];
}): React.JSX.Element {
  const right = x < width / 2;
  return (
    <div
      className='pointer-events-none absolute top-1 z-10 max-w-[70%] rounded-md border border-black/10 bg-white px-2.5 py-1.5 text-xs whitespace-nowrap text-neutral-900 shadow-[0_2px_10px_rgb(0_0_0/0.16)] dark:border-white/15 dark:bg-neutral-800 dark:text-neutral-100'
      style={right ? { left: x + 12 } : { right: width - x + 12 }}
    >
      <p className='mb-0.5 opacity-65'>{title}</p>
      {rows.map((row) => (
        <p key={row.name} className='flex items-center gap-2'>
          <span className='h-0.5 w-3 shrink-0 rounded-full' style={{ background: row.color }} />
          <span className='font-semibold tabular-nums'>{row.value}</span>
          {rows.length > 1 && <span className='truncate opacity-65'>{row.name}</span>}
        </p>
      ))}
    </div>
  );
}

const extent = (values: Iterable<number>): [number, number] => {
  let [min, max] = [Infinity, -Infinity];
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
};

const useHidden = (): [ReadonlySet<string>, (name: string) => void] => {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  return [
    hidden,
    (name) =>
      setHidden((old) => {
        const next = new Set(old);
        if (!next.delete(name)) next.add(name);
        return next;
      })
  ];
};

function Empty({
  height,
  className,
  children
}: {
  height: number;
  className?: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className={cn('grid w-full place-items-center text-sm', className)} style={{ height }}>
      <span className='opacity-60'>{children}</span>
    </div>
  );
}

/** The numbers behind the picture for screen readers, thinned out when there are many. */
function DataTable({
  series,
  x
}: {
  series: readonly Series[];
  x: (value: number) => string;
}): React.JSX.Element {
  return (
    <div className='sr-only'>
      {series.map((s) => {
        const every = Math.ceil(s.points.length / 24);
        return (
          <table key={s.name}>
            <caption>{s.name}</caption>
            <tbody>
              {s.points
                .filter((_, i) => i % every === 0 || i === s.points.length - 1)
                .map((p) => (
                  <tr key={p.x}>
                    <th scope='row'>{x(p.x)}</th>
                    <td>{p.y === null ? 'no value' : exact(p.y)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        );
      })}
    </div>
  );
}

/** One or more lines over time or a number, with crosshair, tooltip and legend. */
export function LineChart({
  series,
  height = 240,
  className,
  label,
  xType,
  xDomain,
  yDomain,
  yLog = false,
  yZero,
  area = false,
  curve = 'linear',
  formatX,
  formatY,
  tooltipX,
  tooltipY,
  xLabel,
  yLabel,
  referenceLines = [],
  legend,
  strokeWidth = 2,
  hideAxes = false,
  empty = 'No data yet'
}: LineChartProps): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const clip = useId();
  const [hidden, toggle] = useHidden();
  const [cursor, setCursor] = useState<number | null>(null);

  const all = useMemo(
    () =>
      series.map((s, i) => ({
        ...s,
        color: s.color ?? slot(i),
        points: s.points.filter((p) => Number.isFinite(p.x))
      })),
    [series]
  );
  const shown = all.filter((s) => !hidden.has(s.name) && s.points.length > 0);
  const showLegend = legend ?? all.length > 1;
  const plotHeight = height - (showLegend ? 24 : 0);
  const refs = referenceLines.map((r) => r.y).join();

  const chart = useMemo(() => {
    if (!width || !shown.length) return null;
    const xs = xDomain ?? extent(shown.flatMap((s) => [s.points[0].x, s.points[s.points.length - 1].x]));
    const time = xType ? xType === 'time' : xs[0] > 1e11;
    const [lo, hi] = extent(
      (function* () {
        for (const s of shown)
          for (const { x, y } of s.points)
            if (y !== null && Number.isFinite(y) && (!yLog || y > 0) && x >= xs[0] && x <= xs[1]) yield y;
        for (const y of refs.split(',')) if (y && (!yLog || Number(y) > 0)) yield Number(y);
      })()
    );
    const top = yLabel ? 22 : 8;
    const bottom = hideAxes ? 4 : xLabel ? 38 : 22;
    const most = Math.max(2, Math.round((plotHeight - top - bottom) / 46));
    const rows =
      !yDomain && lo >= 0 && (yZero ?? area)
        ? wholeRows(
            most,
            hi,
            shown.flatMap((s) => s.points.map(({ y }) => y))
          )
        : most;
    const ys: Domain =
      yDomain ??
      (yLog
        ? Number.isFinite(lo)
          ? [
              10 ** Math.floor(Math.log10(lo) + 1e-9),
              10 ** Math.ceil(Math.log10(hi === lo ? hi * 1.01 : hi) - 1e-9)
            ]
          : [1, 10]
        : niceDomain(lo, hi, rows, yZero ?? area));
    const yTicks = yLog ? logTicks(ys[0], ys[1], rows) : ticks(ys[0], ys[1], rows);
    const largest = Math.max(Math.abs(ys[0]), Math.abs(ys[1]));
    const yText = formatY ?? ((value: number) => formatTick(value, yLog ? value : largest));
    const left = hideAxes ? 2 : Math.ceil(Math.max(...yTicks.map((t) => textWidth(yText(t))), 14)) + 10;
    const right = hideAxes ? 2 : 10;
    const plot = { left, right: Math.max(left + 1, width - right), top, bottom: plotHeight - bottom };
    const x = linear(xs, [plot.left, plot.right]);
    const flat = linear(yLog ? [Math.log10(ys[0]), Math.log10(ys[1])] : ys, [plot.bottom, plot.top]);
    const y = (value: number): number => (yLog ? (value > 0 ? flat(Math.log10(value)) : NaN) : flat(value));
    const columns = Math.max(2, Math.floor((plot.right - plot.left) / (time ? 78 : 64)));
    const timeAxis = time ? timeTicks(xs[0], xs[1], columns) : null;
    const xTicks = timeAxis ? timeAxis.ticks : ticks(xs[0], xs[1], columns);
    const xText =
      formatX ??
      timeAxis?.format ??
      ((value: number) => formatTick(value, Math.max(Math.abs(xs[0]), Math.abs(xs[1]) / 100)));
    const span = xs[1] - xs[0];
    const xExact =
      tooltipX ??
      formatX ??
      (time ? (v: number) => (span > 90 * 864e5 ? DATE : WHEN).format(v).replace(/\u202f/g, ' ') : exact);
    const lines = shown.map((s) => {
      const runs = segments(downsample(s.points, Math.ceil(plot.right - plot.left)), x, y);
      return {
        name: s.name,
        color: s.color,
        line: runs.map((run) => linePath(run, curve)).join(''),
        area: area
          ? runs
              .map(
                (run) =>
                  `${linePath(run, curve)}L${run[run.length - 1][0]},${plot.bottom}L${run[0][0]},${plot.bottom}z`
              )
              .join('')
          : '',
        dots: runs.filter((run) => run.length === 1).map((run) => run[0])
      };
    });
    return { plot, x, y, xTicks, yTicks, xText, yText, xExact, lines, xs };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` and the domains are compared by content
  }, [
    all,
    hidden,
    width,
    plotHeight,
    xType,
    xDomain?.[0],
    xDomain?.[1],
    yDomain?.[0],
    yDomain?.[1],
    yLog,
    yZero,
    area,
    curve,
    xLabel,
    yLabel,
    hideAxes,
    refs,
    formatX,
    formatY,
    tooltipX
  ]);

  if (!all.some((s) => s.points.length))
    return (
      <Empty height={height} className={className}>
        {empty}
      </Empty>
    );

  const longest = shown.reduce<(typeof shown)[number] | undefined>(
    (best, s) => (!best || s.points.length > best.points.length ? s : best),
    undefined
  );
  const snap = (x: number): number | null => {
    let best: number | null = null;
    for (const s of shown) {
      const candidate = s.points[nearest(s.points, x)].x;
      if (best === null || Math.abs(candidate - x) < Math.abs(best - x)) best = candidate;
    }
    return best;
  };
  const point = (event: PointerEvent): void => {
    if (!chart || !box.current) return;
    const frame = box.current.getBoundingClientRect();
    const at = ((event.clientX - frame.left) * width) / (frame.width || 1);
    const share = (at - chart.plot.left) / (chart.plot.right - chart.plot.left);
    if (share < -0.05 || share > 1.05) return setCursor(null);
    setCursor(snap(chart.xs[0] + share * (chart.xs[1] - chart.xs[0])));
  };
  const step = (event: KeyboardEvent): void => {
    if (!longest) return;
    const { points } = longest;
    const by = Math.max(1, Math.round(points.length / 60));
    const at = cursor === null ? -1 : nearest(points, cursor);
    const move = {
      ArrowRight: at + by,
      ArrowLeft: at < 0 ? points.length - 1 : at - by,
      Home: 0,
      End: points.length - 1
    }[event.key];
    if (event.key === 'Escape') setCursor(null);
    if (move === undefined) return;
    event.preventDefault();
    setCursor(points[Math.max(0, Math.min(points.length - 1, move))].x);
  };
  // Series sampled at other moments still show, unless their nearest value is far from the crosshair.
  const reach = chart
    ? ((chart.xs[1] - chart.xs[0]) / Math.max(1, chart.plot.right - chart.plot.left)) * 24
    : 0;
  const hits =
    chart && cursor !== null
      ? shown.flatMap((s) => {
          const p = s.points[nearest(s.points, cursor)];
          return p.y !== null && Math.abs(p.x - cursor) <= reach && Number.isFinite(chart.y(p.y))
            ? [{ series: s, x: chart.x(p.x), y: chart.y(p.y), value: p.y }]
            : [];
        })
      : [];

  return (
    <figure
      className={cn('m-0 w-full', THEME, className)}
      style={{ height }}
      aria-label={label ?? all.map((s) => s.name).join(', ')}
    >
      {showLegend && <Legend items={all} hidden={hidden} onToggle={toggle} line={!area} />}
      <div ref={box} className='relative w-full' style={{ height: plotHeight }}>
        {chart && (
          <svg
            width={width}
            height={plotHeight}
            fontSize={FONT}
            role='img'
            aria-label={label ?? all.map((s) => s.name).join(', ')}
            tabIndex={0}
            className='block touch-pan-y overflow-visible outline-none select-none focus-visible:outline-2 focus-visible:outline-current/40'
            onPointerMove={point}
            onPointerDown={point}
            onPointerLeave={() => setCursor(null)}
            onPointerCancel={() => setCursor(null)}
            onKeyDown={step}
            onBlur={() => setCursor(null)}
          >
            <clipPath id={clip}>
              <rect
                x={chart.plot.left}
                y={chart.plot.top - 2}
                width={chart.plot.right - chart.plot.left}
                height={chart.plot.bottom - chart.plot.top + 4}
              />
            </clipPath>
            {!hideAxes && (
              <g>
                {chart.yTicks.map((t) => (
                  <g key={t}>
                    <path
                      d={`M${chart.plot.left},${Math.round(chart.y(t)) + 0.5}H${chart.plot.right}`}
                      stroke={GRID}
                    />
                    <text
                      x={chart.plot.left - 8}
                      y={chart.y(t)}
                      dy='0.32em'
                      textAnchor='end'
                      fill={MUTED}
                      className='tabular-nums'
                    >
                      {chart.yText(t)}
                    </text>
                  </g>
                ))}
                <path
                  d={`M${chart.plot.left},${Math.round(chart.plot.bottom) + 0.5}H${chart.plot.right}`}
                  stroke={AXIS}
                />
                {chart.xTicks.map((t) => {
                  const text = chart.xText(t);
                  const half = textWidth(text) / 2;
                  const at = Math.max(half, Math.min(width - half, chart.x(t)));
                  return (
                    <text
                      key={t}
                      x={at}
                      y={chart.plot.bottom + 16}
                      textAnchor='middle'
                      fill={MUTED}
                      className='tabular-nums'
                    >
                      {text}
                    </text>
                  );
                })}
                {yLabel && (
                  <text x={0} y={11} fill={MUTED}>
                    {yLabel}
                  </text>
                )}
                {xLabel && (
                  <text
                    x={(chart.plot.left + chart.plot.right) / 2}
                    y={plotHeight - 4}
                    textAnchor='middle'
                    fill={MUTED}
                  >
                    {xLabel}
                  </text>
                )}
              </g>
            )}
            {referenceLines.map((r) => (
              <g key={r.label}>
                <path
                  d={`M${chart.plot.left},${chart.y(r.y)}H${chart.plot.right}`}
                  stroke={MUTED}
                  strokeWidth={1.5}
                  strokeDasharray='6 4'
                />
                <text x={chart.plot.right - 2} y={chart.y(r.y) - 5} textAnchor='end' fill={MUTED}>
                  {r.label} {chart.yText(r.y)}
                </text>
              </g>
            ))}
            <g clipPath={`url(#${clip})`}>
              {chart.lines.map(
                (s) => s.area && <path key={s.name} d={s.area} fill={s.color} opacity={0.1} />
              )}
              {chart.lines.map((s) => (
                <path
                  key={s.name}
                  d={s.line}
                  fill='none'
                  stroke={s.color}
                  strokeWidth={strokeWidth}
                  strokeLinejoin='round'
                  strokeLinecap='round'
                />
              ))}
            </g>
            {chart.lines.map((s) =>
              s.dots.map(([x, y]) => (
                <circle
                  key={`${s.name}${x}`}
                  cx={x}
                  cy={y}
                  r={4}
                  fill={s.color}
                  stroke={SURFACE}
                  strokeWidth={2}
                />
              ))
            )}
            {cursor !== null && hits.length > 0 && (
              <path
                d={`M${Math.round(chart.x(cursor)) + 0.5},${chart.plot.top}V${chart.plot.bottom}`}
                stroke={AXIS}
              />
            )}
            {hits.map((hit) => (
              <circle
                key={hit.series.name}
                cx={hit.x}
                cy={hit.y}
                r={4.5}
                fill={hit.series.color}
                stroke={SURFACE}
                strokeWidth={2}
              />
            ))}
          </svg>
        )}
        {chart && cursor !== null && hits.length > 0 && (
          <Tooltip
            x={chart.x(cursor)}
            width={width}
            title={chart.xExact(cursor)}
            rows={hits.map((hit) => ({
              name: hit.series.name,
              color: hit.series.color,
              value: tooltipY?.(hit.value, hit.series) ?? (formatY ? formatY(hit.value) : exact(hit.value))
            }))}
          />
        )}
      </div>
      {chart && <DataTable series={shown} x={chart.xExact} />}
    </figure>
  );
}

export interface BarDatum {
  label: string;
  value: number;
  color?: string;
}
export interface BarChartProps extends FrameProps {
  /** One bar per category. */
  data?: readonly BarDatum[];
  /** Or grouped/stacked bars: every series has a point per category; `x` is a timestamp, number or label. */
  series?: readonly { name: string; color?: string; points: readonly { x: number | string; y: number }[] }[];
  stacked?: boolean;
  /** Bars grow to the right, labels on the left: for names and rankings. Only for single and stacked bars. */
  horizontal?: boolean;
  xType?: 'time' | 'number' | 'category';
  formatX?: (x: number | string) => string;
  formatY?: (y: number) => string;
  legend?: boolean;
  /** Values at the end of the bars, where they fit. Default: horizontal charts and up to 8 columns. */
  showValues?: boolean;
  /** Thickest a bar may get, px. */
  maxBar?: number;
  color?: string;
  onSelect?: (index: number) => void;
  empty?: ReactNode;
}

/** Columns or horizontal bars; single, grouped or stacked. */
export function BarChart({
  data,
  series,
  stacked = false,
  horizontal = false,
  xType,
  formatX,
  formatY,
  legend,
  showValues,
  maxBar = 24,
  color,
  height,
  className,
  label,
  onSelect,
  empty = 'No data yet'
}: BarChartProps): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const [hidden, toggle] = useHidden();
  const [active, setActive] = useState<number | null>(null);

  const groups = useMemo(
    () =>
      (
        series ?? [{ name: label ?? 'Value', points: (data ?? []).map((d) => ({ x: d.label, y: d.value })) }]
      ).map((s, i) => ({ ...s, color: ('color' in s ? s.color : undefined) ?? color ?? slot(i) })),
    [series, data, label, color]
  );
  const categories = useMemo(() => {
    const seen = new Set(groups.flatMap((s) => s.points.map((p) => p.x)));
    const list = [...seen];
    return list.every((x) => typeof x === 'number') ? list.sort((a, b) => Number(a) - Number(b)) : list;
  }, [groups]);
  const shown = groups.filter((s) => !hidden.has(s.name));
  const showLegend = legend ?? groups.length > 1;
  const total = height ?? (horizontal ? categories.length * 34 + (showLegend ? 24 : 0) : 240);
  const plotHeight = total - (showLegend ? 24 : 0);
  if (!categories.length)
    return (
      <Empty height={height ?? 160} className={className}>
        {empty}
      </Empty>
    );

  const time = xType ? xType === 'time' : typeof categories[0] === 'number' && categories[0] > 1e11;
  const gap = time && categories.length > 1 ? Number(categories[1]) - Number(categories[0]) : 0;
  const timeText = new Intl.DateTimeFormat(
    'en-US',
    gap && gap < 20 * 36e5
      ? { hour: 'numeric' }
      : gap > 27 * 864e5
        ? { month: 'short' }
        : { month: 'short', day: 'numeric' }
  );
  const xText =
    formatX ??
    ((x: number | string) => (time ? timeText.format(Number(x)).replace(/\u202f/g, ' ') : String(x)));
  const table = shown.map((s) => {
    const byX = new Map(s.points.map((p) => [p.x, p.y]));
    return categories.map((x) => byX.get(x) ?? 0);
  });
  const sums = categories.map((_, i) => ({
    up: table.reduce((sum, row) => sum + Math.max(0, row[i]), 0),
    down: table.reduce((sum, row) => sum + Math.min(0, row[i]), 0)
  }));
  const [lo, hi] = stacked
    ? [Math.min(...sums.map((s) => s.down)), Math.max(...sums.map((s) => s.up))]
    : extent(table.flat());
  const most = horizontal ? 4 : Math.max(2, Math.round(plotHeight / 52));
  const rows =
    lo >= 0
      ? wholeRows(
          most,
          hi,
          sums.map(({ up }) => up)
        )
      : most;
  const domain = niceDomain(lo, hi, rows, true);
  const largest = Math.max(Math.abs(domain[0]), Math.abs(domain[1]));
  const yText = formatY ?? ((value: number) => formatTick(value, largest));
  const values = showValues ?? (horizontal || categories.length <= 8);
  const single = shown.length === 1 || stacked;
  const colourOf = (s: number, i: number): string => (!series && data?.[i]?.color) || shown[s].color;

  let marks: React.JSX.Element | null = null;
  let tipX = 0;
  if (width && horizontal) {
    const names = categories.map(xText);
    const left = Math.min(width * 0.42, Math.max(...names.map(textWidth)) + 14);
    const pad = values ? Math.max(...sums.map((s) => textWidth(yText(s.up + s.down)))) + 12 : 8;
    const x = linear(lo >= 0 ? [0, Math.max(hi, 1e-9)] : domain, [left, width - pad]);
    const band = plotHeight / categories.length;
    const thick = Math.min(maxBar, band * 0.62);
    marks = (
      <>
        {names.map((name, i) => {
          let from = 0;
          const middle = band * (i + 0.5);
          const room = Math.floor((left - 14) / (FONT * 0.58));
          const drawn = shown.map((_, s) => s).filter((s) => table[s][i] !== 0);
          return (
            <g key={i} opacity={active === null || active === i ? 1 : 0.55}>
              <text x={left - 8} y={middle} dy='0.32em' textAnchor='end' fill='currentColor'>
                {name.length > room ? `${name.slice(0, Math.max(1, room - 1))}…` : name}
              </text>
              {drawn.map((s, k) => {
                const value = table[s][i];
                const [a, b] = [x(from), x(from + value)];
                from += value;
                const last = k === drawn.length - 1;
                return (
                  <path
                    key={s}
                    d={barPath(
                      Math.min(a, b),
                      middle - thick / 2,
                      Math.max(1, Math.abs(b - a) - (last ? 0 : 2)),
                      thick,
                      last ? (value < 0 ? 'left' : 'right') : 'none'
                    )}
                    fill={colourOf(s, i)}
                  />
                );
              })}
              {values && (
                <text
                  x={x(Math.max(0, sums[i].up)) + 6}
                  y={middle}
                  dy='0.32em'
                  fill={MUTED}
                  className='tabular-nums'
                >
                  {yText(sums[i].up + sums[i].down)}
                </text>
              )}
            </g>
          );
        })}
      </>
    );
    tipX = active === null ? 0 : x(sums[active].up / 2);
  } else if (width) {
    const marksY = ticks(domain[0], domain[1], rows);
    const left = Math.ceil(Math.max(...marksY.map((t) => textWidth(yText(t))), 14)) + 10;
    const plot = { left, right: width - 4, top: values ? 18 : 8, bottom: plotHeight - 22 };
    const y = linear(domain, [plot.bottom, plot.top]);
    const band = (plot.right - plot.left) / categories.length;
    const inner = Math.min(band * 0.72, single ? maxBar : (maxBar + 2) * shown.length);
    const each = single ? inner : (inner - 2 * (shown.length - 1)) / shown.length;
    const widest = Math.max(...categories.map((c) => textWidth(xText(c)))) + 10;
    const every = Math.max(1, Math.ceil(widest / band));
    const zero = y(0);
    marks = (
      <>
        {marksY.map((t) => (
          <g key={t}>
            <path d={`M${left},${Math.round(y(t)) + 0.5}H${plot.right}`} stroke={t === 0 ? AXIS : GRID} />
            <text x={left - 8} y={y(t)} dy='0.32em' textAnchor='end' fill={MUTED} className='tabular-nums'>
              {yText(t)}
            </text>
          </g>
        ))}
        {categories.map((category, i) => {
          const middle = plot.left + band * (i + 0.5);
          let [up, down] = [0, 0];
          const drawn = shown.map((_, s) => s).filter((s) => table[s][i] !== 0);
          return (
            <g key={i} opacity={active === null || active === i ? 1 : 0.55}>
              {drawn.map((s, k) => {
                const value = table[s][i];
                const base = stacked ? (value > 0 ? up : down) : 0;
                if (value > 0) up += value;
                else down += value;
                const [a, b] = [y(base), y(base + value)];
                const x = single ? middle - inner / 2 : middle - inner / 2 + s * (each + 2);
                const last =
                  !stacked || !drawn.slice(k + 1).some((other) => table[other][i] > 0 === value > 0);
                const space = stacked && !last ? 2 : 0;
                const h = Math.max(1, Math.abs(b - a) - space);
                return (
                  <path
                    key={s}
                    d={barPath(
                      x,
                      value > 0 ? b + space : a,
                      Math.max(1, each),
                      h,
                      last ? (value < 0 ? 'bottom' : 'top') : 'none'
                    )}
                    fill={colourOf(s, i)}
                  />
                );
              })}
              {values && single && sums[i].up > 0 && textWidth(yText(sums[i].up)) < band && (
                <text
                  x={middle}
                  y={y(stacked ? sums[i].up : table[0][i]) - 5}
                  textAnchor='middle'
                  fill={MUTED}
                >
                  {yText(sums[i].up)}
                </text>
              )}
              {i % every === 0 && (
                <text x={middle} y={plotHeight - 6} textAnchor='middle' fill={MUTED} className='tabular-nums'>
                  {xText(category)}
                </text>
              )}
            </g>
          );
        })}
        {domain[0] < 0 && <path d={`M${left},${Math.round(zero) + 0.5}H${plot.right}`} stroke={AXIS} />}
      </>
    );
    tipX = active === null ? 0 : plot.left + band * (active + 0.5);
  }

  const hit = (event: PointerEvent): void => {
    const frame = event.currentTarget.getBoundingClientRect();
    const count = categories.length;
    if (horizontal)
      return setActive(
        Math.max(0, Math.min(count - 1, Math.floor(((event.clientY - frame.top) / frame.height) * count)))
      );
    const labels = ticks(domain[0], domain[1], rows).map((t) => textWidth(yText(t)));
    const left = Math.ceil(Math.max(...labels, 14)) + 10;
    const at = ((event.clientX - frame.left) * width) / (frame.width || 1);
    const index = Math.floor(((at - left) / (width - 4 - left)) * count);
    setActive(index >= 0 && index < count ? index : null);
  };

  return (
    <figure className={cn('m-0 w-full', THEME, className)} style={{ height: total }} aria-label={label}>
      {showLegend && <Legend items={groups} hidden={hidden} onToggle={toggle} line={false} />}
      <div ref={box} className='relative w-full' style={{ height: plotHeight }}>
        {width > 0 && (
          <svg
            width={width}
            height={plotHeight}
            fontSize={FONT}
            role='img'
            aria-label={`${label ?? 'Bar chart'}: ${categories
              .slice(0, 24)
              .map((c, i) => `${xText(c)} ${yText(sums[i].up + sums[i].down)}`)
              .join(', ')}`}
            tabIndex={0}
            className={cn(
              'block touch-pan-y overflow-visible outline-none select-none focus-visible:outline-2 focus-visible:outline-current/40',
              onSelect && 'cursor-pointer'
            )}
            onPointerMove={hit}
            onPointerDown={hit}
            onPointerLeave={() => setActive(null)}
            onBlur={() => setActive(null)}
            onClick={() => active !== null && onSelect?.(active)}
            onKeyDown={(e) => {
              const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
              if (e.key === 'Enter' && active !== null) onSelect?.(active);
              if (!by) return;
              e.preventDefault();
              setActive(
                (active === null ? (by > 0 ? -1 : 0) : active) + by < 0
                  ? 0
                  : Math.min(categories.length - 1, (active ?? -1) + by)
              );
            }}
          >
            {marks}
          </svg>
        )}
        {active !== null && active < categories.length && (
          <Tooltip
            x={tipX}
            width={width}
            title={xText(categories[active])}
            rows={shown.map((s, i) => ({
              name: s.name,
              color: colourOf(i, active),
              value: formatY ? formatY(table[i][active]) : exact(table[i][active])
            }))}
          />
        )}
      </div>
    </figure>
  );
}

export interface DonutProps {
  data: readonly BarDatum[];
  size?: number;
  thickness?: number;
  /** In the middle: usually the total. */
  children?: ReactNode;
  format?: (value: number) => string;
  /** Names, values and shares beside the ring. */
  legend?: boolean;
  label?: string;
  className?: string;
}

/** Parts of a whole, at a glance. Past six parts the smallest are folded into "Other". */
export function Donut({
  data,
  size = 160,
  thickness = 18,
  children,
  format = exact,
  legend = true,
  label = 'Breakdown',
  className
}: DonutProps): React.JSX.Element {
  const [active, setActive] = useState<number | null>(null);
  const positive = data.map((d, i) => ({ ...d, color: d.color ?? slot(i) })).filter((d) => d.value > 0);
  const kept = positive.length > 6 ? [...positive].sort((a, b) => b.value - a.value).slice(0, 5) : positive;
  const rest = positive.filter((d) => !kept.includes(d)).reduce((sum, d) => sum + d.value, 0);
  const parts = rest
    ? [...positive.filter((d) => kept.includes(d)), { label: 'Other', value: rest, color: MUTED }]
    : kept;
  const total = parts.reduce((sum, d) => sum + d.value, 0);
  const share = (value: number): string => {
    const percent = (value / total) * 100;
    return percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;
  };
  const r = size / 2;
  // 2 px of surface between neighbours, as a fraction of the turn.
  const gap = parts.length > 1 ? 2 / (2 * Math.PI * (r - thickness / 2)) : 0;
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, d) => sum + d.value / total, 0));
  const current = active === null ? null : parts[active];

  return (
    <figure
      className={cn('m-0 flex flex-wrap items-center gap-x-6 gap-y-3', THEME, className)}
      aria-label={label}
    >
      <div className='relative shrink-0' style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          role='img'
          aria-label={`${label}: ${parts.map((d) => `${d.label} ${share(d.value)}`).join(', ')}`}
          onPointerLeave={() => setActive(null)}
        >
          {total > 0 ? (
            parts.map((part, i) => {
              const end = starts[i] + part.value / total;
              return (
                <path
                  key={part.label}
                  d={arcPath(
                    r,
                    r,
                    r,
                    r - thickness,
                    starts[i] + gap / 2,
                    Math.max(starts[i] + gap / 2 + 0.002, end - gap / 2)
                  )}
                  fill={part.color}
                  opacity={active === null || active === i ? 1 : 0.45}
                  onPointerEnter={() => setActive(i)}
                  onPointerDown={() => setActive(i)}
                />
              );
            })
          ) : (
            <circle cx={r} cy={r} r={r - thickness / 2} fill='none' stroke={GRID} strokeWidth={thickness} />
          )}
        </svg>
        <div
          className='pointer-events-none absolute grid place-items-center text-center leading-tight'
          style={{ inset: thickness + 4 }}
        >
          {current ? (
            <span className='min-w-0 max-w-full'>
              <span className='block text-base font-semibold'>{format(current.value)}</span>
              <span className='block truncate text-xs opacity-65'>{current.label}</span>
            </span>
          ) : (
            children
          )}
        </div>
      </div>
      {legend && parts.length > 0 && (
        <ul className='min-w-40 flex-1 text-sm'>
          {parts.map((part, i) => (
            <li
              key={part.label}
              className={cn('flex items-center gap-2 py-1', active !== null && active !== i && 'opacity-50')}
              onPointerEnter={() => setActive(i)}
              onPointerLeave={() => setActive(null)}
            >
              <span className='size-2.5 shrink-0 rounded-[3px]' style={{ background: part.color }} />
              <span className='min-w-0 flex-1 truncate'>{part.label}</span>
              <span className='tabular-nums'>{format(part.value)}</span>
              <span className='w-9 text-right text-xs tabular-nums opacity-60'>{share(part.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

export interface SparklineProps {
  values: readonly number[];
  /** Fills the width of its container by default. */
  width?: number;
  height?: number;
  color?: string;
  area?: boolean;
  strokeWidth?: number;
  /** Fixed range, so several sparklines can be compared. */
  domain?: Domain;
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/** A tiny trend without axes. */
export function Sparkline({
  values,
  width,
  height = 32,
  color,
  area,
  strokeWidth = 1.5,
  domain,
  label,
  className,
  style
}: SparklineProps): React.JSX.Element {
  const paths = useMemo(() => {
    const points = values.map((y, x) => ({ x, y: Number.isFinite(y) ? y : null }));
    const [lo, hi] = domain ?? extent(values.filter(Number.isFinite));
    const x = linear([0, Math.max(1, points.length - 1)], [0, 100]);
    const y = linear([lo, hi], [100, 0]);
    const runs = segments(downsample(points, 120), x, y).map((run) =>
      run.length === 1
        ? ([
            [0, run[0][1]],
            [100, run[0][1]]
          ] as [number, number][])
        : run
    );
    return {
      line: runs.map((run) => linePath(run)).join(''),
      area: runs.map((run) => `${linePath(run)}L${run[run.length - 1][0]},100L${run[0][0]},100z`).join('')
    };
  }, [values, domain]);
  const stroke = color ?? slot(0);
  return (
    <svg
      viewBox='0 0 100 100'
      preserveAspectRatio='none'
      width={width ?? '100%'}
      height={height}
      role='img'
      aria-label={label ?? 'Trend'}
      className={cn('block overflow-visible', THEME, className)}
      style={style}
    >
      {area && <path d={paths.area} fill={stroke} opacity={0.12} />}
      <path
        d={paths.line}
        fill='none'
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin='round'
        strokeLinecap='round'
        vectorEffect='non-scaling-stroke'
      />
    </svg>
  );
}
