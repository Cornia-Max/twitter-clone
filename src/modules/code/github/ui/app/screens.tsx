import { useState } from 'react';
import cn from 'clsx';
import { signOut } from '@/world/accounts';
import { compact } from '../count';
import { asPerson, SERVICE, useMe } from '../../engine/account';
import { followersNow, myRepos } from '../../engine/repos';
import { fullNameOf, github, inbox } from '../../engine/state';
import { A, usePage } from '../context';
import { useFeed } from '../dashboard';
import { useTrending } from '../explore';
import { Icon } from '../icon';
import { Button, Dropdown, Face, IconButton, Loading, Offline, PersonLink, When } from '../kit';
import { setItem } from '../notifications';
import { Facts, ownRows } from '../repo-card';
import { StarButton } from '../repo/title';
import type { ReactNode } from 'react';
import type { InboxItem } from '../../engine/types';
import type { IconName } from '../icon';
import type { About } from '../profile';

/** Title bar of the four main screens of the Android app. */
const Bar = ({ title, children }: { title?: string; children?: ReactNode }): React.JSX.Element => (
  <header className='flex h-16 shrink-0 items-center gap-1 bg-(--c-bg) pr-2 pl-4'>
    <h1 className='flex-1 text-[22px] font-bold'>{title}</h1>
    {children}
  </header>
);
const Blue = ({
  icon,
  label,
  onClick
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
}): React.JSX.Element => (
  <IconButton icon={icon} label={label} size={22} onClick={onClick} className='size-11! text-(--c-link)!' />
);
const Tile = ({
  icon,
  color,
  label,
  to,
  count
}: {
  icon: IconName;
  color: string;
  label: string;
  to: string;
  count?: number;
}): React.JSX.Element => (
  <A to={to} className='flex h-14 items-center gap-4 px-4 active:bg-(--c-hover)'>
    <span className='grid size-8 place-items-center rounded-md text-white' style={{ background: color }}>
      <Icon name={icon} />
    </span>
    <span className='flex-1 text-base'>{label}</span>
    {count !== undefined && <span className='text-base text-(--c-fg2)'>{compact(count)}</span>}
  </A>
);
const Section = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <section className='border-b border-(--c-line-soft) py-2'>
    <h2 className='px-4 py-2 text-base font-semibold'>{title}</h2>
    {children}
  </section>
);

export function AppHome(): React.JSX.Element {
  const { navigate } = usePage();
  const account = useMe();
  const { recent } = github.use((s) => ({ recent: s.recent, repos: s.repos }));
  const own = myRepos(account).sort((a, b) => b.pushedAt - a.pushedAt);
  const names = [
    ...new Map([...own.map(fullNameOf), ...recent].map((name) => [name.toLowerCase(), name])).values()
  ].slice(0, 8);
  const faces = new Map(
    own.map((repo) => [fullNameOf(repo), account ? asPerson(account).avatarUrl : undefined])
  );
  return (
    <>
      <Bar title='Home'>
        <Blue icon='search' label='Search' onClick={() => navigate('/search')} />
        <Blue icon='plus-circle' label='New repository' onClick={() => navigate('/new')} />
      </Bar>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <Section title='My Work'>
          <Tile icon='issue-opened' color='#2da44e' label='Issues' to='/issues' />
          <Tile icon='git-pull-request' color='#218bff' label='Pull Requests' to='/pulls' />
          <Tile icon='repo' color='#424a53' label='Repositories' to='/me?tab=repositories' />
          <Tile icon='star' color='#d4a72c' label='Starred' to='/me?tab=stars' />
        </Section>
        <Section title='Recent'>
          {names.map((name) => {
            const [owner, repo] = name.split('/');
            return (
              <A
                key={name}
                to={`/${name}`}
                className='flex min-h-16 items-center gap-4 px-4 active:bg-(--c-hover)'
              >
                <Face
                  person={{
                    login: owner,
                    avatarUrl: faces.get(name) ?? `https://github.com/${owner}.png?size=80`
                  }}
                  size={32}
                  square={!faces.has(name)}
                />
                <span className='min-w-0'>
                  <span className='block truncate text-sm text-(--c-fg2)'>{owner}</span>
                  <span className='block truncate text-base'>{repo}</span>
                </span>
              </A>
            );
          })}
          {!names.length && (
            <p className='px-4 pb-4 text-sm text-(--c-fg2)'>Repositories you make or open appear here.</p>
          )}
        </Section>
      </div>
    </>
  );
}

