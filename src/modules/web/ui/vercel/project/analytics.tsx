import { useState } from 'react';
import cn from 'clsx';
import { ChartLine, ExternalLink } from 'lucide-react';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { compact, count } from '@/ui/format';
import { useTraffic } from '../../../engine';
import { usePlan } from '../engine/plan';
import { Button, ring, Select } from '../kit/controls';
import { Card, Empty, Modal, Pill } from '../kit/surface';
import { publicHost, useNav } from '../nav';
import type { HostingProject, VisitBucket } from '@/contracts/web';

const RANGES = [
  { value: '1', label: 'Last 24 Hours', ms: DAY, buckets: 24, pro: false },
  { value: '7', label: 'Last 7 Days', ms: 7 * DAY, buckets: 28, pro: false },
  { value: '30', label: 'Last 30 Days', ms: 30 * DAY, buckets: 30, pro: false },
  { value: '90', label: 'Last 3 Months', ms: 90 * DAY, buckets: 45, pro: true }
] as const;
type Range = (typeof RANGES)[number]['value'];

const COUNTRY = new Intl.DisplayNames('en', { type: 'region' });
const countryName = (code: string): string => {
  try {
    return COUNTRY.of(code) ?? code;
  } catch {
    return code;
  }
};
const flag = (code: string): string =>
  /^[A-Z]{2}$/.test(code)
    ? String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
    : '';

type Row = [name: string, value: number];
const ranked = (counts: Record<string, number> | undefined): Row[] =>
  Object.entries(counts ?? {})
    .filter(([, n]) => n >= 1)
    .sort((a, b) => b[1] - a[1]);

function Panel({
  title,
  unit,
  rows,
  name = (key) => key,
  mark,
  onOpen
}: {
  title: string;
  unit: string;
  rows: Row[];
  name?: (key: string) => string;
  mark?: (key: string) => string;
  onOpen?: (key: string) => void;
}): React.JSX.Element {
  const [all, setAll] = useState(false);
  const top = rows[0]?.[1] ?? 1;
  const line = ([key, value]: Row): React.JSX.Element => {
    const inside = (
      <>
        <span
          aria-hidden
          className='absolute inset-y-0 left-0 rounded-md bg-(--hover)'
          style={{ width: `${(value / top) * 100}%` }}
        />
        <span className='relative min-w-0 flex-1 truncate'>
          {mark && <span className='mr-2'>{mark(key)}</span>}
          {name(key)}
        </span>
        <span className='relative tabular-nums'>{compact(value)}</span>
      </>
    );
    const look = 'relative flex h-9 w-full items-center gap-3 rounded-md px-3 text-left';
    return onOpen ? (
      <button
        key={key}
        type='button'
        onClick={() => onOpen(key)}
        className={cn(ring, look, 'hover:text-(--blue-ink)')}
      >
        {inside}
      </button>
    ) : (
      <div key={key} className={look}>
        {inside}
      </div>
    );
  };
  return (
    <Card className='flex min-h-64 flex-col'>
      <header className='flex h-12 items-center justify-between border-b border-(--edge) px-5'>
        <h2 className='font-medium'>{title}</h2>
        <span className='text-xs text-(--muted) uppercase'>{unit}</span>
      </header>
      <div className='flex-1 space-y-1 p-2'>
        {rows.slice(0, 7).map(line)}
        {!rows.length && <p className='py-16 text-center text-(--muted)'>No data in this time.</p>}
      </div>
      {rows.length > 7 && (
        <div className='pb-4 text-center'>
          <Button look='secondary' size='small' className='rounded-full!' onClick={() => setAll(true)}>
            View All
          </Button>
        </div>
      )}
      <Modal open={all} onClose={() => setAll(false)} title={title} wide>
        <div className='space-y-1'>{rows.slice(0, 200).map(line)}</div>
      </Modal>
    </Card>
  );
}

const change = (now: number, before: number): number | null =>
  before >= 1 ? Math.round(((now - before) / before) * 100) : null;
const bounceRate = (t: VisitBucket): number => (t.visitors ? ((t.bounces ?? 0) / t.visitors) * 100 : 0);

