import { useMemo, useState } from 'react';
import { clock } from '@/kernel/clock';
import { useMe } from '../engine/account';
import { myRepos } from '../engine/repos';
import { fullNameOf, github, inbox, keyOf } from '../engine/state';
import { A, usePage } from './context';
import { useTrending } from './explore';
import { Icon } from './icon';
import { Button, Face, inputClass, Loading, PersonLink, When, buttonClass } from './kit';
import { InboxRow } from './notifications';
import { Facts } from './repo-card';
import { StarButton } from './repo/title';
import type { Person } from '../engine/types';

function Side(): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  const { recent } = github.use((s) => ({ repos: s.repos, recent: s.recent }));
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const own = myRepos(account).sort((a, b) => b.pushedAt - a.pushedAt);
  const names = [...new Map([...own.map(fullNameOf), ...recent].map((name) => [keyOf(name), name])).values()];
  const shown = names.filter((name) => name.toLowerCase().includes(text.trim().toLowerCase()));
  const lock = new Set(own.filter((repo) => repo.private).map(fullNameOf));
  return (
    <aside className='shrink-0 border-(--c-line-soft) p-4 @5xl:w-80 @5xl:border-r @5xl:p-6'>
      <div className='mb-3 flex items-center justify-between'>
        <h2 className='text-sm font-semibold'>Top repositories</h2>
        <Button size='sm' look='primary' icon='repo' onClick={() => navigate('/new')}>
          New
        </Button>
      </div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='Find a repository…'
        aria-label='Find a repository'
        className={inputClass}
      />
      <ul className='mt-3 grid gap-2 text-sm'>
        {shown.slice(0, all ? 100 : 7).map((name) => (
          <li key={name} className='flex items-center gap-2'>
            <Icon name={lock.has(name) ? 'lock' : 'repo'} className='text-(--c-fg2)' />
            <A to={`/${name}`} className='truncate font-semibold hover:text-(--c-link) hover:underline'>
              {name}
            </A>
          </li>
        ))}
      </ul>
      {!names.length && (
        <p className='mt-3 text-sm text-(--c-fg2)'>Repositories you make or open are listed here.</p>
      )}
      {shown.length > 7 && (
        <button
          type='button'
          onClick={() => setAll(!all)}
          className='mt-3 cursor-pointer text-xs text-(--c-fg2) hover:text-(--c-link)'
        >
          {all ? 'Show less' : 'Show more'}
        </button>
      )}
    </aside>
  );
}

interface FeedItem {
  person: Person;
  at: number;
  what: string;
  repo: string;
}
/** What others did with the player's repositories, newest first. */
export function useFeed(): FeedItem[] {
  const account = useMe();
  const { repos } = github.use((s) => ({ repos: s.repos }));
  return useMemo(
    () =>
      Object.values(repos)
        .filter(({ accountId, removal }) => accountId === account?.id && !removal)
        .flatMap((repo) => [
          ...repo.stargazers.map(({ person, at }) => ({
            person,
            at,
            what: 'starred',
            repo: fullNameOf(repo)
          })),
          ...repo.forkedBy.map(({ person, at }) => ({ person, at, what: 'forked', repo: fullNameOf(repo) }))
        ])
        .sort((a, b) => b.at - a.at)
        .slice(0, 12),
    [repos, account?.id]
  );
}

