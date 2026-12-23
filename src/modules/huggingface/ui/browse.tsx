import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { Dialog } from '@/ui/dialog';
import { useHub } from '../data/client';
import { canSee } from '../engine/repos';
import { liveRepos, repos } from '../engine/state';
import { TRENDING } from '../engine/community';
import {
  A,
  btn,
  Empty,
  Icon,
  Offline,
  Pills,
  SearchInput,
  soft,
  SortMenu,
  Switch,
  Tag,
  useNav,
  Waiting,
  wrap
} from './kit';
import { fromDataset, fromModel, fromRecord, mergeInto, RepoCard } from './cards';
import { FILTERS, matches, rangeOf, rangeText, ROW_SIZES, stopLabel, STOPS, TABS, toggled } from './filters';
import { useDebounced } from './search';
import type { DatasetsPage, ModelsPage } from '../data/api';
import type { Sort } from './cards';
import type { Group, ListKind } from './filters';

const SORTS: { id: Sort; label: string }[] = [
  { id: 'trending', label: 'Trending' },
  { id: 'likes', label: 'Most likes' },
  { id: 'downloads', label: 'Most downloads' },
  { id: 'created', label: 'Recently created' },
  { id: 'modified', label: 'Recently updated' }
];
const MODEL_SORTS = [
  ...SORTS,
  { id: 'most_params', label: 'Most parameters' },
  { id: 'least_params', label: 'Least parameters' }
] as typeof SORTS;

/** Trending scores of what stands there right now, to place this world's repos among them. */
export function useTrendingScores(type: 'model' | 'dataset' | 'space' = 'model'): Map<string, number> {
  const { data } = useHub<{ id: string; trendingScore?: number }[]>(TRENDING.replace('/models', `/${type}s`));
  return new Map((data ?? []).map((item) => [item.id, item.trendingScore ?? 0]));
}

