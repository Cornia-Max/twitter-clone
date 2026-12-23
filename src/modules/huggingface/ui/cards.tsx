import cn from 'clsx';
import { useNow, MINUTE } from '@/kernel/clock';
import { SimMark } from '@/ui/sim-mark';
import { likesOf, ownerAvatar } from '../engine/repos';
import { lastMonth, trendingAt } from '../engine/growth';
import { pipelineOf } from '../engine/card';
import { grantOf, pathOf } from '../engine/state';
import { taskOf } from '../data/facets';
import { time } from '../data/api';
import { A, card, Dot, Face, Icon, mono, Time } from './kit';
import { paramCount, short } from './format';
import type { ReactNode } from 'react';
import type { Ms, Provenance } from '@/contracts/common';
import type { RepoType } from '@/contracts/hub';
import type { AuthorData, ListedDataset, ListedModel, ListedSpace } from '../data/api';
import type { RepoRecord } from '../engine/types';

/** One repo in a list, from the real Hub or from this world. */
export interface Listed {
  type: RepoType;
  id: string;
  avatarUrl?: string;
  org?: boolean;
  provenance: Provenance;
  likes: number;
  downloads: number;
  updatedAt: Ms;
  createdAt?: Ms;
  trending?: number;
  private?: boolean;
  gated?: boolean;
  task?: string;
  params?: number;
  providers?: boolean;
  benchmark?: boolean;
  viewer?: boolean;
  rows?: number;
  title?: string;
  emoji?: string;
  colours?: [string, string];
  about?: string;
  stage?: string;
  hardware?: string;
  featured?: boolean;
  /** Can be called by agents: the badge of Spaces with an API for them. */
  agents?: boolean;
}

const base = (item: {
  id: string;
  authorData?: AuthorData;
  likes?: number;
  downloads?: number;
  lastModified?: string;
  private?: boolean;
  gated?: false | string;
}): Omit<Listed, 'type'> => ({
  id: item.id,
  avatarUrl: item.authorData?.avatarUrl,
  org: item.authorData?.type !== 'user',
  provenance: 'mirrored',
  likes: item.likes ?? 0,
  downloads: item.downloads ?? 0,
  updatedAt: time(item.lastModified),
  private: item.private,
  gated: !!item.gated
});

export const fromModel = (item: ListedModel): Listed => ({
  ...base(item),
  type: 'model',
  task: item.pipeline_tag,
  params: item.numParameters,
  providers: !!item.availableInferenceProviders?.length
});
export const fromDataset = (item: ListedDataset): Listed => ({
  ...base(item),
  type: 'dataset',
  benchmark: item.isBenchmark,
  viewer: (item.datasetsServerInfo?.viewer ?? 'none') !== 'none',
  rows: item.datasetsServerInfo?.numRows
});
export const fromSpace = (item: ListedSpace): Listed => ({
  ...base(item),
  type: 'space',
  title: item.title ?? item.id.split('/')[1],
  emoji: item.emoji,
  colours: [item.colorFrom ?? 'gray', item.colorTo ?? 'gray'],
  about: item.shortDescription ?? item.ai_short_description,
  stage: item.runtime?.stage,
  hardware: item.runtime?.hardware?.current ?? undefined,
  featured: item.featured,
  agents: item.tags?.includes('mcp-server') ?? false,
  trending: item.trendingScore
});

export function fromRecord(repo: RepoRecord, now: Ms): Listed {
  const { meta } = repo;
  return {
    type: repo.type,
    id: repo.id,
    avatarUrl: ownerAvatar(repo),
    provenance: repo.by,
    likes: likesOf(repo, now),
    downloads: lastMonth(repo.growth, now),
    updatedAt: repo.updatedAt,
    createdAt: repo.createdAt,
    trending: trendingAt(repo.growth, now),
    private: repo.private,
    gated: !!repo.gated,
    task: pipelineOf(meta, repo.inspection),
    // A made-up size is only shown where there is room to say so.
    params: repo.sizeInvented ? undefined : repo.inspection.params,
    viewer:
      repo.type === 'dataset' && repo.files.some(({ path }) => /\.(csv|tsv|jsonl?|parquet)$/i.test(path)),
    title: meta.title ?? repo.id.split('/')[1],
    emoji: meta.emoji,
    colours: [meta.colorFrom ?? 'gray', meta.colorTo ?? 'gray'],
    about: meta.short,
    hardware: grantOf(repo.key)?.hardware,
    stage: repo.disabled || meta.sdk === 'docker' ? 'PAUSED' : meta.sdk === 'static' ? 'RUNNING' : 'SLEEPING'
  };
}

const Row = ({ parts }: { parts: ReactNode[] }): React.JSX.Element => (
  <div className='mr-1 flex items-center overflow-hidden text-sm leading-tight whitespace-nowrap text-gray-400'>
    {parts.filter(Boolean).map((part, i) => (
      <span key={i} className={cn('flex items-center', i ? 'shrink-0' : 'min-w-0 overflow-hidden')}>
        {i > 0 && <Dot />}
        {part}
      </span>
    ))}
  </div>
);

