import { useState } from 'react';
import cn from 'clsx';
import { Check, ChevronDown, ChevronLeft, ChevronRight, EllipsisVertical, Search } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { changeEnvelope } from '../engine/envelopes';
import { discardDraft } from '../engine/outgoing';
import { mainAction, moreActions } from './actions';
import { Button, Empty, INPUT, Menu, usDate, usTime } from './parts';
import { STATUS, useRows } from './rows';
import type { Go } from './actions';
import type { Row, RowStatus } from './rows';

export const FOLDERS = {
  '': 'All Agreements',
  drafts: 'Drafts',
  progress: 'In Progress',
  completed: 'Completed',
  deleted: 'Deleted'
} as const;
export type Folder = keyof typeof FOLDERS;

export const isFolder = (name: string): name is Folder => name in FOLDERS;

const within = (folder: Folder, { status, deleted }: Row): boolean => {
  if (folder === 'deleted') return deleted;
  if (deleted) return false;
  if (folder === 'drafts') return status === 'draft';
  if (folder === 'progress') return status === 'sign' || status === 'waiting';
  return folder === '' || status === 'completed';
};

const DATES = { 'Last 24 hours': 1, 'Last week': 7, 'Last 30 days': 30, 'Last 6 months': 183 } as const;
type DateFilter = keyof typeof DATES;
const VIEWS: Record<string, (row: Row) => boolean> = {
  'Action Required': ({ status }) => status === 'sign',
  'Waiting for Others': ({ status }) => status === 'waiting',
  'Expiring Soon': ({ soon }) => soon
};
const SENDERS = ['From me', 'To me'] as const;

/** The state of an envelope: a thin progress bar while it is open, a check mark when it is done. */
export function Status({ row: { status, soon } }: { row: Row }): React.JSX.Element {
  if (status === 'completed')
    return (
      <span className='flex items-center gap-2 text-[14px]'>
        <span className='grid size-[18px] place-items-center rounded-full border-2 border-[#00805a] text-[#00805a]'>
          <Check size={11} strokeWidth={4} />
        </span>
        Completed
      </span>
    );
  if (status !== 'sign' && status !== 'waiting') return <span className='text-[14px]'>{STATUS[status]}</span>;
  return (
    <span className='block max-w-[230px]'>
      <span className='block h-[3px] bg-[#e4e2e6]'>
        <span
          className={cn('block h-full', soon ? 'bg-[#e0301e]' : 'bg-[#4c00ff]')}
          style={{ width: status === 'waiting' ? '50%' : '6px' }}
        />
      </span>
      <span className='mt-1.5 inline-block border-b border-dotted border-current text-[12px] leading-4'>
        {soon ? 'Expiring soon' : STATUS[status]}
      </span>
    </span>
  );
}

function Filter<T extends string>({
  label,
  options,
  value,
  onChange
}: {
  label: string;
  options: readonly T[];
  value: T | null;
  onChange: (value: T | null) => void;
}): React.JSX.Element {
  return (
    <Menu
      align='start'
      items={[
        ...options.map((option) => ({
          label: option,
          checked: value === option,
          onSelect: () => onChange(value === option ? null : option)
        })),
        value !== null && 'divider',
        value !== null && { label: 'Clear', onSelect: () => onChange(null) }
      ]}
      trigger={
        <Button
          small
          look='outline'
          className={cn(
            'gap-1.5! px-2.5! text-[13px]!',
            value && 'border-[#130032]! bg-[#130032]! text-white'
          )}
        >
          {value ?? label} <ChevronDown size={15} />
        </Button>
      }
    />
  );
}

