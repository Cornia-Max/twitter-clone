import { useState } from 'react';
import cn from 'clsx';
import {
  ArrowDown,
  ArrowUp,
  Columns3,
  Download,
  Eye,
  EyeOff,
  GitCompareArrows,
  Search,
  Tag as TagIcon,
  Trash2
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { duration, fullDate, RelativeTime } from '@/ui/format';
import { Popover } from '@/ui/popover';
import { saveDownload } from '../../colab/engine/helpers';
import { columnsOf, showValue, valueOf } from '../engine/series';
import { noteRun, setView, useView } from '../engine/state';
import { columnName, FilterControl, GroupControl, SortControl } from './controls';
import { NoTracking } from './home';
import { Button, Count, Empty, FOCUS, Input, Modal, POPOVER, State, Tag } from './kit';
import { groupsOf, useListed } from './use-workspace';
import type { Run } from '../engine/runs';
import type { Go } from './shell';

const FIXED = ['name', 'state', 'tags'];

/** Settings and results of some runs next to each other. */
export function Comparer({ runs, onClose }: { runs: Run[]; onClose: () => void }): React.JSX.Element {
  const [diff, setDiff] = useState(true);
  const now = useNow(10_000);
  const rows = ['state', ...columnsOf(runs)].map((key) => ({
    key,
    values: runs.map((run) => valueOf(run, key, now))
  }));
  const shown = diff ? rows.filter(({ values }) => new Set(values.map(String)).size > 1) : rows;
  const text = (key: string, value: (typeof rows)[number]['values'][number]): string =>
    key === 'created'
      ? fullDate(Number(value))
      : key === 'runtime'
        ? duration(Number(value))
        : showValue(value);
  return (
    <Modal title='Run comparer' className='w-[960px]' onClose={onClose}>
      <label className='mb-3 flex items-center gap-2'>
        <input
          type='checkbox'
          checked={diff}
          onChange={(event) => setDiff(event.target.checked)}
          className='size-4 accent-(--w-primary)'
        />{' '}
        Diff only
      </label>
      <div className='overflow-x-auto rounded border border-(--w-line)'>
        <table className='w-full border-collapse text-left text-sm'>
          <thead>
            <tr className='bg-(--w-page)'>
              <th className='sticky left-0 bg-(--w-page) px-3 py-2' />
              {runs.map((run) => (
                <th key={run.id} className='min-w-32 px-3 py-2 font-semibold'>
                  <span
                    className='mr-2 inline-block size-3 rounded-full align-middle'
                    style={{ background: run.color }}
                  />
                  {run.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ key, values }) => (
              <tr key={key} className='border-t border-(--w-line)'>
                <th className='sticky left-0 bg-(--w-card) px-3 py-1.5 font-semibold whitespace-nowrap'>
                  {columnName(key)}
                </th>
                {values.map((value, i) => (
                  <td key={i} className='px-3 py-1.5 font-mono text-xs'>
                    {text(key, value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && (
          <p className='p-4 text-(--w-quiet)'>These runs have the same settings and results.</p>
        )}
      </div>
    </Modal>
  );
}

export function DeleteRuns({
  runs,
  onClose,
  onDone
}: {
  runs: Run[];
  onClose: () => void;
  onDone?: () => void;
}): React.JSX.Element {
  return (
    <Modal
      title={runs.length === 1 ? `Delete ${runs[0].name}?` : `Delete ${runs.length} runs?`}
      onClose={onClose}
      buttons={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            tone='danger'
            onClick={() => {
              for (const run of runs) noteRun(run.id, { deleted: true });
              onClose();
              onDone?.();
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      <p>
        The charts, logs and notes of {runs.length === 1 ? 'this run' : 'these runs'} are removed from Weights
        & Biases. A script that is still running goes on.
      </p>
    </Modal>
  );
}

function TagEditor({
  runs,
  anchor,
  onClose
}: {
  runs: Run[];
  anchor: Element;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const shared = [...new Set(runs.flatMap((run) => run.note.tags ?? []))];
  return (
    <Popover
      open
      anchor={anchor}
      onClose={onClose}
      role='dialog'
      label='Tags'
      className={cn(POPOVER, 'w-72')}
    >
      <form
        className='flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          const tag = text.trim();
          if (!tag) return;
          for (const run of runs) noteRun(run.id, { tags: [...new Set([...(run.note.tags ?? []), tag])] });
          setText('');
        }}
      >
        <Input
          autoFocus
          aria-label='New tag'
          placeholder='Add a tag'
          maxLength={40}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type='submit' tone='primary' disabled={!text.trim()}>
          Add
        </Button>
      </form>
      <div className='mt-3 flex flex-wrap gap-1.5'>
        {shared.map((tag) => (
          <Tag
            key={tag}
            onRemove={() =>
              runs.forEach((run) =>
                noteRun(run.id, { tags: (run.note.tags ?? []).filter((item) => item !== tag) })
              )
            }
          >
            {tag}
          </Tag>
        ))}
      </div>
    </Popover>
  );
}

export function RunsTable({
  project,
  base,
  runs,
  go
}: {
  project: string;
  base: string;
  runs: Run[];
  go: Go;
}): React.JSX.Element {
  const view = useView(project);
  const now = useNow(5000);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tagging, setTagging] = useState<Element | null>(null);
  const [picking, setPicking] = useState<Element | null>(null);
  const listed = useListed(runs, view, query);
  const all = columnsOf(runs);
  const columns = all.filter((key) => !view.offColumns.includes(key));
  const picked = listed.filter(({ id }) => chosen.includes(id));

  const cell = (run: Run, key: string): React.ReactNode => {
    const value = valueOf(run, key, now);
    if (key === 'created') return <RelativeTime at={run.startedAt} />;
    if (key === 'runtime') return duration(Number(value));
    return showValue(value);
  };
  const csv = (): void => {
    const quote = (value: unknown): string => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = listed.map((run) =>
      [run.name, run.state, (run.note.tags ?? []).join(' '), ...columns.map((key) => valueOf(run, key, now))]
        .map(quote)
        .join(',')
    );
    void saveDownload(
      `${project}-runs.csv`,
      new TextEncoder().encode(
        `${[...FIXED, ...columns.map(columnName)].map(quote).join(',')}\n${rows.join('\n')}\n`
      )
    );
  };
  const head = (key: string, className = '') => {
    const active = view.sort.key === key;
    const Arrow = view.sort.desc ? ArrowDown : ArrowUp;
    return (
      <th
        key={key}
        aria-sort={active ? (view.sort.desc ? 'descending' : 'ascending') : undefined}
        className={cn('border-b border-(--w-line) bg-(--w-page) p-0', className)}
      >
        <button
          type='button'
          disabled={key === 'tags'}
          onClick={() => setView(project, { sort: { key, desc: active ? !view.sort.desc : true } })}
          className={cn(
            'flex h-10 w-full items-center gap-1 px-3 text-left text-sm font-semibold uppercase',
            FOCUS
          )}
        >
          {columnName(key)}
          {active && <Arrow size={14} />}
        </button>
      </th>
    );
  };
  const row = (run: Run) => {
    const hidden = view.hidden.includes(run.id);
    return (
      <tr key={run.id} className='group/row border-b border-(--w-line) hover:bg-(--w-page)'>
        <td className='sticky left-0 z-[1] bg-(--w-card) group-hover/row:bg-(--w-page)'>
          <div className='flex h-11 w-52 items-center gap-1.5 pl-3 @3xl:w-72'>
            <input
              type='checkbox'
              aria-label={`Select ${run.name}`}
              checked={chosen.includes(run.id)}
              onChange={() =>
                setChosen((s) => (s.includes(run.id) ? s.filter((id) => id !== run.id) : [...s, run.id]))
              }
              className='size-4 shrink-0 accent-(--w-primary)'
            />
            <button
              type='button'
              aria-label={hidden ? `Show ${run.name} in charts` : `Hide ${run.name} from charts`}
              className={cn('grid size-7 shrink-0 place-items-center rounded', FOCUS)}
              onClick={() =>
                setView(project, {
                  hidden: hidden ? view.hidden.filter((id) => id !== run.id) : [...view.hidden, run.id]
                })
              }
            >
              {hidden ? <EyeOff size={16} strokeWidth={1.6} /> : <Eye size={16} strokeWidth={1.6} />}
            </button>
            <span className='size-3 shrink-0 rounded-full' style={{ background: run.color }} />
            <button
              type='button'
              onClick={() => go(`${base}/runs/${run.id}`)}
              className={cn('min-w-0 truncate rounded text-base hover:underline', FOCUS)}
            >
              {run.name}
            </button>
          </div>
        </td>
        <td className='px-3'>
          <State state={run.state} />
        </td>
        <td className='px-3'>
          <div className='flex gap-1'>
            {(run.note.tags ?? []).map((tag) => (
              <Tag key={tag}>{tag}</Tag>
            ))}
          </div>
        </td>
        {columns.map((key) => (
          <td
            key={key}
            className='max-w-60 truncate px-3 text-base whitespace-nowrap tabular-nums'
            title={String(valueOf(run, key, now) ?? '')}
          >
            {cell(run, key)}
          </td>
        ))}
      </tr>
    );
  };

  return (
    <div className='flex min-h-0 flex-1 flex-col bg-(--w-card)'>
      <div className='flex shrink-0 flex-wrap items-center gap-2 border-b border-(--w-line) px-4 py-3'>
        <h1 className='mr-1 text-xl font-semibold text-(--w-strong)'>Runs</h1>
        <Count>{runs.length}</Count>
        <label className='relative min-w-40 flex-1 @3xl:max-w-72'>
          <Search size={18} strokeWidth={1.6} className='absolute top-[7px] left-2.5 text-(--w-faint)' />
          <Input
            aria-label='Search runs'
            placeholder='Search runs'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className='pl-9'
          />
        </label>
        <FilterControl project={project} view={view} runs={runs} />
        <GroupControl project={project} view={view} runs={runs} />
        <SortControl project={project} view={view} runs={runs} />
        <span className='flex-1' />
        <Button
          icon={Download}
          aria-label='Export as CSV'
          title='Export as CSV'
          disabled={!listed.length}
          onClick={csv}
        />
        <Button icon={Columns3} disabled={!all.length} onClick={(event) => setPicking(event.currentTarget)}>
          Columns
        </Button>
        <Popover
          open={Boolean(picking)}
          anchor={picking}
          onClose={() => setPicking(null)}
          align='end'
          role='dialog'
          label='Columns'
          className={cn(POPOVER, 'max-h-96 w-72')}
        >
          {all.map((key) => (
            <label key={key} className='flex h-8 items-center gap-2'>
              <input
                type='checkbox'
                checked={!view.offColumns.includes(key)}
                onChange={(event) =>
                  setView(project, {
                    offColumns: event.target.checked
                      ? view.offColumns.filter((item) => item !== key)
                      : [...view.offColumns, key]
                  })
                }
                className='size-4 accent-(--w-primary)'
              />
              <span className='min-w-0 flex-1 truncate'>{columnName(key)}</span>
              <span className='text-xs text-(--w-faint)'>{key.includes('.') ? key.split('.')[0] : ''}</span>
            </label>
          ))}
        </Popover>
      </div>
      {picked.length > 0 && (
        <div className='flex shrink-0 flex-wrap items-center gap-2 border-b border-(--w-line) bg-(--w-info) px-4 py-2'>
          <span className='font-semibold text-(--w-on-text)'>{picked.length} selected</span>
          <Button icon={GitCompareArrows} disabled={picked.length < 2} onClick={() => setComparing(true)}>
            Compare
          </Button>
          <Button
            icon={Eye}
            onClick={() => {
              setView(project, { hidden: runs.filter(({ id }) => !chosen.includes(id)).map(({ id }) => id) });
              go(base);
            }}
          >
            Visualize only selected
          </Button>
          <Button icon={TagIcon} onClick={(event) => setTagging(event.currentTarget)}>
            Tag
          </Button>
          <Button tone='danger' icon={Trash2} onClick={() => setDeleting(true)}>
            Delete
          </Button>
          <Button tone='plain' onClick={() => setChosen([])}>
            Clear
          </Button>
        </div>
      )}
      <div className='min-h-0 flex-1 overflow-auto'>
        {!runs.length ? (
          <div className='p-5'>
            <NoTracking />
            <Empty title='No runs in this project yet'>
              Every run gets a row here, with a column for each setting and result.
            </Empty>
          </div>
        ) : !listed.length ? (
          <Empty title='No runs match'>Change the search or the filters.</Empty>
        ) : (
          <table className='border-separate border-spacing-0 text-left'>
            <thead className='sticky top-0 z-[2]'>
              <tr>
                {head('name', 'sticky left-0 z-[3]')}
                {head('state')}
                {head('tags')}
                {columns.map((key) => head(key))}
              </tr>
            </thead>
            <tbody>
              {view.group
                ? groupsOf(listed, view.group).flatMap((group) => [
                    <tr key={group.id} className='bg-(--w-page)'>
                      <th
                        colSpan={3 + columns.length}
                        className='h-10 border-y border-(--w-line) px-3 text-left font-semibold'
                      >
                        <span
                          className='mr-2 inline-block size-3 rounded-full'
                          style={{ background: group.color }}
                        />
                        {group.label} <Count>{group.runs.length}</Count>
                      </th>
                    </tr>,
                    ...group.runs.map(row)
                  ])
                : listed.map(row)}
            </tbody>
          </table>
        )}
      </div>
      {comparing && <Comparer runs={picked} onClose={() => setComparing(false)} />}
      {deleting && (
        <DeleteRuns runs={picked} onClose={() => setDeleting(false)} onDone={() => setChosen([])} />
      )}
      {tagging && <TagEditor runs={picked} anchor={tagging} onClose={() => setTagging(null)} />}
    </div>
  );
}
