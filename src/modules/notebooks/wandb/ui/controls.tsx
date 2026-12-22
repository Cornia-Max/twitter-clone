import { useState } from 'react';
import cn from 'clsx';
import { ArrowUpDown, Group, ListFilter, Plus, Settings, X } from 'lucide-react';
import { Popover } from '@/ui/popover';
import { columnsOf } from '../engine/series';
import { setView } from '../engine/state';
import { Button, Count, FIELD, Input, POPOVER } from './kit';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Run } from '../engine/runs';
import type { Filter, Smoothing, WorkspaceView, XAxis } from '../engine/series';

export interface ControlProps {
  project: string;
  view: WorkspaceView;
  runs: Run[];
  /** Icons only, where there is little room. */
  small?: boolean;
}

function Drop({
  icon,
  label,
  count,
  small,
  children
}: {
  icon: LucideIcon;
  label: string;
  count?: number;
  small?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const [anchor, setAnchor] = useState<Element | null>(null);
  return (
    <>
      <Button
        icon={icon}
        aria-label={label}
        title={label}
        aria-expanded={Boolean(anchor)}
        className={cn(count ? 'bg-(--w-on)! text-(--w-on-text)!' : '')}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        {small ? (
          count ? (
            <Count>{count}</Count>
          ) : null
        ) : (
          <>
            {label}
            {count ? <Count>{count}</Count> : null}
          </>
        )}
      </Button>
      <Popover
        open={Boolean(anchor)}
        anchor={anchor}
        onClose={() => setAnchor(null)}
        role='dialog'
        label={label}
        align='start'
        className={cn(POPOVER, 'w-[380px]')}
      >
        {children}
      </Popover>
    </>
  );
}

const NAMES: Record<string, string> = {
  name: 'Name',
  state: 'State',
  created: 'Created',
  runtime: 'Runtime',
  group: 'Group'
};
export const columnName = (key: string): string => NAMES[key] ?? key.replace(/^(config|summary)\./, '');
const label = (key: string): string =>
  key.includes('.')
    ? `${key.startsWith('config') ? 'config' : 'summary'}: ${columnName(key)}`
    : columnName(key);

function KeySelect({
  value,
  keys,
  onChange,
  name
}: {
  value: string;
  keys: string[];
  onChange: (key: string) => void;
  name: string;
}): React.JSX.Element {
  return (
    <select
      aria-label={name}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className={cn(FIELD, 'flex-1')}
    >
      {keys.map((key) => (
        <option key={key} value={key}>
          {label(key)}
        </option>
      ))}
    </select>
  );
}

export function FilterControl({ project, view, runs, small }: ControlProps): React.JSX.Element {
  const keys = ['name', 'state', ...columnsOf(runs)];
  const set = (filters: Filter[]): void => setView(project, { filters });
  const patch = (i: number, change: Partial<Filter>): void =>
    set(view.filters.map((item, k) => (k === i ? { ...item, ...change } : item)));
  return (
    <Drop icon={ListFilter} label='Filter' count={view.filters.length} small={small}>
      {!view.filters.length && <p className='mb-3 text-(--w-quiet)'>Show only runs that match every rule.</p>}
      {view.filters.map((filter, i) => (
        <div key={i} className='mb-2 flex gap-1.5'>
          <KeySelect name='Column' value={filter.key} keys={keys} onChange={(key) => patch(i, { key })} />
          <select
            aria-label='Comparison'
            value={filter.op}
            onChange={(event) => patch(i, { op: event.target.value as Filter['op'] })}
            className={cn(FIELD, 'w-14! shrink-0')}
          >
            {['=', '!=', '>', '<'].map((op) => (
              <option key={op}>{op}</option>
            ))}
          </select>
          <Input
            aria-label='Value'
            value={filter.value}
            onChange={(event) => patch(i, { value: event.target.value })}
            className='w-24! shrink-0'
          />
          <Button
            tone='plain'
            icon={X}
            aria-label='Remove filter'
            onClick={() => set(view.filters.filter((_, k) => k !== i))}
          />
        </div>
      ))}
      <Button
        icon={Plus}
        onClick={() => set([...view.filters, { key: 'state', op: '=', value: 'finished' }])}
      >
        Add filter
      </Button>
    </Drop>
  );
}

export function GroupControl({ project, view, runs, small }: ControlProps): React.JSX.Element {
  const keys = ['', 'group', 'state', ...columnsOf(runs).filter((key) => key.startsWith('config.'))];
  return (
    <Drop icon={Group} label='Group' count={view.group ? 1 : 0} small={small}>
      <label className='grid gap-1 text-sm font-semibold'>
        Group runs by
        <select
          value={view.group}
          onChange={(event) => setView(project, { group: event.target.value })}
          className={cn(FIELD, 'font-normal')}
        >
          {keys.map((key) => (
            <option key={key} value={key}>
              {key ? label(key) : 'Nothing'}
            </option>
          ))}
        </select>
      </label>
      <p className='mt-3 text-sm text-(--w-quiet)'>
        Charts then show one line for each group: the mean of its runs.
      </p>
    </Drop>
  );
}

export function SortControl({ project, view, runs, small }: ControlProps): React.JSX.Element {
  return (
    <Drop icon={ArrowUpDown} label='Sort' small={small}>
      <div className='flex gap-2'>
        <KeySelect
          name='Sort by'
          value={view.sort.key}
          keys={['name', 'state', ...columnsOf(runs)]}
          onChange={(key) => setView(project, { sort: { ...view.sort, key } })}
        />
        <select
          aria-label='Order'
          value={view.sort.desc ? 'desc' : 'asc'}
          onChange={(event) =>
            setView(project, { sort: { ...view.sort, desc: event.target.value === 'desc' } })
          }
          className={cn(FIELD, 'w-36! shrink-0')}
        >
          <option value='asc'>Ascending</option>
          <option value='desc'>Descending</option>
        </select>
      </div>
    </Drop>
  );
}

const AXES: [XAxis, string][] = [
  ['step', 'Step'],
  ['relative', 'Relative Time (Process)'],
  ['wall', 'Wall Time']
];
const SMOOTHING: [Smoothing, string][] = [
  ['none', 'No smoothing'],
  ['time', 'Time weighted EMA'],
  ['gaussian', 'Gaussian'],
  ['average', 'Running average']
];

/** The gear of a workspace: what holds for all of its charts. */
export function ChartSettings({
  project,
  view
}: {
  project: string;
  view: WorkspaceView;
}): React.JSX.Element {
  const set = (patch: Partial<WorkspaceView>): void => setView(project, patch);
  const on = view.smoothing !== 'none';
  return (
    <Drop icon={Settings} label='Settings' small>
      <h2 className='mb-3 text-lg font-semibold text-(--w-strong)'>Line plots</h2>
      <div className='grid gap-4'>
        <label className='grid gap-1 text-sm font-semibold'>
          X axis
          <select
            value={view.xAxis}
            onChange={(event) => set({ xAxis: event.target.value as XAxis })}
            className={cn(FIELD, 'font-normal')}
          >
            {AXES.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className='grid gap-1 text-sm font-semibold'>
          Smoothing
          <select
            value={view.smoothing}
            onChange={(event) => set({ smoothing: event.target.value as Smoothing })}
            className={cn(FIELD, 'font-normal')}
          >
            {SMOOTHING.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={cn('flex items-center gap-3 text-sm', !on && 'opacity-45')}>
          <span className='w-16'>Amount</span>
          <input
            type='range'
            min={0}
            max={0.99}
            step={0.01}
            disabled={!on}
            value={view.amount}
            onChange={(event) => set({ amount: Number(event.target.value) })}
            className='min-w-0 flex-1 accent-(--w-primary)'
          />
          <span className='w-9 text-right font-mono text-xs'>{view.amount.toFixed(2)}</span>
        </label>
        <label className={cn('flex items-center gap-2 text-sm', !on && 'opacity-45')}>
          <input
            type='checkbox'
            checked={view.showRaw}
            disabled={!on}
            onChange={(event) => set({ showRaw: event.target.checked })}
            className='size-4 accent-(--w-primary)'
          />
          Show the original line behind it
        </label>
      </div>
    </Drop>
  );
}
