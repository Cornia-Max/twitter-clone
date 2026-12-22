import { useState } from 'react';
import cn from 'clsx';
import { useHub } from '../../data/client';
import { apiOf } from '../../data/api';
import { useDebounced } from '../search';
import { A, Btn, btn, Drop, Icon, line, link, mono, Modal, Notice, soft, Waiting } from '../kit';
import { short } from '../format';
import { PAGE, useSubsets, useTable } from './rows';
import type { ColumnStats } from '../../engine/stats';
import type { RepoView } from './view';

/** An end of a scale: dates without their time, small fractions as they are. */
const edge = (value: number | string | undefined): string => {
  if (typeof value === 'string') return value.slice(0, 10);
  if (value === undefined) return '';
  return Number.isInteger(value) || Math.abs(value) >= 1000
    ? short(value)
    : String(Number(value.toPrecision(3)));
};
const show = (value: unknown, names?: string[]): string =>
  value === null || value === undefined
    ? 'null'
    : names && typeof value === 'number'
      ? `${value} ${names[value] ?? ''}`
      : typeof value === 'string'
        ? value
        : JSON.stringify(value);
const mediaOf = (value: unknown): { src: string; audio: boolean } | null => {
  const item = Array.isArray(value) ? value[0] : value;
  const src = item && typeof item === 'object' && 'src' in item ? item.src : null;
  return typeof src === 'string' && /^https:/.test(src)
    ? { src, audio: (Array.isArray(value) && 'type' in item) || /audio/.test(src) }
    : null;
};

function Bars({ stats }: { stats: ColumnStats }): React.JSX.Element {
  if (stats.classes) {
    const total = stats.classes.reduce((sum, [, n]) => sum + n, 0) || 1;
    return (
      <>
        <span className='mt-3 flex h-2 w-32 gap-px overflow-hidden rounded-full'>
          {stats.classes.slice(0, 6).map(([name, n], i) => (
            <span
              key={name}
              title={`${name}: ${((n / total) * 100).toFixed(1)}%`}
              className='h-full'
              style={{
                width: `${(n / total) * 100}%`,
                background: ['#6366f1', '#f97316', '#10b981', '#eab308', '#ec4899', '#9ca3af'][i]
              }}
            />
          ))}
        </span>
        <span className='text-gray-400'>
          {stats.classes.length}{' '}
          {stats.measure === 'classes' && stats.type !== 'class label' ? 'value' : 'class'}
          {stats.classes.length === 1 ? '' : stats.type === 'class label' ? 'es' : 's'}
        </span>
      </>
    );
  }
  if (!stats.bars?.length) return <span className='block h-9' />;
  const top = Math.max(...stats.bars);
  return (
    <>
      <span className='mt-1 flex h-7 w-32 items-end gap-0.5'>
        {stats.bars.map((n, i) => (
          <span
            key={i}
            className='flex-1 bg-gray-400 dark:bg-gray-600'
            style={{ height: n ? `${Math.max(4, (n / top) * 100)}%` : 0 }}
          />
        ))}
      </span>
      <span className='flex w-32 justify-between text-gray-400'>
        <span>{edge(stats.min)}</span>
        <span>{edge(stats.max)}</span>
      </span>
    </>
  );
}

