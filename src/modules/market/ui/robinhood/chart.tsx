import { useContext, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { useSize } from '@/ui/gestures';
import { sessionAt } from '../../engine/calendar';
import { accentOf, LookContext, RANGES } from './kit';
import type { QuoteRange } from '@/contracts/mirror';

export interface Spot {
  at: number;
  price: number;
}

/**
 * The line of Robinhood: two pixels, no axes, no fill. Hours outside the regular session are paler, the dotted line is
 * where the day started. Touch it to see the past.
 */
export function PriceChart({
  points,
  base,
  up,
  range,
  height,
  loading,
  until,
  onScrub,
  label
}: {
  points: Spot[];
  /** Dotted line. */
  base?: number;
  up: boolean;
  range: QuoteRange;
  height: number;
  loading?: boolean;
  /** Right edge of the time axis, when the day is not over. */
  until?: number;
  onScrub?: (spot: Spot | null) => void;
  label: string;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const [at, setAt] = useState<number | null>(null);
  const { line } = accentOf(useContext(LookContext), up);
  const drawn = useMemo(() => {
    if (!width || points.length < 2) return null;
    const values = points.map((p) => p.price);
    const low = Math.min(...values, base ?? Infinity);
    const high = Math.max(...values, base ?? -Infinity);
    const span = high - low || Math.max(1, high * 0.01);
    const from = points[0].at;
    const to = Math.max(points[points.length - 1].at, until ?? 0);
    // Days differ in what was traded; only within a day is the distance in time what people expect to see.
    const x = (i: number): number =>
      range === '1D'
        ? ((points[i].at - from) / Math.max(1, to - from)) * (width - 6)
        : (i / (points.length - 1)) * (width - 6);
    const y = (value: number): number => 8 + (1 - (value - low) / span) * (height - 16);
    const runs: { bright: boolean; d: string }[] = [];
    points.forEach((p, i) => {
      const bright = range !== '1D' || sessionAt(p.at) === 'regular';
      const spot = `${x(i).toFixed(1)},${y(p.price).toFixed(1)}`;
      const run = runs[runs.length - 1];
      if (!run || run.bright !== bright)
        runs.push({
          bright,
          d: `${run ? `M${x(i - 1).toFixed(1)},${y(points[i - 1].price).toFixed(1)}L` : 'M'}${spot}`
        });
      else run.d += `L${spot}`;
    });
    return { x, y, runs, xs: points.map((_, i) => x(i)) };
  }, [points, base, width, height, range, until]);

  const scrub = (clientX: number | null): void => {
    if (!drawn || clientX === null) {
      setAt(null);
      onScrub?.(null);
      return;
    }
    const left = clientX - (box.current?.getBoundingClientRect().left ?? 0);
    const scale = (box.current?.getBoundingClientRect().width ?? width) / width || 1;
    let best = 0;
    drawn.xs.forEach((x, i) => {
      if (Math.abs(x - left / scale) < Math.abs(drawn.xs[best] - left / scale)) best = i;
    });
    if (best === at) return;
    setAt(best);
    onScrub?.(points[best]);
  };
  const spot = at !== null ? points[at] : undefined;
  const last = points.length - 1;

  return (
    <div
      ref={box}
      role='img'
      aria-label={label}
      className='relative w-full touch-pan-y select-none'
      style={{ height }}
      onPointerMove={(event) => (event.pointerType === 'mouse' || event.buttons) && scrub(event.clientX)}
      onPointerDown={(event) => scrub(event.clientX)}
      onPointerUp={(event) => event.pointerType !== 'mouse' && scrub(null)}
      onPointerCancel={() => scrub(null)}
      onPointerLeave={() => scrub(null)}
    >
      {drawn && (
        <svg width={width} height={height} className='block overflow-visible'>
          {base !== undefined && (
            <line
              x1={0}
              x2={width}
              y1={drawn.y(base)}
              y2={drawn.y(base)}
              stroke='var(--rh-muted)'
              strokeWidth={1.5}
              strokeDasharray='0.1 6'
              strokeLinecap='round'
              opacity={0.7}
            />
          )}
          {drawn.runs.map(({ bright, d }, i) => (
            <path
              key={i}
              d={d}
              fill='none'
              stroke={line}
              strokeWidth={2}
              strokeLinejoin='round'
              strokeLinecap='round'
              opacity={bright ? 1 : 0.5}
            />
          ))}
          {spot ? (
            <g>
              <line x1={drawn.xs[at!]} x2={drawn.xs[at!]} y1={20} y2={height} stroke='var(--rh-muted)' />
              <circle
                cx={drawn.xs[at!]}
                cy={drawn.y(spot.price)}
                r={5}
                fill={line}
                stroke='var(--rh-bg)'
                strokeWidth={2}
              />
              <text
                x={Math.min(width - 48, Math.max(48, drawn.xs[at!]))}
                y={11}
                textAnchor='middle'
                fontSize={11}
                fill='var(--rh-muted)'
              >
                {when(spot.at, range)}
              </text>
            </g>
          ) : (
            range === '1D' && (
              <circle cx={drawn.xs[last]} cy={drawn.y(points[last].price)} r={3} fill={line} />
            )
          )}
        </svg>
      )}
      {!drawn && (
        <div className='grid h-full place-items-center text-[13px] text-(--rh-muted)'>
          {loading ? (
            <span className='h-px w-full animate-pulse bg-(--rh-edge)' />
          ) : (
            'No chart available right now'
          )}
        </div>
      )}
    </div>
  );
}

const when = (at: number, range: QuoteRange): string => {
  const date = new Date(at);
  if (range === '1D') return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (range === '1W' || range === '1M')
    return date
      .toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
      .toUpperCase();
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
};

export function Ranges({
  value,
  onChange,
  aside
}: {
  value: QuoteRange;
  onChange: (range: QuoteRange) => void;
  aside?: React.ReactNode;
}): React.JSX.Element {
  const { app } = useContext(LookContext);
  return (
    <div
      role='tablist'
      aria-label='Time range'
      className={cn(
        'flex items-center text-[12px] font-bold',
        app
          ? 'justify-between px-5 @3xl:justify-start @3xl:gap-6 @3xl:px-0'
          : 'justify-between px-6 @3xl:justify-start @3xl:gap-5 @3xl:border-b @3xl:border-(--rh-line) @3xl:px-0'
      )}
    >
      {RANGES.map(({ id }) => (
        <button
          key={id}
          type='button'
          role='tab'
          aria-selected={id === value}
          onClick={() => onChange(id)}
          className={cn(
            'text-(--rh-accent)',
            id === value ? 'rounded-[6px] bg-(--rh-accent) text-(--rh-on)' : '',
            'h-6 px-2',
            !app &&
              '@3xl:h-11 @3xl:rounded-none @3xl:border-b-2 @3xl:border-transparent @3xl:bg-transparent @3xl:px-0 @3xl:text-[13px] @3xl:tracking-[1px] @3xl:text-(--rh-text) @3xl:aria-selected:border-(--rh-accent) @3xl:aria-selected:text-(--rh-accent)'
          )}
        >
          {id === 'ALL' && !app ? 'MAX' : id}
        </button>
      ))}
      {aside && <span className='ml-auto hidden @3xl:block'>{aside}</span>}
    </div>
  );
}
