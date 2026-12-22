import { useState } from 'react';
import cn from 'clsx';
import { HOUR, MINUTE } from '@/kernel/clock';
import { LineChart } from '@/ui/charts';
import { useSeries, useTelemetry } from '../../engine';
import { CHART_COLOURS, Card } from './kit';
import type { Machine, TelemetryMetric } from '@/contracts/compute';

const SPANS = [
  ['15m', 15 * MINUTE],
  ['1h', HOUR],
  ['6h', 6 * HOUR],
  ['24h', 24 * HOUR]
] as const;

const percent = (y: number): string => `${Math.round(y)}%`;
const CHARTS: {
  title: string;
  metrics: [TelemetryMetric, string][];
  unit: (y: number) => string;
  max?: number;
}[] = [
  { title: 'GPU Utilization', metrics: [['gpu', 'GPU']], unit: percent, max: 100 },
  { title: 'GPU Memory', metrics: [['vram', 'VRAM']], unit: percent, max: 100 },
  { title: 'GPU Temperature', metrics: [['temperature', 'Temperature']], unit: (y) => `${Math.round(y)}°C` },
  { title: 'GPU Power', metrics: [['power', 'Power']], unit: (y) => `${Math.round(y)} W` },
  {
    title: 'CPU and Memory',
    metrics: [
      ['cpu', 'CPU'],
      ['ram', 'RAM']
    ],
    unit: percent,
    max: 100
  },
  {
    title: 'Network',
    metrics: [
      ['netIn', 'In'],
      ['netOut', 'Out']
    ],
    unit: (y) => `${y >= 1000 ? `${(y / 1000).toFixed(1)} Gb/s` : `${Math.round(y)} Mb/s`}`
  }
];

function Chart({
  pod,
  span,
  title,
  metrics,
  unit,
  max
}: (typeof CHARTS)[number] & { pod: Machine; span: number }): React.JSX.Element {
  const first = useSeries(pod.id, metrics[0][0], span);
  const second = useSeries(metrics[1] ? pod.id : undefined, metrics[1]?.[0] ?? 'cpu', span);
  return (
    <Card className={cn('p-3', CHART_COLOURS)}>
      <h3 className='mb-1 text-[13px] text-neutral-300'>{title}</h3>
      <LineChart
        label={title}
        height={150}
        area={!metrics[1]}
        yZero
        yDomain={max ? [0, max] : undefined}
        formatY={unit}
        series={metrics.map(([, name], i) => ({ name, points: i ? second : first }))}
      />
    </Card>
  );
}

export function TelemetryTab({ pod }: { pod: Machine }): React.JSX.Element {
  const [span, setSpan] = useState<number>(HOUR);
  const now = useTelemetry(pod.id);
  return (
    <>
      {now && now.gpus.length > 0 && (
        <Card className='overflow-x-auto'>
          <table className='w-full text-left text-[13px] tabular-nums'>
            <thead className='text-xs text-neutral-500'>
              <tr>
                {['GPU', 'Utilization', 'Memory', 'Temp', 'Power'].map((h) => (
                  <th key={h} className='px-3 py-2 font-normal'>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {now.gpus.map((g) => (
                <tr key={g.index} className='border-t border-(--rp-line)'>
                  <td className='px-3 py-1.5 text-neutral-400'>{g.index}</td>
                  {g.dead ? (
                    <td colSpan={4} className='px-3 py-1.5 text-red-400'>
                      Not responding
                    </td>
                  ) : (
                    <>
                      <td className='px-3 py-1.5'>{Math.round(g.utilization)}%</td>
                      <td className='px-3 py-1.5 whitespace-nowrap'>
                        {(g.memoryUsedMiB / 1024).toFixed(1)} / {Math.round(g.memoryTotalMiB / 1024)} GB
                      </td>
                      <td className='px-3 py-1.5'>{Math.round(g.temperatureC)}°C</td>
                      <td className='px-3 py-1.5 whitespace-nowrap'>
                        {Math.round(g.powerWatts)} / {g.powerLimitWatts} W
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <div role='radiogroup' aria-label='Time range' className='flex gap-1'>
        {SPANS.map(([label, ms]) => (
          <button
            key={label}
            type='button'
            role='radio'
            aria-checked={span === ms}
            onClick={() => setSpan(ms)}
            className={cn(
              'h-7 rounded-[4px] px-2.5 text-xs',
              span === ms ? 'bg-(--rp-raised) text-neutral-50' : 'text-neutral-400 hover:text-neutral-50'
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <div className='grid grid-cols-1 gap-3 @2xl:grid-cols-2'>
        {CHARTS.map((chart) => (
          <Chart key={chart.title} pod={pod} span={span} {...chart} />
        ))}
      </div>
    </>
  );
}