export function RepoCard({ repo, plain }: { repo: Listed; plain?: boolean }): React.JSX.Element {
  const now = useNow(MINUTE);
  if (repo.type === 'space') return <SpaceCard repo={repo} low />;
  const task = taskOf(repo.task);
  return (
    <article className={cn(card, 'group/repo relative')}>
      <A to={pathOf(repo.type, repo.id)} className='block p-2'>
        <header className='mb-0.5 flex items-center'>
          {repo.type === 'dataset' ? (
            <Icon name='datasets' className='mr-1 -ml-0.5 text-gray-400' />
          ) : (
            !plain && (
              <Face src={repo.avatarUrl} name={repo.id.split('/')[0]} org={repo.org} className='mr-1.5' />
            )
          )}
          <h4
            className={cn(
              mono,
              'truncate text-[.9rem] text-black dark:text-gray-200 dark:group-hover/repo:text-yellow-500',
              repo.type === 'dataset' ? 'group-hover/repo:text-red-600' : 'group-hover/repo:text-indigo-600'
            )}
          >
            {repo.id}
          </h4>
          {repo.private && (
            <span className='ml-2 rounded-sm border border-gray-200 px-1 text-xs leading-tight text-gray-500 dark:border-gray-700'>
              private
            </span>
          )}
          <SimMark provenance={repo.provenance} className='ml-2' />
        </header>
        <Row
          parts={[
            task && !plain && (
              <>
                <Icon name={task.icon} className='mr-1.5 text-[.8rem]' />
                <span className='truncate '>{task.name}</span>
              </>
            ),
            repo.benchmark && !plain && (
              <>
                <Icon name='benchmark' className='mr-1 w-3 text-amber-500' />
                Benchmark
              </>
            ),
            !!repo.viewer && !repo.benchmark && !plain && (
              <>
                <Icon name='viewer' className='mr-1 w-3' />
                Viewer
              </>
            ),
            !!repo.params && !plain && (
              <>
                <Icon name='params' className='mr-1 -ml-px size-3' />
                {paramCount(repo.params)}
              </>
            ),
            <span key='t' className='truncate'>
              <span className='@max-md:hidden'>Updated </span>
              <Time at={repo.updatedAt || now} style='list' />
            </span>,
            !!repo.rows && !plain && (
              <>
                <Icon name='rows' className='mr-1 w-3' />
                {short(repo.rows)}
              </>
            ),
            repo.downloads > 0 && (
              <>
                <Icon name='download' className='mr-0.5 w-3' />
                {short(repo.downloads)}
              </>
            ),
            !!repo.providers && !plain && (
              <Icon name='bolt' className='-mx-0.5 text-yellow-400 dark:text-yellow-500' />
            ),
            repo.likes > 0 && (
              <>
                <Icon name='heart' className='mr-1 w-3' />
                {short(repo.likes)}
              </>
            )
          ]}
        />
      </A>
    </article>
  );
}

const COLOURS: Record<string, string> = {
  red: '#e7000b',
  yellow: '#d08700',
  green: '#00a63e',
  blue: '#155dfc',
  indigo: '#4f39f6',
  purple: '#9810fa',
  pink: '#e60076',
  gray: '#4a5565'
};
export const SPACE_COLOURS = Object.keys(COLOURS);
export const gradientOf = ([from, to]: [string, string] = ['gray', 'gray']): string =>
  `linear-gradient(to bottom right, ${COLOURS[from] ?? COLOURS.gray}, ${COLOURS[to] ?? COLOURS.gray})`;

const HARDWARE: Record<string, string> = {
  'zero-a10g': 'Zero',
  'cpu-basic': '',
  'cpu-upgrade': 'CPU Upgrade',
  't4-small': 'T4',
  't4-medium': 'T4',
  l4x1: 'L4',
  'a10g-small': 'A10G',
  'a10g-large': 'A10G',
  a100: 'A100'
};
export const stageOf = (stage: string | undefined): string =>
  ({
    RUNNING: 'Running',
    RUNNING_BUILDING: 'Running',
    RUNNING_APP_STARTING: 'Running',
    SLEEPING: 'Sleeping',
    PAUSED: 'Paused',
    BUILDING: 'Building',
    APP_STARTING: 'Starting',
    RUNTIME_ERROR: 'Runtime error',
    BUILD_ERROR: 'Build error',
    CONFIG_ERROR: 'Configuration error',
    NO_APP_FILE: 'No application file',
    STOPPED: 'Stopped'
  })[stage ?? ''] ?? '';

const badge =
  'inline-flex h-4 items-center rounded-sm border border-white/5 bg-white/10 px-1 leading-tight text-white';