export function Browse({ kind }: { kind: ListKind }): React.JSX.Element {
  const { query, navigate } = useNav();
  const [picking, setPicking] = useState(false);
  const type = kind === 'models' ? 'model' : 'dataset';
  repos.use();
  const sort = (query.get('sort') as Sort | null) ?? 'trending';
  const page = Math.max(0, Number(query.get('p')) || 0);
  const asked = new URLSearchParams({ sort, withCount: 'true', p: String(page) });
  for (const name of FILTERS[kind]) if (query.has(name)) asked.set(name, query.getAll(name).join(','));
  const found = useHub<ModelsPage & DatasetsPage>(`/${kind}-json?${asked}`);
  const scores = useTrendingScores(type);
  const now = clock.now();

  const real = (
    kind === 'models'
      ? (found.data?.models ?? []).map(fromModel)
      : (found.data?.datasets ?? []).map(fromDataset)
  ).map((repo, i, all) => ({
    ...repo,
    // Most of what a search finds does not trend at all, and neither does what has just come out in this world. That
    // stands before them and not on the last page.
    trending: scores.get(repo.id) ?? (page * 30 + i < 100 && !query.has('search') ? all.length - i : 0)
  }));
  const ours = liveRepos()
    .filter((repo) => repo.type === type && canSee(repo) && !repo.disabled && matches(repo, query))
    .map((repo) => fromRecord(repo, now))
    // The trending page shows what trends; searching finds everything.
    .filter((repo) => sort !== 'trending' || hasFilter(query, kind) || (repo.trending ?? 0) >= 1);
  const total = found.data?.numTotalItems ?? 0;
  const pages = Math.min(Math.ceil(total / 30), 100);
  const list = found.loading ? [] : mergeInto(real, ours, sort, page === 0, page >= pages - 1);
  const change = (next: URLSearchParams): void => {
    const text = String(next).replace(/%3A/g, ':').replace(/%2C/g, ',');
    navigate(`/${kind}${text ? `?${text}` : ''}`);
  };

  return (
    <main
      className={cn(
        wrap,
        'grid flex-1 content-start @5xl:grid-cols-10 @5xl:gap-6 @7xl:grid-cols-12 @min-[1536px]:grid-cols-10'
      )}
    >
      <section
        className={cn(
          'hidden border-r bg-linear-to-l from-gray-50 to-white pt-8 pr-4 @5xl:col-span-4 @5xl:block @min-[1536px]:col-span-3 dark:from-gray-900/40 dark:to-[#0b0f19]',
          soft
        )}
      >
        <Filters kind={kind} query={query} onChange={change} />
      </section>
      <section className='pt-8 pb-12 @5xl:col-span-6 @7xl:col-span-8 @min-[1536px]:col-span-7'>
        <div className='mb-4 items-center space-y-3 @3xl:flex @3xl:space-y-0 @5xl:mb-6'>
          <div className='flex items-center gap-x-3 text-lg'>
            <h1>{kind === 'models' ? 'Models' : 'Datasets'}</h1>
            <span className='w-18 text-gray-400'>{total ? total.toLocaleString('en-US') : ''}</span>
          </div>
          <div className='flex-1 @3xl:mx-4'>
            <NameFilter key={query.get('search') ?? ''} kind={kind} query={query} onChange={change} />
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            {kind === 'models' && (
              <>
                <Switch
                  on={query.get('base_model_relation') === 'base'}
                  onChange={() => change(toggled(query, 'base_model_relation', 'base'))}
                >
                  Base only
                </Switch>
                <button
                  type='button'
                  aria-pressed={query.get('inference_provider') === 'all'}
                  onClick={() => change(toggled(query, 'inference_provider', 'all'))}
                  className={cn(
                    btn,
                    'gap-1 rounded-full text-sm',
                    query.get('inference_provider') === 'all' &&
                      'border-blue-300 text-blue-700 dark:border-blue-800 dark:text-blue-300'
                  )}
                >
                  <Icon name='inference' />
                  <span className='@3xl:hidden @7xl:inline'>Inference Available</span>
                  <span className='hidden @3xl:inline @7xl:hidden'>Inference</span>
                </button>
              </>
            )}
            <button type='button' onClick={() => setPicking(true)} className={cn(btn, 'text-sm @5xl:hidden')}>
              <Icon name='filters' className='mr-1' />
              Add filters
            </button>
            <SortMenu
              value={sort}
              options={kind === 'models' ? MODEL_SORTS : SORTS}
              onChange={(id) => {
                const next = new URLSearchParams(query);
                next.set('sort', id);
                next.delete('p');
                change(next);
              }}
            />
          </div>
        </div>
        <Chosen kind={kind} query={query} onChange={change} />
        {found.loading ? (
          <Waiting rows={10} />
        ) : found.failed && !list.length ? (
          <Offline reload={found.reload} what='this list' />
        ) : list.length ? (
          <div className='grid grid-cols-1 gap-4 @min-[1536px]:grid-cols-2'>
            {list.map((repo) => (
              <div key={`${repo.provenance}${repo.id}`} className='@container min-w-0'>
                <RepoCard repo={repo} />
              </div>
            ))}
          </div>
        ) : (
          <Empty>{`No ${kind} match these filters.`}</Empty>
        )}
        <Pages
          page={page}
          pages={pages}
          onChange={(p) => {
            const next = new URLSearchParams(query);
            next.set('p', String(p));
            change(next);
          }}
        />
      </section>
      <Dialog
        open={picking}
        onClose={() => setPicking(false)}
        label='Edit filters'
        placement='sheet'
        fullScreenOnNarrow
        className='flex h-full w-full flex-col bg-white font-source text-gray-800 dark:bg-[#0b0f19] dark:text-gray-300'
      >
        <div className='flex items-center justify-between px-4 pt-6 pb-2'>
          <h3 className='font-semibold'>{`Edit ${kind === 'models' ? 'Models' : 'Datasets'} filters`}</h3>
          <button
            type='button'
            aria-label='Close'
            onClick={() => setPicking(false)}
            className='cursor-pointer text-xl'
          >
            <Icon name='close' />
          </button>
        </div>
        <div className='flex-1 overflow-y-auto px-4'>
          <Filters kind={kind} query={query} onChange={change} />
        </div>
        <div className={cn('border-t p-3', soft)}>
          <button
            type='button'
            onClick={() => setPicking(false)}
            className={cn(btn, 'w-full py-1.5 font-semibold')}
          >
            <Icon name='apply' className='mr-1.5 text-blue-500' />
            Apply filters
          </button>
        </div>
      </Dialog>
    </main>
  );
}

