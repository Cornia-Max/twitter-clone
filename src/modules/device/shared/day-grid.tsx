import { useMemo, useRef } from 'react';
import cn from 'clsx';
import { Virtuoso } from 'react-virtuoso';
import { useSize } from '@/ui/gestures';
import type { ReactNode } from 'react';
import type { Ms } from '@/contracts/common';

export type DayRow<T> = { head: Ms; day: T[] } | { row: T[]; big?: boolean };

const midnight = (at: Ms): Ms => new Date(at).setHours(0, 0, 0, 0);

/** Newest first, cut into days and rows. `feature` starts a day with one large tile beside two small ones. */
export function dayRows<T>(items: T[], atOf: (item: T) => Ms, columns: number, feature = false): DayRow<T>[] {
  const sorted = [...items].sort((a, b) => atOf(b) - atOf(a));
  const rows: DayRow<T>[] = [];
  for (const [head, day] of Map.groupBy(sorted, (item) => midnight(atOf(item)))) {
    rows.push({ head, day });
    const big = feature && columns === 3 && day.length >= 3;
    if (big) rows.push({ row: day.slice(0, 3), big });
    for (let i = big ? 3 : 0; i < day.length; i += columns) rows.push({ row: day.slice(i, i + columns) });
  }
  return rows;
}

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long' });
const DATE = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const DATE_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** 'Today', 'Yesterday', 'Friday', 'Tue, Dec 8', 'Nov 2, 2025'. */
export function dayName(at: Ms, now: Ms): string {
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return WEEKDAY.format(at);
  return new Date(at).getFullYear() === new Date(now).getFullYear() ? DATE.format(at) : DATE_YEAR.format(at);
}

/** A grid of square tiles by day; only what is on screen exists. Fills its parent and scrolls. */
export function DayGrid<T>({
  items,
  atOf,
  keyOf,
  gap,
  tile = 128,
  feature,
  top,
  renderHead,
  renderTile
}: {
  items: T[];
  atOf: (item: T) => Ms;
  keyOf: (item: T) => string;
  gap: number;
  /** About how wide a tile is; never fewer than three in a row. */
  tile?: number;
  feature?: boolean;
  /** Scrolls with the grid, above it. */
  top?: ReactNode;
  renderHead: (at: Ms, day: T[]) => ReactNode;
  renderTile: (item: T) => ReactNode;
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const { width } = useSize(box);
  const columns = Math.max(3, Math.round(width / tile));
  const rows = useMemo(() => dayRows(items, atOf, columns, feature), [items, atOf, columns, feature]);
  return (
    <div ref={box} className='min-h-0 flex-1'>
      {width > 0 && (
        <Virtuoso
          className='thin-scrollbar'
          style={{ height: '100%' }}
          data={rows}
          increaseViewportBy={400}
          context={{ top }}
          components={{ Header: DayGridTop, Footer: DayGridEnd }}
          itemContent={(_, row) =>
            'head' in row ? (
              renderHead(row.head, row.day)
            ) : (
              <div
                className='grid'
                style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap, paddingBottom: gap }}
              >
                {row.row.map((item, i) => (
                  <div
                    key={keyOf(item)}
                    className={cn('relative', row.big && i === 0 ? 'col-span-2 row-span-2' : 'aspect-square')}
                  >
                    {renderTile(item)}
                  </div>
                ))}
              </div>
            )
          }
        />
      )}
    </div>
  );
}
const DayGridTop = ({ context }: { context?: { top?: ReactNode } }): React.JSX.Element => <>{context?.top}</>;
const DayGridEnd = (): React.JSX.Element => <div className='h-24' />;