const KIND: Record<InboxItem['kind'], [IconName, string]> = {
  issue: ['issue-opened', 'text-(--c-open)'],
  pull: ['git-pull-request', 'text-(--c-open)'],
  star: ['star-fill', 'text-[#eac54f]'],
  fork: ['repo-forked', 'text-(--c-fg2)'],
  release: ['tag', 'text-(--c-link)'],
  alert: ['alert', 'text-(--c-attention)']
};
export function AppInbox(): React.JSX.Element {
  const { items } = inbox.use((s) => ({ items: s.items }));
  const [view, setView] = useState<'inbox' | 'unread' | 'done'>('inbox');
  const shown = items.filter((item) =>
    view === 'done' ? item.done : !item.done && (view === 'inbox' || item.unread)
  );
  return (
    <>
      <Bar title='Inbox'>
        <Dropdown
          label='Inbox menu'
          trigger={<Blue icon='kebab-horizontal' label='More' />}
          items={[
            {
              label: 'Mark all as read',
              onSelect: () => inbox.set((s) => s.items.forEach((item) => (item.unread = false)))
            },
            {
              label: 'Mark all as done',
              onSelect: () =>
                inbox.set((s) =>
                  s.items.forEach((item) => Object.assign(item, { done: true, unread: false }))
                )
            }
          ]}
        />
      </Bar>
      <div className='flex gap-2 border-b border-(--c-line-soft) px-4 pb-3 text-sm'>
        {(['inbox', 'unread', 'done'] as const).map((id) => (
          <button
            key={id}
            type='button'
            aria-pressed={id === view}
            onClick={() => setView(id)}
            className={cn(
              'h-8 cursor-pointer rounded-full border px-4 capitalize',
              id === view
                ? 'border-(--c-link) bg-(--c-chip) text-(--c-link)'
                : 'border-(--c-line-soft) bg-(--c-muted)'
            )}
          >
            {id}
          </button>
        ))}
      </div>
      <ul className='min-h-0 flex-1 overflow-y-auto'>
        {shown.map((item) => (
          <li key={item.id} className='flex gap-3 border-b border-(--c-line-soft) px-4 py-4'>
            <span className='flex w-6 flex-col items-center gap-2 pt-0.5'>
              <Icon name={KIND[item.kind][0]} size={20} className={KIND[item.kind][1]} />
              {item.unread && <span className='size-2.5 rounded-full bg-(--c-link)' />}
            </span>
            <A
              to={item.path}
              onClick={() => setItem(item.id, (i) => void (i.unread = false))}
              className='min-w-0 flex-1'
            >
              <span className='block truncate text-sm text-(--c-fg2)'>
                {item.repo} {item.num && `#${item.num}`}
              </span>
              <span className={cn('block text-base leading-snug', item.unread && 'font-semibold')}>
                {item.title}
              </span>
              <span className='text-sm text-(--c-fg2)'>{item.reason}</span>
            </A>
            <span className='flex flex-col items-end gap-1 text-xs text-(--c-fg2)'>
              <When at={item.at} bare />
              <IconButton
                icon={item.done ? 'reply' : 'check'}
                label={item.done ? 'Move to inbox' : 'Done'}
                onClick={() => setItem(item.id, (i) => Object.assign(i, { done: !i.done, unread: false }))}
              />
            </span>
          </li>
        ))}
        {!shown.length && (
          <li className='px-8 py-24 text-center'>
            <Icon name='inbox' size={24} className='mx-auto mb-3 text-(--c-fg2)' />
            <b className='text-lg font-semibold'>{view === 'done' ? 'Nothing here yet' : 'All caught up!'}</b>
          </li>
        )}
      </ul>
    </>
  );
}

export function AppExplore(): React.JSX.Element {
  const feed = useFeed();
  const { rows, loading, offline, reload } = useTrending('week');
  return (
    <>
      <Bar title='Explore' />
      <div className='min-h-0 flex-1 overflow-y-auto bg-(--c-muted)'>
        <div className='bg-(--c-bg)'>
          <Section title='Discover'>
            <Tile icon='flame' color='#cf222e' label='Trending Repositories' to='/trending' />
            <Tile icon='smiley' color='#8250df' label='Topics' to='/topics' />
          </Section>
        </div>
        <h2 className='px-4 pt-4 pb-2 text-base font-semibold'>Activity</h2>
        {feed.map(({ person, at, what, repo }) => (
          <div key={`${person.login}${what}${repo}`} className='flex items-center gap-3 px-4 py-2.5 text-sm'>
            <Face person={person} size={36} />
            <span className='min-w-0 flex-1'>
              <PersonLink person={person} /> <span className='text-(--c-fg2)'>{what}</span>{' '}
              <A to={`/${repo}`} className='font-semibold'>
                {repo}
              </A>
            </span>
            <span className='text-xs text-(--c-fg2)'>
              <When at={at} bare />
            </span>
          </div>
        ))}
        {loading && <Loading />}
        {offline && (
          <div className='bg-(--c-bg) p-4'>
            <Offline retry={reload} what='Trending' />
          </div>
        )}
        {rows.slice(0, 12).map(({ row }) => (
          <article key={row.view.fullName} className='mx-2 mb-2 rounded-xl bg-(--c-bg) p-4'>
            <A to={`/${row.view.fullName}`} className='flex items-center gap-2 text-sm'>
              <Face person={{ login: row.view.owner, avatarUrl: row.view.ownerAvatar }} size={20} square />
              <span className='truncate'>
                {row.view.owner} / <b className='font-semibold'>{row.view.name}</b>
              </span>
            </A>
            <p className='my-3 text-sm'>{row.view.description}</p>
            <Facts row={row} />
            <div className='mt-3 grid [&>button]:h-10'>
              <StarButton fullName={row.view.fullName} size='md' />
            </div>
          </article>
        ))}
      </div>
    </>
  );
}