const hasFilter = (query: URLSearchParams, kind: ListKind): boolean =>
  FILTERS[kind].some((name) => query.has(name));

function NameFilter({
  kind,
  query,
  onChange
}: {
  kind: ListKind;
  query: URLSearchParams;
  onChange: (next: URLSearchParams) => void;
}): React.JSX.Element {
  const [text, setText] = useState(query.get('search') ?? '');
  return (
    <form
      className='w-full @3xl:max-w-56'
      onSubmit={(event) => {
        event.preventDefault();
        const next = new URLSearchParams(query);
        next.delete('p');
        if (text.trim()) next.set('search', text.trim());
        else next.delete('search');
        onChange(next);
      }}
    >
      <SearchInput
        icon={kind}
        placeholder='Filter by name'
        aria-label='Filter by name'
        value={text}
        onChange={(event) => setText(event.target.value)}
        onBlur={(event) =>
          text.trim() !== (query.get('search') ?? '') && event.currentTarget.form?.requestSubmit()
        }
      />
    </form>
  );
}

const optionsOf = (kind: ListKind): Group['options'] =>
  TABS[kind].flatMap(({ groups }) => groups.flatMap(({ options }) => options));

/** What is chosen, removable: on a phone the filters themselves are out of sight. */
function Chosen({
  kind,
  query,
  onChange
}: {
  kind: ListKind;
  query: URLSearchParams;
  onChange: (next: URLSearchParams) => void;
}): React.JSX.Element | null {
  const chosen = FILTERS[kind]
    .filter((name) => name !== 'search')
    .flatMap((name) => query.getAll(name).map((value) => ({ name, value })))
    .filter(({ value }) => value !== 'all' && value !== 'base');
  if (!chosen.length) return null;
  const known = optionsOf(kind);
  return (
    <div className='mb-4 flex flex-wrap gap-1.5'>
      {chosen.map(({ name, value }) => {
        const option = known.find(({ id }) => id === value);
        const range = name === 'num_parameters' ? rangeOf(value) : null;
        const label = range
          ? `${stopLabel(range[0])} – ${stopLabel(range[1])}`
          : (option?.name ?? value.replace(/^(base_model|size_categories):?/, ''));
        return (
          <Tag
            key={name + value}
            icon={option?.icon}
            colour={option?.colour}
            onRemove={() => onChange(toggled(query, name, value))}
          >
            {label}
          </Tag>
        );
      })}
    </div>
  );
}

