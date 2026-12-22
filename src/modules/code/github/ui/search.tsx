import cn from 'clsx';
import { compact } from './count';
import { getApi } from '../data/client';
import { personOfApi } from '../data/source';
import { canSee } from '../engine/repos';
import { allRepos, fullNameOf, github } from '../engine/state';
import { A } from './context';
import { SearchBox } from './header';
import { Blank, Face, Loading, Offline } from './kit';
import { RepoItem, rowOfApiRepo, rowOfOwn } from './repo-card';
import { useAsync } from './use';
import type { ApiRepo, ApiSearch, ApiUser } from '../data/api';
import type { RepoRow } from './repo-card';

const PER_PAGE = 20;
const matches = (query: string): RepoRow[] => {
  const topic = /topic:(\S+)/.exec(query)?.[1]?.toLowerCase();
  const words = query
    .replace(/\w+:\S+/g, '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return allRepos()
    .filter((repo) => canSee(repo) && !repo.removal)
    .filter(
      (repo) =>
        (!topic || repo.topics.includes(topic)) &&
        words.every((word) =>
          `${fullNameOf(repo)} ${repo.description} ${repo.topics.join(' ')}`.toLowerCase().includes(word)
        )
    )
    .map(rowOfOwn);
};

export function SearchPage({
  query,
  type,
  page
}: {
  query: string;
  type: string;
  page: number;
}): React.JSX.Element {
  github.use((s) => ({ repos: s.repos, stars: s.stars }));
  const users = type === 'users';
  const path = users
    ? `/search/users?per_page=${PER_PAGE}&page=${page}&q=${encodeURIComponent(query)}`
    : `/search/repositories?per_page=${PER_PAGE}&page=${page}&q=${encodeURIComponent(query)}`;
  const { data, loading, reload } = useAsync(
    () => (query ? getApi<ApiSearch<ApiRepo & ApiUser>>(path) : null),
    [path],
    path
  );
  if (!query)
    return (
      <div className='mx-auto w-full max-w-2xl px-4 py-10'>
        <SearchBox className='h-10!' />
        <Blank boxed={false} icon='search' title='Search GitHub'>
          Real repositories and people are looked up live; what was made in this world is found too.
        </Blank>
      </div>
    );
  const own = users || page > 1 ? [] : matches(query);
  const found = data?.data;
  const link = (kind: string, to = 1): string =>
    `/search?q=${encodeURIComponent(query)}&type=${kind}${to > 1 ? `&p=${to}` : ''}`;
  const pages = Math.min(50, Math.ceil((found?.total_count ?? 0) / PER_PAGE));
  return (
    <div className='mx-auto flex w-full max-w-[1100px] flex-col gap-2 px-4 py-4 @3xl:flex-row @3xl:gap-8'>
      <aside className='shrink-0 @3xl:w-56'>
        <SearchBox className='mb-3 @3xl:hidden' />
        <h2 className='mb-2 hidden text-xs font-semibold text-(--c-fg2) @3xl:block'>Filter by</h2>
        <nav className='flex gap-1 @3xl:flex-col'>
          {[
            ['repositories', 'Repositories'],
            ['users', 'Users']
          ].map(([id, label]) => (
            <A
              key={id}
              to={link(id)}
              className={cn(
                'flex h-8 items-center rounded-md px-3 text-sm hover:bg-(--c-hover)',
                (id === 'users') === users && 'bg-(--c-hover) font-semibold'
              )}
            >
              {label}
            </A>
          ))}
        </nav>
      </aside>
      <div className='min-w-0 flex-1'>
        {found && (
          <h1 className='text-sm font-semibold'>{compact(found.total_count + own.length)} results</h1>
        )}
        <ul>
          {own.map((row) => (
            <RepoItem key={row.view.fullName} row={row} full />
          ))}
          {!users && found?.items.map((repo) => <RepoItem key={repo.id} row={rowOfApiRepo(repo)} full />)}
          {users &&
            found?.items.map((user) => (
              <li key={user.login} className='flex items-center gap-3 border-b border-(--c-line-soft) py-4'>
                <Face person={personOfApi(user)} size={32} />
                <A to={`/${user.login}`} className='font-semibold text-(--c-link) hover:underline'>
                  {user.login}
                </A>
                <span className='text-xs text-(--c-fg2)'>
                  {user.type === 'Organization' ? 'Organization' : ''}
                </span>
              </li>
            ))}
        </ul>
        {loading && !data ? (
          <Loading />
        ) : !found ? (
          <div className='pt-6'>
            <Offline retry={reload} what='Search' />
          </div>
        ) : (
          !found.items.length &&
          !own.length && (
            <Blank
              icon='search'
              title={`Your search did not match any ${users ? 'users' : 'repositories'}`}
            />
          )
        )}
        {pages > 1 && (
          <nav aria-label='Pages' className='flex justify-center gap-4 py-6 text-sm text-(--c-link)'>
            {page > 1 && <A to={link(type, page - 1)}>Previous</A>}
            <span className='text-(--c-fg)'>
              {page} of {pages}
            </span>
            {page < pages && <A to={link(type, page + 1)}>Next</A>}
          </nav>
        )}
      </div>
    </div>
  );
}
