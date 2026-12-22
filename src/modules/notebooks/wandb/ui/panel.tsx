import { memo, useRef, useState } from 'react';
import cn from 'clsx';
import { Download, EllipsisVertical, Maximize2 } from 'lucide-react';
import { LineChart } from '@/ui/charts';
import { duration, fullDate } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { useSize } from '@/ui/gestures';
import { saveDownload } from '../../colab/engine/helpers';
import { showValue, smooth } from '../engine/series';
import { FOCUS, MENU, MENU_ITEM, MENU_LINE, Modal } from './kit';
import type { Line, Smoothing, XAxis } from '../engine/series';

const AXIS: Record<XAxis, string> = { step: 'Step', relative: 'Time', wall: 'Wall Time' };
const axisText = (axis: XAxis, x: number): string =>
  axis === 'step' ? String(Math.round(x)) : axis === 'wall' ? fullDate(x) : duration(x * 1000);

export interface ChartProps {
  title: string;
  lines: Line[];
  axis: XAxis;
  smoothing?: Smoothing;
  amount?: number;
  showRaw?: boolean;
  logY?: boolean;
  empty?: string;
  yDomain?: [number, number];
}

function Plot({
  title,
  lines,
  axis,
  smoothing = 'none',
  amount = 0,
  showRaw,
  logY,
  empty,
  yDomain,
  height
}: ChartProps & { height: number }): React.JSX.Element {
  const smoothed = smoothing !== 'none' && amount > 0;
  const series = lines.flatMap(({ name, color, points }) => [
    ...(smoothed && showRaw
      ? [{ name: `${name} (raw)`, color: `color-mix(in srgb, ${color} 28%, transparent)`, points }]
      : []),
    { name, color, points: smooth(points, smoothing, amount) }
  ]);
  return (
    <LineChart
      series={series}
      height={height}
      legend={false}
      yLog={logY}
      yDomain={yDomain}
      xType={axis === 'wall' ? 'time' : 'number'}
      strokeWidth={1.5}
      // Steps are whole numbers; a run of two steps has nothing to say between them.
      formatX={axis === 'wall' ? undefined : (x) => (axis === 'step' && x % 1 ? '' : axisText(axis, x))}
      tooltipX={(x) => axisText(axis, x)}
      tooltipY={(y) => showValue(y)}
      xLabel={AXIS[axis]}
      label={title}
      empty={empty ?? 'No data for the visible runs'}
    />
  );
}

/** One chart of a workspace. */
export const ChartPanel = memo(function ChartPanel({
  onLog,
  onRemove,
  ...chart
}: ChartProps & { onLog?: () => void; onRemove?: () => void }): React.JSX.Element {
  const [large, setLarge] = useState(false);
  const { title, lines } = chart;
  const csv = (): void => {
    const rows = lines.flatMap(({ name, points }) =>
      points.map(({ x, y }) => `"${name.replace(/"/g, '""')}",${x},${y}`)
    );
    void saveDownload(
      `${title.replace(/\W+/g, '_')}.csv`,
      new TextEncoder().encode(`run,${AXIS[chart.axis].toLowerCase()},value\n${rows.join('\n')}\n`)
    );
  };
  const legend = (limit: number) => (
    <ul className='flex flex-wrap justify-center gap-x-3 px-3 text-xs leading-[18px]'>
      {lines.slice(0, limit).map(({ id, name, color, runs }) => (
        <li key={id} className='flex max-w-full items-center gap-1.5 text-(--w-quiet)'>
          <span className='h-0.5 w-3 shrink-0' style={{ background: color }} />
          <span className='truncate'>
            {name}
            {runs > 1 && ` (${runs})`}
          </span>
        </li>
      ))}
      {lines.length > limit && <li className='text-(--w-faint)'>+ {lines.length - limit} more</li>}
    </ul>
  );
  return (
    <section
      aria-label={title}
      className='group/panel relative flex h-[300px] min-w-0 flex-col rounded-md border border-(--w-edge) bg-(--w-card) pt-2.5 pb-1'
    >
      <h3 className='truncate px-14 text-center text-sm leading-[18px] font-semibold text-(--w-strong)'>
        {title}
      </h3>
      <div className='mt-1 min-h-[18px]'>{legend(4)}</div>
      <div className='min-h-0 flex-1 px-2'>
        <Fill>{(height) => <Plot {...chart} height={height} />}</Fill>
      </div>
      <div className='absolute top-1 right-1 flex rounded bg-(--w-card) @3xl:opacity-0 @3xl:group-focus-within/panel:opacity-100 @3xl:group-hover/panel:opacity-100'>
        <button
          type='button'
          aria-label={`Enlarge ${title}`}
          className={cn('grid size-7 place-items-center rounded hover:bg-(--w-grey)', FOCUS)}
          onClick={() => setLarge(true)}
        >
          <Maximize2 size={15} />
        </button>
        <Menu
          align='end'
          label={`Actions for ${title}`}
          className={MENU}
          itemClassName={MENU_ITEM}
          dividerClassName={MENU_LINE}
          trigger={
            <button
              type='button'
              aria-label={`Actions for ${title}`}
              className={cn('grid size-7 place-items-center rounded hover:bg-(--w-grey)', FOCUS)}
            >
              <EllipsisVertical size={16} />
            </button>
          }
          items={[
            onLog && { label: 'Logarithmic Y axis', checked: Boolean(chart.logY), onSelect: onLog },
            { label: 'Export as CSV', icon: <Download size={16} />, onSelect: csv, disabled: !lines.length },
            onRemove && 'divider',
            onRemove && { label: 'Remove panel', onSelect: onRemove, danger: true }
          ]}
        />
      </div>
      {large && (
        <Modal title={title} className='w-[1100px]' onClose={() => setLarge(false)}>
          {legend(24)}
          <div className='mt-3 h-[min(520px,60cqh)]'>
            <Fill>{(height) => <Plot {...chart} height={height} />}</Fill>
          </div>
        </Modal>
      )}
    </section>
  );
});

function Fill({ children }: { children: (height: number) => React.JSX.Element }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const { height } = useSize(ref);
  return (
    <div ref={ref} className='h-full min-h-0 overflow-hidden'>
      {height > 40 && children(Math.floor(height))}
    </div>
  );
}