export function AnalyticsPage({ project }: { project: HostingProject }): React.JSX.Element {
  const { go, team } = useNav();
  const { plan } = usePlan();
  const [range, setRange] = useState<Range>('7');
  const [metric, setMetric] = useState<'visitors' | 'pageviews' | 'bounce'>('visitors');
  const [asked, setAsked] = useState(false);
  const { ms, buckets } = RANGES.find(({ value }) => value === range)!;
  const { series, totals } = useTraffic(project.id, ms, buckets);
  const before = useTraffic(project.id, ms * 2, 2).series[0];
  const online = Math.round(useTraffic(project.id, 5 * MINUTE, 1).totals.visitors);
  const host = publicHost(project);

  if (!project.productionId && !totals.pageviews)
    return (
      <Empty icon={<ChartLine size={24} />} title='Web Analytics'>
        Visitors, pages and referrers appear here after the first production deployment.
      </Empty>
    );

  const tabs = [
    {
      id: 'visitors',
      name: 'Visitors',
      value: count(totals.visitors),
      delta: change(totals.visitors, before?.visitors ?? 0),
      good: 1
    },
    {
      id: 'pageviews',
      name: 'Page Views',
      value: count(totals.pageviews),
      delta: change(totals.pageviews, before?.pageviews ?? 0),
      good: 1
    },
    {
      id: 'bounce',
      name: 'Bounce Rate',
      value: `${Math.round(bounceRate(totals))}%`,
      delta: before?.visitors ? Math.round(bounceRate(totals) - bounceRate(before)) : null,
      good: -1
    }
  ] as const;
  return (
    <>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-3'>
        <h1 className='text-2xl font-semibold tracking-[-0.04em]'>Web Analytics</h1>
        <span className='order-3 flex min-w-0 basis-full items-center gap-2 text-(--muted) @2xl:order-none @2xl:flex-1 @2xl:basis-0'>
          <button
            type='button'
            onClick={() => openUrl(`https://${host}`, { newTab: true })}
            className={cn(ring, 'flex min-w-0 items-center gap-1 rounded-sm hover:text-(--ink)')}
          >
            <span className='truncate'>{host}</span> <ExternalLink size={13} className='shrink-0' />
          </button>
          <span className='flex shrink-0 items-center gap-1.5'>
            <span className={cn('size-2 rounded-full', online ? 'bg-(--good)' : 'bg-(--faint)')} />
            {count(online)} online
          </span>
        </span>
        <Select
          label='Time'
          value={range}
          onChange={(value) =>
            RANGES.find((r) => r.value === value)!.pro && plan === 'hobby' ? setAsked(true) : setRange(value)
          }
          options={RANGES.map(({ value, label, pro }) => ({
            value,
            label:
              pro && plan === 'hobby' ? (
                <span className='flex items-center gap-2'>
                  {label} <Pill tone='blue'>Pro</Pill>
                </span>
              ) : (
                label
              )
          }))}
          className='ml-auto min-w-40'
        />
      </div>
      <Card className='mt-6 overflow-hidden'>
        <div
          role='tablist'
          aria-label='Metric'
          className='grid grid-cols-3 border-b border-(--edge) @3xl:flex'
        >
          {tabs.map(({ id, name, value, delta, good }) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={metric === id}
              onClick={() => setMetric(id)}
              className={cn(
                ring,
                'min-w-0 border-r border-b-2 border-r-(--edge) px-3 py-4 text-left last:border-r-0 @3xl:min-w-52 @3xl:px-6 @3xl:last:border-r',
                metric === id ? 'border-b-(--ink) bg-(--card)' : 'border-b-transparent hover:bg-(--hover)'
              )}
            >
              <span className='block truncate text-[13px] text-(--muted)'>{name}</span>
              <span className='mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1'>
                <span className='text-xl font-semibold tracking-[-0.03em] tabular-nums @3xl:text-[28px] @3xl:leading-9'>
                  {value}
                </span>
                {delta !== null && (
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-xs font-medium',
                      delta === 0
                        ? 'bg-(--fill) text-(--muted)'
                        : delta * good > 0
                          ? 'bg-[#45a557]/15 text-(--green-ink)'
                          : 'bg-(--red-soft) text-(--red-ink)'
                    )}
                  >
                    {delta > 0 && '+'}
                    {delta}%
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        <div className='p-3 @3xl:p-5'>
          <LineChart
            label={tabs.find(({ id }) => id === metric)!.name}
            height={300}
            area
            yZero
            xType='time'
            series={[
              {
                name: tabs.find(({ id }) => id === metric)!.name,
                color: 'var(--chart-1)',
                points: series.map((b) => ({
                  x: b.at,
                  y: metric === 'bounce' ? bounceRate(b) : Math.round(b[metric])
                }))
              }
            ]}
            formatX={(x) =>
              new Date(x).toLocaleString(
                'en-US',
                ms <= DAY ? { hour: 'numeric' } : { month: 'short', day: 'numeric' }
              )
            }
            formatY={(y) => (metric === 'bounce' ? `${Math.round(y)}%` : compact(y))}
            tooltipX={(x) =>
              new Date(x).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                ...(ms / buckets < DAY - HOUR && { hour: 'numeric' })
              })
            }
          />
        </div>
      </Card>
      <div className='mt-6 grid gap-6 @3xl:grid-cols-2'>
        <Panel
          title='Pages'
          unit='Page views'
          rows={ranked(totals.pages)}
          onOpen={(path) => openUrl(`https://${host}${path}`, { newTab: true })}
        />
        <Panel
          title='Referrers'
          unit='Visitors'
          rows={ranked(totals.referrers)}
          name={(key) => key || 'Direct'}
        />
        <Panel
          title='Countries'
          unit='Visitors'
          rows={ranked(totals.countries)}
          name={countryName}
          mark={flag}
        />
      </div>
      <Modal
        open={asked}
        onClose={() => setAsked(false)}
        title='Longer reporting window'
        text='The Hobby plan shows the last 30 days. Upgrade to Pro to look further back.'
        action='Upgrade to Pro'
        onAction={() => go(team('settings/billing'))}
      />
    </>
  );
}