export function Dashboard(): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  const { items } = inbox.use((s) => ({ items: s.items }));
  const feed = useFeed();
  const trending = useTrending('week');
  const fresh = items.filter((item) => !item.done).slice(0, 5);
  const hour = new Date(clock.now()).getHours();
  const first = myRepos(account).length === 0;
  return (
    <div className='flex min-h-full flex-col-reverse justify-end @5xl:flex-row @5xl:justify-start'>
      <Side />
      <main className='min-w-0 flex-1 bg-(--c-muted) p-4 @3xl:p-6 dark:bg-(--c-bg)'>
        <div className='mx-auto max-w-[1200px]'>
          <h1 className='mb-5 text-2xl font-semibold'>
            Good {hour < 5 || hour >= 18 ? 'evening' : hour < 12 ? 'morning' : 'afternoon'},{' '}
            {account?.displayName.split(' ')[0]}
          </h1>
          <div>
            <div className='grid min-w-0 content-start gap-4'>
              {first && (
                <section className='rounded-md border border-(--c-line) bg-(--c-bg) p-6'>
                  <h2 className='text-base font-semibold'>Start a new repository for {account?.username}</h2>
                  <p className='mt-1 mb-4 text-sm text-(--c-fg2)'>
                    A repository contains all of your project’s files, revision history, and collaborator
                    discussion.
                  </p>
                  <div className='flex flex-wrap gap-2'>
                    <Button look='primary' onClick={() => navigate('/new')}>
                      Create a repository
                    </Button>
                    <Button onClick={() => navigate('/settings/tokens')}>
                      Get a token for the command line
                    </Button>
                  </div>
                </section>
              )}
              {fresh.length > 0 && (
                <section>
                  <h2 className='mb-2 flex items-center justify-between text-sm font-semibold'>
                    Needs your attention
                    <A to='/notifications' className='font-normal text-(--c-link) hover:underline'>
                      View all
                    </A>
                  </h2>
                  <ul className='overflow-hidden rounded-md border border-(--c-line)'>
                    {fresh.map((item) => (
                      <InboxRow key={item.id} item={item} />
                    ))}
                  </ul>
                </section>
              )}
              {feed.length > 0 && (
                <section>
                  <h2 className='mb-2 text-sm font-semibold'>Feed</h2>
                  <ul className='rounded-md border border-(--c-line) bg-(--c-bg) text-sm'>
                    {feed.map(({ person, at, what, repo }) => (
                      <li
                        key={`${person.login}${what}${repo}`}
                        className='flex items-center gap-2 border-t border-(--c-line-soft) px-4 py-3 first:border-t-0'
                      >
                        <Face person={person} size={32} />
                        <span className='min-w-0'>
                          <PersonLink person={person} /> <span className='text-(--c-fg2)'>{what}</span>{' '}
                          <A to={`/${repo}`} className='font-semibold hover:text-(--c-link) hover:underline'>
                            {repo}
                          </A>
                          <span className='block text-xs text-(--c-fg2)'>
                            <When at={at} />
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section>
                <h2 className='mb-2 flex items-center justify-between text-sm font-semibold'>
                  <span className='flex items-center gap-2'>
                    <Icon name='flame' className='text-(--c-fg2)' /> Trending repositories
                  </span>
                  <A to='/trending' className='font-normal text-(--c-link) hover:underline'>
                    See more
                  </A>
                </h2>
                <div className='rounded-md border border-(--c-line) bg-(--c-bg)'>
                  {trending.loading ? (
                    <Loading className='py-8!' />
                  ) : trending.rows.length ? (
                    trending.rows.slice(0, 5).map(({ row }) => (
                      <div
                        key={row.view.fullName}
                        className='flex items-start gap-3 border-t border-(--c-line-soft) p-4 first:border-t-0'
                      >
                        <Face
                          person={{ login: row.view.owner, avatarUrl: row.view.ownerAvatar }}
                          size={20}
                          square
                        />
                        <div className='min-w-0 flex-1'>
                          <A
                            to={`/${row.view.fullName}`}
                            className='text-sm font-semibold break-words hover:text-(--c-link) hover:underline'
                          >
                            {row.view.fullName}
                          </A>
                          <p className='mt-1 mb-2 line-clamp-2 text-sm text-(--c-fg2)'>
                            {row.view.description}
                          </p>
                          <Facts row={row} />
                        </div>
                        <StarButton fullName={row.view.fullName} />
                      </div>
                    ))
                  ) : (
                    <p className='p-6 text-sm text-(--c-fg2)'>GitHub cannot be reached right now.</p>
                  )}
                </div>
              </section>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

/** github.com for somebody without an account. */
export function Landing(): React.JSX.Element {
  const { navigate } = usePage();
  const [email, setEmail] = useState('');
  const trending = useTrending('week');
  return (
    <main className='min-h-full bg-[#0d1117] text-white'>
      <section className='bg-[radial-gradient(60%_60%_at_50%_100%,#3a1d7a_0,#1a1240_45%,#0d1117_100%)] px-6 pt-20 pb-28 text-center'>
        <h1 className='mx-auto max-w-3xl text-4xl leading-tight font-semibold tracking-tight text-balance @3xl:text-[64px]'>
          The future of building happens together
        </h1>
        <p className='mx-auto mt-5 max-w-2xl text-lg text-[#9198a1]'>
          Tools and trends evolve, but collaboration endures. With GitHub, developers, agents, and code come
          together on one platform.
        </p>
        <form
          className='mx-auto mt-8 flex max-w-md flex-col gap-3 @lg:flex-row'
          onSubmit={(e) => {
            e.preventDefault();
            navigate(`/signup?email=${encodeURIComponent(email)}`);
          }}
        >
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            type='email'
            aria-label='Enter your email'
            placeholder='Enter your email'
            className='h-12 min-w-0 flex-1 rounded-md bg-white px-4 text-base text-[#1f2328] outline-none'
          />
          <button type='submit' className={buttonClass('primary', 'md', 'h-12! px-5! text-base!')}>
            Sign up for GitHub
          </button>
        </form>
      </section>
      <section className='mx-auto max-w-3xl px-4 py-12'>
        <h2 className='mb-4 text-xl font-semibold'>What people are building now</h2>
        {trending.rows.slice(0, 5).map(({ row: { view } }) => (
          <A
            key={view.fullName}
            to={`/${view.fullName}`}
            className='flex items-center gap-3 border-t border-[#3d444d] py-4 hover:text-[#4493f8]'
          >
            <Face person={{ login: view.owner, avatarUrl: view.ownerAvatar }} size={32} square />
            <span className='min-w-0 flex-1'>
              <b className='block truncate font-semibold'>{view.fullName}</b>
              <span className='block truncate text-sm text-[#9198a1]'>{view.description}</span>
            </span>
            <span className='flex items-center gap-1 text-sm text-[#9198a1]'>
              <Icon name='star' /> {view.stars.toLocaleString('en-US')}
            </span>
          </A>
        ))}
        {!trending.rows.length && !trending.loading && (
          <p className='text-[#9198a1]'>GitHub cannot be reached right now.</p>
        )}
      </section>
    </main>
  );
}
