import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { compact } from './count';
import { getApi } from '../data/client';
import { languageColor } from '../data/languages';
import { totalAt, gained } from '../engine/growth';
import { allRepos, github } from '../engine/state';
import { A } from './context';
import { Icon } from './icon';
import { inputClass, Loading, Offline } from './kit';
import { rowOfApiRepo, rowOfOwn } from './repo-card';
import { StarButton } from './repo/title';
import { useAsync } from './use';
import type { ApiRepo, ApiSearch } from '../data/api';
import type { RepoRow } from './repo-card';

const RANGES = {
  today: { label: 'Today', days: 1 },
  week: { label: 'This week', days: 7 },
  month: { label: 'This month', days: 30 }
};
type Range = keyof typeof RANGES;
const LANGUAGES = [
  'Python',
  'TypeScript',
  'JavaScript',
  'Rust',
  'Go',
  'C++',
  'C',
  'Java',
  'Kotlin',
  'Swift',
  'Jupyter Notebook',
  'Shell'
];

/** New projects with the most stars, live from GitHub, with the player's own among them when they grow as fast. */
export function useTrending(
  range: Range,
  language = ''
): { rows: { row: RepoRow; gain?: number }[]; loading: boolean; offline: boolean; reload: () => void } {
  const { repos } = github.use((s) => ({ repos: s.repos, stars: s.stars }));
  const { days } = RANGES[range];
  // The day decides, not the minute: the same question is only asked once.
  const since = new Date(clock.now() - Math.max(days, 2) * 7 * DAY).toISOString().slice(0, 10);
  const path = `/search/repositories?q=${encodeURIComponent(`created:>${since}${language ? ` language:"${language}"` : ''}`)}&sort=stars&order=desc&per_page=25`;
  const { data, loading, reload } = useAsync(() => getApi<ApiSearch<ApiRepo>>(path), [path], path);
  const now = clock.now();
  const real = (data?.data?.items ?? []).map((repo) => ({ row: rowOfApiRepo(repo) }));
  const least = real.at(-1)?.row.view.stars ?? 50;
  const own = Object.keys(repos).length
    ? allRepos()
        .filter(
          (repo) =>
            !repo.private && !repo.removal && totalAt(repo.growth, 'stars', now) >= Math.min(least, 400)
        )
        .map((repo) => ({ row: rowOfOwn(repo), gain: gained(repo.growth, 'stars', now - days * DAY, now) }))
        .filter(({ gain }) => gain > 20)
    : [];
  return {
    rows: [...own, ...real].sort((a, b) => b.row.view.stars - a.row.view.stars),
    loading: loading && !data,
    offline: !!data && !data.data,
    reload
  };
}

export function Trending(): React.JSX.Element {
  const [range, setRange] = useState<Range>('week');
  const [language, setLanguage] = useState('');
  const { rows, loading, offline, reload } = useTrending(range, language);
  return (
    <div>
      <div className='border-b border-(--c-line) bg-(--c-muted) px-4 py-10 text-center'>
        <h1 className='text-[32px] leading-tight'>Trending</h1>
        <p className='mt-1 text-base text-(--c-fg2)'>
          New projects the GitHub community stars most, by when they were created.
        </p>
      </div>
      <div className='mx-auto w-full max-w-[1012px] px-4 py-8'>
        <section className='rounded-md border border-(--c-line)'>
          <header className='flex flex-wrap items-center justify-end gap-2 rounded-t-md border-b border-(--c-line) bg-(--c-muted) p-3 text-sm'>
            <b className='mr-auto font-semibold'>Repositories</b>
            <select
              aria-label='Language'
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className={cn(inputClass, 'w-40!')}
            >
              <option value=''>Any language</option>
              {LANGUAGES.map((one) => (
                <option key={one}>{one}</option>
              ))}
            </select>
            <select
              aria-label='Date range'
              value={range}
              onChange={(e) => setRange(e.target.value as Range)}
              className={cn(inputClass, 'w-32!')}
            >
              {Object.entries(RANGES).map(([id, { label }]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </header>
          {loading ? (
            <Loading />
          ) : (
            <>
              {rows.map(({ row, gain }) => (
                <TrendRow key={row.view.fullName} row={row} gain={gain} />
              ))}
              {offline && (
                <div className='p-4'>
                  <Offline retry={reload} what='Trending' />
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function TrendRow({ row: { view, language }, gain }: { row: RepoRow; gain?: number }): React.JSX.Element {
  return (
    <article className='border-t border-(--c-line-soft) p-4 first-of-type:border-t-0'>
      <div className='flex items-start justify-between gap-3'>
        <h2 className='min-w-0 text-xl break-words text-(--c-link)'>
          <Icon name='repo' className='mr-2 inline text-(--c-fg2)' />
          <A to={`/${view.fullName}`} className='hover:underline'>
            {view.owner} / <b className='font-semibold'>{view.name}</b>
          </A>
        </h2>
        <StarButton fullName={view.fullName} />
      </div>
      {view.description && <p className='mt-2 max-w-3xl text-sm text-(--c-fg2)'>{view.description}</p>}
      <p className='mt-3 flex flex-wrap items-center gap-4 text-xs text-(--c-fg2)'>
        {language && (
          <span className='flex items-center gap-1'>
            <span className='size-3 rounded-full' style={{ background: languageColor(language) }} />{' '}
            {language}
          </span>
        )}
        <span className='flex items-center gap-1'>
          <Icon name='star' /> {view.stars.toLocaleString('en-US')}
        </span>
        <span className='flex items-center gap-1'>
          <Icon name='repo-forked' /> {view.forks.toLocaleString('en-US')}
        </span>
        {gain !== undefined && (
          <span className='ml-auto flex items-center gap-1'>
            <Icon name='star' /> {compact(gain)} new
          </span>
        )}
      </p>
    </article>
  );
}

const TOPICS = [
  'llm',
  'machine-learning',
  'pytorch',
  'transformers',
  'ai-agents',
  'rag',
  'computer-vision',
  'react',
  'nextjs',
  'typescript',
  'rust',
  'python',
  'cli',
  'self-hosted',
  'android',
  'game-engine',
  'database',
  'awesome-list'
];

export function Topics(): React.JSX.Element {
  return (
    <div className='mx-auto w-full max-w-[1012px] px-4 py-8'>
      <h1 className='text-[32px] leading-tight'>Topics</h1>
      <p className='mt-1 mb-6 text-base text-(--c-fg2)'>Browse popular topics on GitHub.</p>
      <ul className='grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-3'>
        {TOPICS.map((topic) => (
          <li key={topic}>
            <A
              to={`/search?q=${encodeURIComponent(`topic:${topic}`)}`}
              className='flex items-center gap-3 rounded-md border border-(--c-line) p-4 font-semibold hover:bg-(--c-muted)'
            >
              <span className='grid size-10 place-items-center rounded-md bg-(--c-chip) font-light text-(--c-link)'>
                #
              </span>{' '}
              {topic}
            </A>
          </li>
        ))}
      </ul>
    </div>
  );
}