function Viewer({ repo, limit }: { repo: RepoView; limit?: number }): React.JSX.Element | null {
  const { subsets, loading } = useSubsets(repo);
  const [config, setConfig] = useState<string>();
  const [split, setSplit] = useState<string>();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const query = useDebounced(search, 600);
  const [open, setOpen] = useState<Record<string, unknown> | null>(null);
  const subset =
    subsets.find((entry) => entry.config === config) ??
    subsets.find((entry) => entry.config === 'default') ??
    subsets[0];
  const part = subset?.splits.find(({ name }) => name === split) ?? subset?.splits[0];
  const table = useTable(repo, subset?.config, part, page, query.trim());
  const total = table.total ?? part?.rows;
  const pages = Math.ceil((total ?? 0) / PAGE);
  if (loading) return <Waiting rows={3} className='mb-8' />;
  if (!subset)
    return repo.record &&
      !repo.record.files.some(({ path }) => path !== 'README.md' && path !== '.gitattributes') ? null : (
      <Notice tone='yellow' className='mb-8'>
        The dataset viewer is not available because no supported data files were found in this repository.
      </Notice>
    );
  const chooser = (
    label: string,
    value: string,
    rows: number | undefined,
    items: { label: string; onSelect: () => void }[]
  ): React.JSX.Element => (
    <Drop
      label={label}
      items={items}
      className='max-h-80 overflow-y-auto'
      trigger={
        <button
          type='button'
          className='flex w-full cursor-pointer items-center px-3 py-2 text-left text-sm hover:bg-gray-50 dark:hover:bg-gray-900'
        >
          <span className='min-w-0 flex-1'>
            <span className='block text-gray-500'>
              {label} ({items.length})
            </span>
            <span className='block truncate'>
              {value}
              {rows !== undefined && <span className='text-gray-500'>{` · ${short(rows)} rows`}</span>}
            </span>
          </span>
          <Icon name='chevron-down' className='text-xl' />
        </button>
      }
    />
  );
  return (
    <div
      className={cn('overflow-hidden rounded-lg border bg-white dark:bg-[#0b0f19]', line, limit && 'mb-8')}
    >
      <div className='flex h-10 items-center px-3 text-sm'>
        <Icon name='viewer' className='mr-1.5' />
        <span className='mr-auto text-[.95rem] font-semibold'>Dataset Viewer</span>
        {limit && (
          <A
            to={`${repo.path}/viewer`}
            className='flex items-center rounded-full bg-linear-to-r from-red-50 to-red-100 px-2.5 py-0.5 dark:from-red-950 dark:to-red-900/60'
          >
            <Icon name='viewer' className='mr-1.5 text-red-500' />
            Data Studio
          </A>
        )}
      </div>
      <div className={cn('grid grid-cols-2 border-t', line)}>
        <div className={cn('min-w-0 border-r', line)}>
          {chooser(
            'Subset',
            subset.config,
            subset.splits.reduce<number | undefined>(
              (sum, { rows }) => (rows === undefined ? sum : (sum ?? 0) + rows),
              undefined
            ),
            subsets.map((entry) => ({
              label: entry.config,
              onSelect: () => (setConfig(entry.config), setSplit(undefined), setPage(0))
            }))
          )}
        </div>
        <div className='min-w-0'>
          {chooser(
            'Split',
            part?.name ?? '',
            part?.rows ?? (repo.record ? total : undefined),
            subset.splits.map(({ name }) => ({ label: name, onSelect: () => (setSplit(name), setPage(0)) }))
          )}
        </div>
      </div>
      <label className={cn('flex h-9 items-center border-t px-3', line)}>
        <Icon name='search' className='mr-2 text-gray-400' />
        <input
          type='search'
          value={search}
          onChange={(event) => (setSearch(event.target.value), setPage(0))}
          placeholder='Search this dataset'
          className='h-full w-full bg-transparent outline-none placeholder:text-gray-400'
        />
      </label>
      {table.loading ? (
        <Waiting rows={4} className={cn('border-t p-3', line)} />
      ) : table.rows.length ? (
        <div className={cn('overflow-auto border-t', line, limit ? 'max-h-[460px]' : 'max-h-[640px]')}>
          <table className={cn('w-full table-auto text-xs text-gray-900 dark:text-gray-300', mono)}>
            <thead className='sticky top-0 z-1 bg-white text-left align-top dark:bg-[#0b0f19]'>
              <tr>
                {table.columns.map(({ name, stats }) => (
                  <th
                    key={name}
                    className={cn('min-w-36 border-r border-b px-2 py-1.5 font-normal last:border-r-0', line)}
                  >
                    <span className='block font-semibold'>{name}</span>
                    {stats && (
                      <span className='block'>
                        <span className='text-gray-500'>{stats.type}</span>
                        {(stats.bars || stats.classes) && (
                          <em className='text-gray-400'>{` · ${stats.measure}`}</em>
                        )}
                        <Bars stats={stats} />
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.slice(0, limit).map((row, i) => (
                <tr
                  key={i}
                  onClick={() => setOpen(row)}
                  className='cursor-pointer odd:bg-gray-50 hover:bg-gray-100 dark:odd:bg-[#101623] dark:hover:bg-gray-900'
                >
                  {table.columns.map(({ name, names }) => {
                    const media = mediaOf(row[name]);
                    return (
                      <td
                        key={name}
                        className={cn('h-12 max-w-80 border-r border-b px-2 py-1 last:border-r-0', line)}
                      >
                        {media ? (
                          media.audio ? (
                            <audio controls preload='none' src={media.src} className='h-8 w-48' />
                          ) : (
                            <img
                              src={media.src}
                              alt=''
                              loading='lazy'
                              className='h-20 max-w-40 object-contain'
                            />
                          )
                        ) : (
                          <span className='line-clamp-2 break-words'>
                            {show(row[name], names).slice(0, 400)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={cn('border-t px-3 py-8 text-center text-gray-500', line)}>
          {search && !table.problem ? 'No rows match your search.' : (table.problem ?? 'No rows')}
        </p>
      )}
      {table.rows.length > 0 && table.problem && (
        <p className={cn('border-t px-3 py-2 text-sm text-yellow-700 dark:text-yellow-500', line)}>
          {table.problem}
        </p>
      )}
      {pages > 1 && (
        <div className={cn('flex items-center justify-center gap-3 border-t py-2 text-sm', line)}>
          <Btn className='text-sm' disabled={page === 0} onClick={() => setPage(page - 1)}>
            Previous
          </Btn>
          <span className='text-gray-500'>
            {(page + 1).toLocaleString('en-US')} of {pages.toLocaleString('en-US')}
          </span>
          <Btn className='text-sm' disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>
            Next
          </Btn>
        </div>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title='Row' wide>
        <dl className='space-y-4'>
          {table.columns.map(({ name, names }) => (
            <div key={name}>
              <dt className={cn('text-sm font-semibold', mono)}>{name}</dt>
              <dd
                className={cn(
                  'mt-1 max-h-80 overflow-y-auto rounded-md bg-gray-50 p-2 text-sm break-words whitespace-pre-wrap dark:bg-gray-900',
                  mono
                )}
              >
                {open && show(open[name], names)}
              </dd>
            </div>
          ))}
        </dl>
      </Modal>
    </div>
  );
}

export const MiniViewer = ({ repo }: { repo: RepoView }): React.JSX.Element => (
  <>
    <Viewer repo={repo} limit={20} />
    <Leaderboard repo={repo} />
  </>
);

export const ViewerPage = ({ repo }: { repo: RepoView }): React.JSX.Element => (
  <section className='flex-1 p-4'>
    {repo.access === 'granted' ? (
      <Viewer repo={repo} />
    ) : (
      <Notice tone='yellow'>
        Accept the conditions on the{' '}
        <A to={repo.path} className={link}>
          dataset card
        </A>{' '}
        to see its rows.
      </Notice>
    )}
  </section>
);

interface Ranked {
  rank: number;
  value: number;
  verified?: boolean;
  modelId: string;
  num_parameters?: number;
  source?: { url?: string; name?: string };
}

/** Benchmarks list what models reached. Results of real models, from the real Hub; there is nothing to add ours with. */
function Leaderboard({ repo }: { repo: RepoView }): React.JSX.Element | null {
  const official = repo.tags.includes('benchmark:official');
  const { data } = useHub<Ranked[]>(
    official && !repo.record ? `${apiOf('dataset', repo.id)}/leaderboard` : null
  );
  const [all, setAll] = useState(false);
  if (!Array.isArray(data) || !data.length) return null;
  return (
    <div className={cn('mb-8 overflow-hidden rounded-lg border', line)}>
      <h2 className='flex h-10 items-center px-3 font-semibold'>
        <Icon name='benchmark' className='mr-1.5' />
        Leaderboard
        <span className='ml-2 text-sm font-normal text-gray-400'>{data.length} models</span>
      </h2>
      <table className='w-full text-sm'>
        <tbody>
          {data.slice(0, all ? undefined : 10).map((entry) => (
            <tr key={`${entry.rank}${entry.modelId}`} className={cn('border-t', soft)}>
              <td className='w-10 px-3 py-1.5 text-gray-400'>{entry.rank}</td>
              <td className={cn('max-w-0 truncate py-1.5', mono)}>
                <A to={`/${entry.modelId}`} className='hover:underline'>
                  {entry.modelId}
                </A>
              </td>
              <td className='w-28 px-3 py-1.5 text-right font-semibold'>
                {entry.value}
                {entry.verified && <Icon name='verified' className='ml-1 inline text-green-600' />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={cn('flex flex-wrap items-center gap-2 border-t p-2 text-sm', line)}>
        {data.length > 10 && (
          <button type='button' className={cn(btn, 'text-sm')} onClick={() => setAll(!all)}>
            {all ? 'Show less' : 'Show all'}
          </button>
        )}
        <span className='text-gray-400'>
          Results of real models from the real Hub. A model of this world gets a place only if somebody runs
          the benchmark on it.
        </span>
      </div>
    </div>
  );
}