export function List({ folder, search, go }: { folder: Folder; search: string; go: Go }): React.JSX.Element {
  const rows = useRows();
  const now = useNow(60_000);
  const [query, setQuery] = useState(search);
  const [date, setDate] = useState<DateFilter | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sender, setSender] = useState<(typeof SENDERS)[number] | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(0);

  const needle = query.trim().toLowerCase();
  const found = rows.filter(
    (row) =>
      within(folder, row) &&
      (!needle ||
        `${row.title} ${row.people} ${row.agreement?.text ?? row.draft?.text ?? ''}`
          .toLowerCase()
          .includes(needle)) &&
      (!date || now - row.changedAt < DATES[date] * DAY) &&
      (!status || STATUS[row.status] === status) &&
      (!sender || row.mine === (sender === 'From me')) &&
      (!view || VIEWS[view](row))
  );
  const pages = Math.max(1, Math.ceil(found.length / size));
  const current = Math.min(page, pages - 1);
  const shown = found.slice(current * size, (current + 1) * size);
  const filtered = !!(needle || date || status || sender || view);
  const all = shown.length > 0 && shown.every(({ id }) => chosen.has(id));
  const picked = found.filter(({ id }) => chosen.has(id));
  const clear = (): void => {
    setQuery('');
    setDate(null);
    setStatus(null);
    setSender(null);
    setView(null);
  };
  const toggle = (id: string): void => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const remove = (): void => {
    for (const { id, status: state } of picked)
      if (state === 'draft') discardDraft(id);
      else if (state !== 'sign') changeEnvelope(id, { deleted: folder !== 'deleted' });
    setChosen(new Set());
  };

  return (
    <div className='flex min-h-full flex-col'>
      <div className='flex-1 px-6 pt-7'>
        <h1 className='text-[28px] leading-9 font-light text-[#130032]'>{FOLDERS[folder]}</h1>
        <div className='mt-6 flex flex-wrap items-center gap-2'>
          <label className='relative w-[240px]'>
            <Search size={18} className='absolute top-1.5 left-2' />
            <input
              value={query}
              onChange={({ target }) => {
                setQuery(target.value);
                setPage(0);
              }}
              placeholder='Search Envelopes'
              aria-label='Search Envelopes'
              className={cn(INPUT, 'h-8 pl-8 text-[14px]!')}
            />
          </label>
          <Filter label='Date' options={Object.keys(DATES) as DateFilter[]} value={date} onChange={setDate} />
          <Filter
            label='Status'
            options={(Object.keys(STATUS) as RowStatus[]).map((key) => STATUS[key])}
            value={status}
            onChange={setStatus}
          />
          <Filter label='Sender' options={SENDERS} value={sender} onChange={setSender} />
          <Filter label='Quick views' options={Object.keys(VIEWS)} value={view} onChange={setView} />
          {filtered && (
            <button type='button' onClick={clear} className='px-2 text-[14px] font-medium hover:underline'>
              Clear
            </button>
          )}
        </div>
        {picked.length > 0 && (
          <div className='mt-4 flex items-center gap-4 rounded-[4px] bg-[#f7f6f7] px-4 py-2 text-[14px]'>
            {picked.length} selected
            <Button small look='outline' onClick={remove}>
              {folder === 'deleted' ? 'Restore' : 'Delete'}
            </Button>
          </div>
        )}
        {shown.length ? (
          <table className='mt-5 w-full table-fixed text-left'>
            <thead>
              <tr className='h-10 text-[12px]'>
                <th className='w-[46px] pl-3'>
                  <Box
                    label='Select all'
                    checked={all}
                    onChange={() => setChosen(all ? new Set() : new Set(shown.map(({ id }) => id)))}
                  />
                </th>
                <th className='font-semibold'>Name</th>
                <th className='w-[24%] font-semibold'>Status</th>
                <th className='w-[104px] font-semibold'>Last Change</th>
                <th className='w-[146px]' aria-label='Actions' />
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const main = mainAction(row, go);
                return (
                  <tr
                    key={row.id}
                    className='h-[58px] cursor-pointer border-b border-[#19182326] hover:bg-[#f7f6f7]'
                    onClick={() => go(row.draft ? `/send/${row.id}` : `/agreements/${row.id}`)}
                  >
                    <td className='pl-3' onClick={(event) => event.stopPropagation()}>
                      <Box
                        label={`Select ${row.title}`}
                        checked={chosen.has(row.id)}
                        onChange={() => toggle(row.id)}
                      />
                    </td>
                    <td className='pr-4'>
                      <button
                        type='button'
                        className='block max-w-full truncate text-[14px] leading-5 font-medium hover:underline'
                      >
                        {row.title}
                      </button>
                      <span className='mt-0.5 block truncate text-[12px] leading-4'>{row.people}</span>
                    </td>
                    <td className='pr-5'>
                      <Status row={row} />
                    </td>
                    <td className='text-[13px] leading-[18px]'>
                      {usDate(row.changedAt)}
                      <span className='block text-[11px] leading-4'>{usTime(row.changedAt)}</span>
                    </td>
                    <td onClick={(event) => event.stopPropagation()}>
                      <span className='flex items-center justify-end gap-1'>
                        <Button
                          small
                          look={main.violet ? 'primary' : 'outline'}
                          onClick={main.run}
                          className='w-[96px]'
                        >
                          {main.label}
                        </Button>
                        <Menu
                          items={moreActions(row, go)}
                          trigger={
                            <button
                              type='button'
                              aria-label='More actions'
                              className='rounded p-1.5 hover:bg-[#13003214]'
                            >
                              <EllipsisVertical size={18} />
                            </button>
                          }
                        />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : filtered ? (
          <Empty title='No results'>Nothing matches your search and filters.</Empty>
        ) : (
          <Empty title={folder ? `There is nothing in ${FOLDERS[folder]}` : 'No agreements yet'}>
            {folder ? null : 'Documents that others send you to sign, and your own, are listed here.'}
          </Empty>
        )}
      </div>
      <footer className='sticky bottom-0 flex h-[52px] items-center justify-between border-t border-[#19182326] bg-white px-6 text-[13px]'>
        <Menu
          side='top'
          align='start'
          items={[25, 50, 100].map((option) => ({
            label: `${option} / Page`,
            checked: size === option,
            onSelect: () => {
              setSize(option);
              setPage(0);
            }
          }))}
          trigger={
            <Button small look='outline' className='text-[13px]!'>
              {size} / Page <ChevronDown size={15} />
            </Button>
          }
        />
        <span className='flex items-center gap-2 font-medium'>
          Page {current + 1}
          <button
            type='button'
            aria-label='Previous page'
            disabled={!current}
            onClick={() => setPage(current - 1)}
            className='rounded p-1.5 hover:bg-[#13003214] disabled:opacity-30'
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type='button'
            aria-label='Next page'
            disabled={current + 1 >= pages}
            onClick={() => setPage(current + 1)}
            className='rounded p-1.5 hover:bg-[#13003214] disabled:opacity-30'
          >
            <ChevronRight size={18} />
          </button>
        </span>
      </footer>
    </div>
  );
}

export const Box = ({
  label,
  checked,
  onChange
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}): React.JSX.Element => (
  <input
    type='checkbox'
    aria-label={label}
    checked={checked}
    onChange={onChange}
    className='block size-[18px] accent-[#4c00ff]'
  />
);