export function SpaceCard({ repo, low }: { repo: Listed; low?: boolean }): React.JSX.Element {
  const stage = stageOf(repo.stage);
  const hardware = repo.hardware ? (HARDWARE[repo.hardware] ?? repo.hardware.replace(/-/g, ' ')) : '';
  const heart = (
    <span className={cn(badge, 'text-xs')}>
      <Icon name='heart' className='mr-1 text-gray-100' />
      {short(repo.likes)}
    </span>
  );
  return (
    <article>
      <A
        to={pathOf('space', repo.id)}
        style={{ background: gradientOf(repo.colours) }}
        className={cn(
          'group relative flex flex-col justify-between overflow-hidden rounded-xl text-white shadow-sm hover:shadow-inner hover:brightness-110',
          low ? 'h-[60px]' : 'h-40 @min-[1536px]:h-[10.5rem]'
        )}
      >
        <span className='pointer-events-none absolute top-0 left-0 h-full w-1/2 bg-linear-to-br from-black/20 via-transparent to-transparent' />
        {!low && (
          <header className='relative flex h-[34px] items-start gap-x-1.5 overflow-hidden rounded-b-2xl bg-black/4 px-3.5 pt-[8.5px] text-[0.725rem]'>
            {stage && (
              <span className={cn(badge, mono, 'min-w-0 whitespace-nowrap opacity-90')}>
                {stage}
                {hardware && stage === 'Running' && (
                  <>
                    <span className='mx-1'>on</span>
                    {hardware === 'Zero' && <Icon name='zero' className='mr-0.5 size-2.5' />}
                    <span className='-skew-x-6 truncate font-bold uppercase'>{hardware}</span>
                  </>
                )}
              </span>
            )}
            {repo.agents && (
              <span className={cn(badge, 'shrink-0 gap-0.5 text-xs opacity-90')}>
                <Icon name='agents' className='size-3' />
                Agents
              </span>
            )}
            <span className='ml-auto flex shrink-0 gap-1.5'>
              {repo.featured && (
                <span className={cn(badge, 'gap-1 text-xs')}>
                  <Icon name='fire' className='size-2.5' />
                  {!(hardware && repo.agents) && 'Featured'}
                </span>
              )}
              {repo.private && <span className={badge}>Private</span>}
              {heart}
            </span>
          </header>
        )}
        <div className={cn('relative', low ? 'flex h-full flex-col justify-center px-3 pr-16' : 'px-4')}>
          <h4
            className={cn(
              'mb-0.5 flex items-center gap-1.5 leading-tight font-semibold drop-shadow-lg',
              low ? 'text-sm' : 'text-lg'
            )}
          >
            <span className={low ? 'truncate' : 'line-clamp-2 text-balance'}>{repo.title}</span>
            <span className='leading-none'>{repo.emoji}</span>
            <SimMark provenance={repo.provenance} />
          </h4>
          {repo.about && (
            <p
              className={cn(
                'text-[0.8375rem]/[1.15rem] text-gray-200 opacity-85',
                low ? 'line-clamp-1' : 'line-clamp-2'
              )}
            >
              {repo.about}
            </p>
          )}
        </div>
        {low && <span className='absolute top-2.5 right-3'>{heart}</span>}
        {!low && (
          <footer className='relative flex h-[34px] items-center justify-between rounded-2xl bg-black/4 px-4 pt-2.5 pb-3 text-xs text-gray-300'>
            <span className={cn(mono, 'flex min-w-0 items-center text-[.725rem]')}>
              <Face
                src={repo.avatarUrl}
                name={repo.id.split('/')[0]}
                org={repo.org}
                size={12}
                className='mr-1.5'
              />
              <span className='truncate'>{repo.id.split('/')[0]}</span>
            </span>
            {!!repo.updatedAt && <Time at={repo.updatedAt} style='list' className='flex-none' />}
          </footer>
        )}
      </A>
    </article>
  );
}

/* ------------------------------------------------ this world's repos among the real ones ---------------------------- */

export type Sort =
  'trending' | 'likes' | 'downloads' | 'created' | 'modified' | 'most_params' | 'least_params';
const VALUE: Record<Sort, (repo: Listed) => number> = {
  trending: (repo) => repo.trending ?? 0,
  likes: (repo) => repo.likes,
  downloads: (repo) => repo.downloads,
  created: (repo) => repo.createdAt ?? repo.updatedAt,
  modified: (repo) => repo.updatedAt,
  most_params: (repo) => repo.params ?? 0,
  least_params: (repo) => -(repo.params ?? Infinity)
};

/**
 * Puts repos of this world where their numbers place them in a page of the real list. A page only shows what belongs
 * between its first and last entry, so nothing appears twice when turning pages.
 */
export function mergeInto(
  page: Listed[],
  ours: Listed[],
  sort: Sort,
  first: boolean,
  last: boolean
): Listed[] {
  const value = VALUE[sort];
  if (!page.length) return first ? [...ours].sort((a, b) => value(b) - value(a)) : [];
  const top = first ? Infinity : value(page[0]);
  const floor = last ? -Infinity : value(page[page.length - 1]);
  const fits = ours.filter((repo) => value(repo) < top && value(repo) >= floor);
  const out = [...page];
  for (const repo of fits.sort((a, b) => value(a) - value(b))) {
    const at = out.findIndex((other) => value(other) <= value(repo));
    out.splice(at < 0 ? out.length : at, 0, repo);
  }
  return out;
}