function Filters({
  kind,
  query,
  onChange
}: {
  kind: ListKind;
  query: URLSearchParams;
  onChange: (next: URLSearchParams) => void;
}): React.JSX.Element {
  const tabs = TABS[kind];
  const [tab, setTab] = useState(tabs[0].id);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string[]>([]);
  const words = useDebounced(text, 80).trim().toLowerCase();
  const current = tabs.find(({ id }) => id === tab) ?? tabs[0];
  return (
    <div className='mb-20'>
      <div className='mt-1.5 mb-5'>
        <Pills
          small
          options={tabs}
          value={tab}
          onChange={(id) => {
            setTab(id);
            setText('');
          }}
        />
      </div>
      {current.search && (
        <div className='mb-4'>
          <SearchInput
            placeholder={current.search}
            aria-label={current.search}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      )}
      {current.groups.map((group) => {
        const picked = query.getAll(group.param);
        const matching = words
          ? group.options.filter(({ name }) => name.toLowerCase().includes(words))
          : group.options;
        const all = open.includes(group.title) || !group.first || words;
        const shown = all
          ? matching
          : matching.filter(({ id }, i) => i < (group.first ?? 0) || picked.includes(id));
        if (group.options.length && !shown.length) return null;
        return (
          <section key={group.title} className={current.id === 'main' ? 'my-6' : 'mb-4.5'}>
            {current.groups.length > 1 && (
              <h4 className='mb-3 flex h-7 items-center text-sm font-medium text-gray-500'>
                {group.title === 'Size' ? (
                  <>
                    Size <span className='ml-1 text-gray-400'>(rows)</span>
                  </>
                ) : (
                  group.title
                )}
                {picked.length > 0 && (
                  <button
                    type='button'
                    onClick={() => {
                      const next = new URLSearchParams(query);
                      next.delete(group.param);
                      next.delete('p');
                      onChange(next);
                    }}
                    className='ml-auto flex cursor-pointer items-center rounded-full border border-gray-200 bg-white px-2 py-px text-sm text-gray-600 shadow-sm hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300'
                  >
                    <Icon name='refresh' className='mr-1.5 text-xs' />
                    {`Reset ${group.title}`}
                  </button>
                )}
              </h4>
            )}
            {group.param === 'num_parameters' ? (
              <Slider
                labels={STOPS.map((_, i) => stopLabel(i))}
                marks={[0, 2, 4, 6, 8, 10]}
                value={rangeOf(query.get('num_parameters'))}
                onChange={(range) => onChange(withRange(query, 'num_parameters', rangeText(range)))}
              />
            ) : group.param === 'size_categories' ? (
              <Slider
                labels={['< 1K', '1K', '10K', '100K', '1M', '10M', '100M', '1B', '10B', '100B', '1T', '> 1T']}
                marks={[0, 2, 4, 7, 11]}
                value={sizesOf(query.get('size_categories'))}
                onChange={(range) => onChange(withRange(query, 'size_categories', sizesText(range)))}
              />
            ) : (
              <div className='flex flex-wrap gap-1.5'>
                {shown.map(({ id, name, icon, colour }) => (
                  <Tag
                    key={id}
                    icon={icon}
                    colour={colour}
                    pill={group.pill}
                    active={picked.includes(id)}
                    faded={picked.length > 0 && !picked.includes(id)}
                    onClick={() => onChange(toggled(query, group.param, id))}
                  >
                    {name}
                  </Tag>
                ))}
                {!all && matching.length > shown.length && (
                  <Tag
                    onClick={() => setOpen([...open, group.title])}
                  >{`+ ${matching.length - shown.length}`}</Tag>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function withRange(query: URLSearchParams, name: string, value: string): URLSearchParams {
  const next = new URLSearchParams(query);
  next.delete('p');
  if (value) next.set(name, value);
  else next.delete(name);
  return next;
}

/** Row counts travel as a list of size classes. */
const sizesText = ([from, to]: [number, number]): string =>
  from === 0 && to === 11
    ? ''
    : `or:(${ROW_SIZES.slice(from, Math.max(from + 1, to))
        .map((size) => `size_categories:${size}`)
        .join(',')})`;
function sizesOf(value: string | null): [number, number] {
  const chosen = ROW_SIZES.flatMap((size, i) => (value?.includes(`size_categories:${size}`) ? [i] : []));
  return chosen.length ? [chosen[0], chosen[chosen.length - 1] + 1] : [0, 11];
}

function Slider({
  labels,
  marks,
  value,
  onChange
}: {
  labels: string[];
  marks: number[];
  value: [number, number];
  onChange: (range: [number, number]) => void;
}): React.JSX.Element {
  const [draft, setDraft] = useState<[number, number] | null>(null);
  const last = labels.length - 1;
  const [from, to] = draft ?? value;
  const at = (i: number): string => `${(i / last) * 100}%`;
  const input =
    'pointer-events-none absolute inset-x-0 -top-2 m-0 h-6 w-full appearance-none bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-black dark:[&::-moz-range-thumb]:bg-gray-400 [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-black dark:[&::-webkit-slider-thumb]:bg-gray-400';
  const finish = (): void => {
    if (draft) onChange(draft);
    setDraft(null);
  };
  return (
    <div className='relative mx-1 mb-6 h-10 pt-6'>
      <div className='relative h-4'>
        {marks.map((i) => {
          const end = i === from || i === to;
          return (
            <span
              key={i}
              style={i === 0 ? { left: 0 } : i === last ? { right: 0 } : { left: at(i) }}
              className={cn(
                'absolute -top-6 px-1 py-0.5 text-xs whitespace-nowrap',
                i > 0 && i < last && '-translate-x-1/2',
                end ? 'text-transparent' : 'text-gray-500'
              )}
            >
              {labels[i]}
            </span>
          );
        })}
        {[from, to].map((i, end) => (
          <span
            key={end}
            style={i === 0 ? { left: 0 } : i === last ? { right: 0 } : { left: at(i) }}
            className={cn(
              'absolute -top-6 z-1 rounded-sm border border-gray-200 bg-gray-100 px-1 py-0.5 text-xs whitespace-nowrap text-black dark:border-gray-800 dark:bg-gray-900 dark:text-white',
              i > 0 && i < last && '-translate-x-1/2'
            )}
          >
            {labels[i]}
          </span>
        ))}
        {labels.map(
          (label, i) =>
            i > 0 &&
            i < last && (
              <span
                key={label}
                className='absolute top-2 h-3 w-px bg-gray-300 dark:bg-gray-600'
                style={{ left: at(i) }}
              />
            )
        )}
        <span className='absolute top-px h-1 w-full rounded-full bg-gray-100 dark:bg-gray-800' />
        <span
          className='absolute top-px h-1 rounded-full bg-black dark:bg-gray-300'
          style={{ left: at(from), right: `${100 - (to / last) * 100}%` }}
        />
        {(['from', 'to'] as const).map((end) => (
          <input
            key={end}
            type='range'
            aria-label={end === 'from' ? 'At least' : 'At most'}
            aria-valuetext={labels[end === 'from' ? from : to]}
            min={0}
            max={last}
            value={end === 'from' ? from : to}
            onChange={(event) => {
              const i = Number(event.target.value);
              setDraft(end === 'from' ? [Math.min(i, to - 1), to] : [from, Math.max(i, from + 1)]);
            }}
            onPointerUp={finish}
            onKeyUp={finish}
            onBlur={finish}
            className={input}
          />
        ))}
      </div>
    </div>
  );
}

export function Pages({
  page,
  pages,
  onChange
}: {
  page: number;
  pages: number;
  onChange: (page: number) => void;
}): React.JSX.Element | null {
  if (pages < 2) return null;
  const near = [0, 1, page - 2, page - 1, page, page + 1, page + 2, pages - 1].filter(
    (p) => p >= 0 && p < pages
  );
  const list = [...new Set(page < 4 ? [...near, 2, 3, 4].filter((p) => p < pages) : near)].sort(
    (a, b) => a - b
  );
  const look = 'cursor-pointer rounded-lg px-2.5 py-1 hover:bg-gray-50 dark:hover:bg-gray-800';
  return (
    <nav aria-label='Pages' className='pt-10'>
      <ul className='flex items-center justify-center space-x-2 text-base select-none'>
        <li>
          <button
            type='button'
            disabled={page === 0}
            onClick={() => onChange(page - 1)}
            className={cn(look, 'flex items-center disabled:pointer-events-none disabled:opacity-50')}
          >
            <Icon name='triangle-left' className='mr-1.5' />
            Previous
          </button>
        </li>
        {list.map((p, i) => (
          <li key={p} className='hidden items-center @2xl:flex'>
            {i > 0 && p - list[i - 1] > 1 && <span className='px-2.5 py-1'>...</span>}
            <button
              type='button'
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onChange(p)}
              className={cn(
                look,
                p === page &&
                  'bg-gray-50 font-semibold ring-1 ring-gray-200 ring-inset dark:bg-gray-900 dark:text-yellow-500 dark:ring-gray-900'
              )}
            >
              {p + 1}
            </button>
          </li>
        ))}
        <li>
          <button
            type='button'
            disabled={page >= pages - 1}
            onClick={() => onChange(page + 1)}
            className={cn(look, 'flex items-center disabled:pointer-events-none disabled:opacity-50')}
          >
            Next
            <Icon name='triangle-right' className='ml-1.5' />
          </button>
        </li>
      </ul>
    </nav>
  );
}

export const More = ({ to, children }: { to: string; children: string }): React.JSX.Element => (
  <A
    to={to}
    className='self-center underline decoration-gray-300 underline-offset-8 transition-all hover:decoration-gray-800 hover:underline-offset-[6px] dark:text-gray-300 dark:decoration-gray-600 dark:hover:decoration-gray-300'
  >
    {children}
  </A>
);