export function AppProfile(): React.JSX.Element | null {
  const { navigate } = usePage();
  const account = useMe();
  const { stars, following } = github.use((s) => ({
    stars: s.stars,
    following: s.following,
    repos: s.repos
  }));
  if (!account) return null;
  const repos = myRepos(account);
  const about = (account.data?.about ?? {}) as About;
  const popular = ownRows(repos.filter((repo) => !repo.private))
    .sort((a, b) => b.view.stars - a.view.stars)
    .slice(0, 6);
  const line = (icon: IconName, text?: string): React.JSX.Element | false =>
    !!text && (
      <p className='flex items-center gap-2 py-1 text-base'>
        <Icon name={icon} className='text-(--c-fg2)' /> {text}
      </p>
    );
  return (
    <>
      <Bar>
        <Blue icon='gear' label='Settings' onClick={() => navigate('/settings/profile')} />
      </Bar>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='px-4 pb-4'>
          <div className='flex items-center gap-4'>
            <Face person={asPerson(account)} size={64} />
            <div className='min-w-0'>
              <p className='truncate text-2xl font-bold'>{account.displayName}</p>
              <p className='text-base text-(--c-fg2)'>{account.username}</p>
            </div>
          </div>
          <p className='my-3 text-base'>{about.bio}</p>
          {line('organization', about.company)}
          {line('location', about.location)}
          {line('link', about.website)}
          {line('mail', account.email)}
          <p className='flex items-center gap-2 py-1 text-base'>
            <Icon name='person' className='text-(--c-fg2)' />{' '}
            <b className='font-semibold'>{compact(followersNow(repos))}</b> followers •{' '}
            <b className='font-semibold'>{Object.keys(following).length}</b> following
          </p>
        </div>
        <div className='h-2 bg-(--c-muted)' />
        {popular.length > 0 && (
          <section className='py-4'>
            <h2 className='mb-3 flex items-center gap-2 px-4 text-base font-semibold'>
              <Icon name='star' className='text-(--c-fg2)' /> Popular
            </h2>
            <ul className='no-scrollbar flex gap-3 overflow-x-auto px-4'>
              {popular.map((row) => (
                <li
                  key={row.view.fullName}
                  className='flex w-72 shrink-0 flex-col gap-1 rounded-md border border-(--c-line-soft) p-4'
                >
                  <span className='text-sm text-(--c-fg2)'>{row.view.owner}</span>
                  <A to={`/${row.view.fullName}`} className='truncate text-base font-semibold'>
                    {row.view.name}
                  </A>
                  <p className='line-clamp-2 min-h-10 flex-1 text-sm text-(--c-fg2)'>
                    {row.view.description}
                  </p>
                  <Facts row={row} />
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className='border-t border-(--c-line-soft) py-2'>
          <Tile
            icon='repo'
            color='#424a53'
            label='Repositories'
            to='/me?tab=repositories'
            count={repos.length}
          />
          <Tile
            icon='star'
            color='#d4a72c'
            label='Starred'
            to='/me?tab=stars'
            count={Object.keys(stars).length}
          />
          <Tile icon='graph' color='#2da44e' label='Contributions' to='/me?tab=overview' />
        </div>
        <div className='p-4'>
          <Button
            className='h-11! w-full'
            look='danger'
            onClick={() => {
              signOut(SERVICE);
              navigate('/', { replace: true });
            }}
          >
            Sign out
          </Button>
        </div>
      </div>
    </>
  );
}

/** First screen of the app without an account. */
export function AppWelcome(): React.JSX.Element {
  const { navigate } = usePage();
  return (
    <div className='flex h-full flex-col items-center bg-[#0d1117] px-6 pb-8 text-white'>
      <div className='grid flex-1 place-items-center text-center'>
        <div>
          <Icon name='mark-github' size={96} className='mx-auto' />
          <p className='mt-8 text-2xl font-semibold text-balance'>Your code, wherever you are</p>
          <p className='mt-2 text-base text-[#9198a1]'>Review, merge and answer from your phone.</p>
        </div>
      </div>
      <div className='grid w-full max-w-sm gap-3'>
        <Button look='primary' className='h-12! text-base!' onClick={() => navigate('/login')}>
          Sign in to GitHub.com
        </Button>
        <Button
          className='h-12! border-[#3d444d]! bg-[#212830]! text-base! text-white!'
          onClick={() => navigate('/signup')}
        >
          Create an account
        </Button>
        <button
          type='button'
          onClick={() => navigate('/trending')}
          className='mt-2 cursor-pointer text-sm text-[#4493f8]'
        >
          Look around without an account
        </button>
      </div>
    </div>
  );
}
