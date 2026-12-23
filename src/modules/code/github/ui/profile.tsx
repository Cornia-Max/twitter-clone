import { useMemo, useState } from 'react';
import cn from 'clsx';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { updateAccount } from '@/world/accounts';
import { clock } from '@/kernel/clock';
import { levers } from '@/world/levers';
import { compact } from './count';
import { getApi } from '../data/client';
import { loadFile, viewOwn } from '../data/source';
import { asPerson, isMe, useMe } from '../engine/account';
import { followersNow, myRepos } from '../engine/repos';
import { pathOf } from '../engine/threads';
import { allRepos, findRepo, github, threads } from '../engine/state';
import { holdOn } from '../engine/held';
import { changed, nameNow } from '../engine/changes';
import { domainOf, orgNamed } from '../engine/orgs';
import { A, usePage } from './context';
import { ContributionGraph, useContributions } from './contributions';
import { Icon } from './icon';
import { areaClass, Blank, Button, Counter, Field, Face, inputClass, Loading, Offline } from './kit';
import { NotFound } from './not-found';
import { ownRows, PinnedCard, RepoItem, rowOfApiRepo, rowsByName } from './repo-card';
import { useAsync } from './use';
import type { ReactNode } from 'react';
import type { ApiProfile, ApiRepo } from '../data/api';
import type { Person } from '../engine/types';
import type { IconName } from './icon';
import type { RepoRow } from './repo-card';

export interface About {
  bio?: string;
  company?: string;
  location?: string;
  website?: string;
}
type Tab = 'overview' | 'repositories' | 'stars';

function Layout({
  person,
  tab,
  about,
  followers,
  following,
  action,
  repos,
  stars,
  children,
  since
}: {
  person: Person;
  tab: Tab;
  about: About;
  followers?: number;
  following?: number;
  action?: ReactNode;
  repos?: number;
  stars?: number;
  since?: string;
  children: ReactNode;
}): React.JSX.Element {
  const tabs: { id: Tab; icon: IconName; label: string; count?: number }[] = [
    { id: 'overview', icon: 'book', label: 'Overview' },
    { id: 'repositories', icon: 'repo', label: 'Repositories', count: repos },
    { id: 'stars', icon: 'star', label: 'Stars', count: stars }
  ];
  const line = (icon: IconName, content: ReactNode): React.JSX.Element | false =>
    !!content && (
      <p className='flex items-center gap-2 pt-1 text-sm'>
        <Icon name={icon} className='text-(--c-fg2)' /> <span className='min-w-0 truncate'>{content}</span>
      </p>
    );
  const nav = (
    <nav aria-label='User profile' className='no-scrollbar flex gap-2 overflow-x-auto'>
      {tabs.map(({ id, icon, label, count }) => (
        <A
          key={id}
          to={`/${person.login}${id === 'overview' ? '' : `?tab=${id}`}`}
          aria-current={id === tab ? 'page' : undefined}
          className={cn(
            'relative flex h-12 shrink-0 items-center text-sm',
            id === tab &&
              'font-semibold after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-(--c-tab)'
          )}
        >
          <span className='flex h-8 items-center gap-2 rounded-md px-2 hover:bg-(--c-hover)'>
            <Icon name={icon} className='text-(--c-fg2)' /> {label}{' '}
            {!!count && <Counter>{compact(count)}</Counter>}
          </span>
        </A>
      ))}
    </nav>
  );
  return (
    <div>
      <div className='hidden border-b border-(--c-line) @3xl:block'>
        <div className='mx-auto max-w-[1280px] px-8 pt-6 pl-[352px]'>{nav}</div>
      </div>
      <div className='mx-auto flex max-w-[1280px] flex-col gap-6 px-4 py-4 @3xl:flex-row @3xl:px-8'>
        <aside className='shrink-0 @3xl:w-[296px]'>
          <div className='flex items-center gap-4 @3xl:-mt-14 @3xl:block'>
            <span className='hidden @3xl:block'>
              <Face person={person} size={296} />
            </span>
            <span className='@3xl:hidden'>
              <Face person={person} size={80} />
            </span>
            <h1 className='min-w-0 @3xl:py-4'>
              <span className='block truncate text-2xl leading-[30px] font-semibold'>
                {person.name ?? person.login}
              </span>
              <span className='flex items-center gap-1.5 text-xl font-light text-(--c-fg2)'>
                <span className='truncate'>{person.login}</span> <SimMark provenance={person.provenance} />
              </span>
            </h1>
          </div>
          {about.bio && <p className='mt-4 text-base @3xl:mt-0 @3xl:mb-4'>{about.bio}</p>}
          <div className='my-4 @3xl:mt-0'>{action}</div>
          {(followers !== undefined || following !== undefined) && (
            <p className='mb-3 flex items-center gap-1 text-sm text-(--c-fg2)'>
              <Icon name='people' /> <b className='font-semibold text-(--c-fg)'>{compact(followers ?? 0)}</b>{' '}
              {followers === 1 ? 'follower' : 'followers'} ·{' '}
              <b className='font-semibold text-(--c-fg)'>{compact(following ?? 0)}</b> following
            </p>
          )}
          {line('organization', about.company)}
          {line('location', about.location)}
          {line(
            'link',
            about.website && (
              <A
                to={/^https?:/.test(about.website) ? about.website : `https://${about.website}`}
                className='hover:text-(--c-link) hover:underline'
              >
                {about.website.replace(/^https?:\/\//, '')}
              </A>
            )
          )}
          {line('clock', since)}
        </aside>
        <div className='min-w-0 flex-1'>
          <div className='mb-4 border-b border-(--c-line) @3xl:hidden'>{nav}</div>
          {children}
        </div>
      </div>
    </div>
  );
}

function RepoList({ rows, empty }: { rows: RepoRow[]; empty: ReactNode }): React.JSX.Element {
  const [text, setText] = useState('');
  const [sort, setSort] = useState<'updated' | 'name' | 'stars'>('updated');
  const shown = useMemo(() => {
    const by = {
      updated: (a: RepoRow, b: RepoRow) => b.view.pushedAt - a.view.pushedAt,
      name: (a: RepoRow, b: RepoRow) => a.view.name.localeCompare(b.view.name),
      stars: (a: RepoRow, b: RepoRow) => b.view.stars - a.view.stars
    }[sort];
    return rows
      .filter(({ view }) => view.fullName.toLowerCase().includes(text.trim().toLowerCase()))
      .sort(by);
  }, [rows, text, sort]);
  if (!rows.length) return <>{empty}</>;
  return (
    <>
      <div className='flex gap-2 border-b border-(--c-line-soft) pb-4'>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Find a repository…'
          aria-label='Find a repository'
          className={inputClass}
        />
        <select
          aria-label='Sort'
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          className={cn(inputClass, 'w-40!')}
        >
          <option value='updated'>Last updated</option>
          <option value='name'>Name</option>
          <option value='stars'>Stars</option>
        </select>
      </div>
      <ul>
        {shown.map((row) => (
          <RepoItem key={row.view.fullName} row={row} />
        ))}
      </ul>
      {!shown.length && <p className='py-10 text-center text-(--c-fg2)'>No repository matches “{text}”.</p>}
    </>
  );
}

const Pins = ({
  title,
  rows,
  owner
}: {
  title: string;
  rows: RepoRow[];
  owner: string;
}): React.JSX.Element => (
  <section className='mb-8'>
    <h2 className='mb-2 text-base'>{title}</h2>
    <ul className='grid gap-4 @4xl:grid-cols-2'>
      {rows.map((row) => (
        <PinnedCard key={row.view.fullName} row={row} owner={owner} />
      ))}
    </ul>
  </section>
);

function EditProfile({ onClose }: { onClose: () => void }): React.JSX.Element | null {
  const account = useMe();
  const old = (account?.data?.about ?? {}) as About;
  const [name, setName] = useState(account?.displayName ?? '');
  const [about, setAbout] = useState<About>(old);
  if (!account) return null;
  const field = (key: keyof About, label: string): React.JSX.Element => (
    <Field
      label={label}
      value={about[key] ?? ''}
      onChange={(e) => setAbout({ ...about, [key]: e.target.value })}
    />
  );
  return (
    <form
      className='grid gap-3'
      onSubmit={(e) => {
        e.preventDefault();
        updateAccount(account.id, {
          displayName: name.trim() || account.username,
          data: { ...account.data, about }
        });
        onClose();
      }}
    >
      <Field label='Name' value={name} onChange={(e) => setName(e.target.value)} />
      <Field label='Bio'>
        {(id) => (
          <textarea
            id={id}
            rows={3}
            maxLength={160}
            value={about.bio ?? ''}
            placeholder='Add a bio'
            onChange={(e) => setAbout({ ...about, bio: e.target.value })}
            className={areaClass}
          />
        )}
      </Field>
      {field('company', 'Company')}
      {field('location', 'Location')}
      {field('website', 'Website')}
      <div className='flex gap-2'>
        <Button type='submit' look='primary' size='sm'>
          Save
        </Button>
        <Button size='sm' onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function MyProfile({ tab }: { tab: Tab }): React.JSX.Element | null {
  const account = useMe();
  const { navigate } = usePage();
  const [editing, setEditing] = useState(false);
  const state = github.use((s) => ({ repos: s.repos, stars: s.stars, following: s.following }));
  threads.use((s) => ({ byId: s.byId }));
  const contributions = useContributions();
  const starred = useAsync(
    () => rowsByName(Object.keys(state.stars).reverse()),
    [state.stars, tab === 'stars'],
    'stars'
  ).data;
  const readme = useAsync(
    async () => {
      const own = account && findRepo(`${account.username}/${account.username}`);
      const file = own && !own.private ? await loadFile(viewOwn(own), own.defaultBranch, 'README.md') : null;
      return file?.state === 'ok' ? file.data.text : null;
    },
    [state.repos],
    account?.id
  ).data;
  if (!account) return null;
  const repos = myRepos(account).sort((a, b) => b.pushedAt - a.pushedAt);
  const rows = ownRows(repos);
  const about = (account.data?.about ?? {}) as About;
  const top = [...rows]
    .filter(({ view }) => !view.private)
    .sort((a, b) => b.view.stars - a.view.stars)
    .slice(0, 6);
  return (
    <Layout
      person={asPerson(account)}
      tab={tab}
      about={editing ? {} : about}
      followers={followersNow(repos)}
      following={Object.keys(state.following).length}
      repos={rows.length}
      stars={Object.keys(state.stars).length}
      action={
        editing ? (
          <EditProfile onClose={() => setEditing(false)} />
        ) : (
          <Button className='w-full' onClick={() => setEditing(true)}>
            Edit profile
          </Button>
        )
      }
    >
      {tab === 'repositories' ? (
        <>
          <div className='mb-4 flex justify-end'>
            <Button look='primary' icon='repo' onClick={() => navigate('/new')}>
              New
            </Button>
          </div>
          <RepoList rows={rows} empty={<Blank icon='repo' title='You don’t have any repositories yet' />} />
        </>
      ) : tab === 'stars' ? (
        !starred ? (
          <Loading />
        ) : (
          <>
            <RepoList
              rows={starred}
              empty={
                <Blank icon='star' title='You haven’t starred any repositories yet'>
                  Star the ones you want to find again.
                </Blank>
              }
            />
            {starred.length < Object.keys(state.stars).length && (
              <p className='py-4 text-sm text-(--c-fg2)'>
                {Object.keys(state.stars).length - starred.length} of your stars cannot be read from GitHub
                right now.
              </p>
            )}
          </>
        )
      ) : (
        <>
          {readme && (
            <div className='mb-6 rounded-md border border-(--c-line) p-6'>
              <p className='mb-4 font-mono text-xs text-(--c-fg2)'>{account.username} / README.md</p>
              <Markdown text={readme} />
            </div>
          )}
          {top.length > 0 && <Pins title='Popular repositories' rows={top} owner={account.username} />}
          {contributions && (
            <ContributionGraph list={contributions} since={account.createdAt ?? clock.now()} />
          )}
        </>
      )}
    </Layout>
  );
}

/** Somebody of this world: the developer who starred, forked or wrote. */
function findPerson(login: string): Person | null {
  const wanted = login.toLowerCase();
  for (const repo of allRepos())
    for (const { person } of [...repo.stargazers, ...repo.forkedBy])
      if (person.login.toLowerCase() === wanted) return person;
  for (const { events } of Object.values(threads.get().byId))
    for (const { author } of events)
      if (author.login.toLowerCase() === wanted && author.provenance !== 'mirrored') return author;
  return null;
}

function Simulated({ person, tab }: { person: Person; tab: Tab }): React.JSX.Element {
  const { following } = github.use((s) => ({ following: s.following, repos: s.repos }));
  const theirs = allRepos().filter((repo) => repo.owner.toLowerCase() === person.login.toLowerCase());
  const liked = allRepos().filter(
    (repo) => !repo.private && repo.stargazers.some((s) => s.person.login === person.login)
  );
  const said = Object.values(threads.get().byId).filter(({ events }) =>
    events.some(({ author }) => author.login === person.login)
  );
  const on = person.login in following;
  return (
    <Layout
      person={person}
      tab={tab}
      about={{}}
      repos={theirs.length}
      stars={liked.length}
      action={<FollowButton login={person.login} on={on} />}
    >
      {tab === 'stars' ? (
        <RepoList
          rows={ownRows(liked)}
          empty={<Blank icon='star' title={`${person.login} has no public stars`} />}
        />
      ) : tab === 'repositories' ? (
        <RepoList
          rows={ownRows(theirs)}
          empty={<Blank icon='repo' title={`${person.login} doesn’t have any public repositories yet.`} />}
        />
      ) : (
        <>
          {liked.length > 0 && (
            <Pins title='Recently starred' rows={ownRows(liked.slice(0, 6))} owner={person.login} />
          )}
          <h2 className='mb-2 text-base'>Conversations</h2>
          {said.length ? (
            <ul className='rounded-md border border-(--c-line) text-sm'>
              {said.map((thread) => (
                <li key={thread.id} className='border-t border-(--c-line-soft) px-4 py-3 first:border-t-0'>
                  <A to={pathOf(thread)} className='font-semibold hover:text-(--c-link) hover:underline'>
                    {thread.title}
                  </A>{' '}
                  <span className='text-(--c-fg2)'>#{thread.num}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className='text-sm text-(--c-fg2)'>Nothing public yet.</p>
          )}
        </>
      )}
    </Layout>
  );
}

function FollowButton({ login, on }: { login: string; on: boolean }): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  return (
    <Button
      className='w-full'
      onClick={() => {
        if (!account) return navigate('/login');
        github.set((s) => {
          if (on) delete s.following[login];
          else s.following[login] = clock.now();
        });
      }}
    >
      {on ? 'Unfollow' : 'Follow'}
    </Button>
  );
}

function RealProfile({ login, tab }: { login: string; tab: Tab }): React.JSX.Element {
  const { following } = github.use((s) => ({ following: s.following, repos: s.repos }));
  const profile = useAsync(() => getApi<ApiProfile>(`/users/${login}`), [login], login);
  const list = useAsync(
    () => getApi<ApiRepo[]>(`/users/${login}/repos?per_page=100&sort=pushed`),
    [login],
    login
  ).data?.data;
  if (!profile.data) return <Loading />;
  const { data, status } = profile.data;
  if (!data)
    return status === 404 ? (
      <NotFound />
    ) : domainOf(login) ? (
      <UnreadOrg login={login} tab={tab} retry={profile.reload} />
    ) : (
      <div className='mx-auto w-full max-w-3xl p-6'>
        <Offline retry={profile.reload} what={`The profile of ${login}`} />
      </div>
    );
  // A company the player runs has opened these since: they stand first, being the newest.
  const opened = allRepos().filter(
    ({ owner, private: hidden, removal }) =>
      owner.toLowerCase() === login.toLowerCase() && !hidden && !removal
  );
  const rows = [...ownRows(opened), ...(list ?? []).map(rowOfApiRepo)];
  const top = [...rows]
    .filter(({ view }) => !view.parent)
    .sort((a, b) => b.view.stars - a.view.stars)
    .slice(0, 6);
  return (
    <Layout
      person={{
        login: data.login,
        name: data.name ?? undefined,
        avatarUrl: data.avatar_url,
        provenance: 'mirrored'
      }}
      tab={tab}
      about={{
        bio: data.bio ?? '',
        company: data.company ?? '',
        location: data.location ?? '',
        website: data.blog ?? ''
      }}
      followers={data.followers}
      following={data.following}
      repos={data.public_repos + opened.length}
      action={<FollowButton login={data.login} on={data.login in following} />}
    >
      {tab === 'repositories' ? (
        <RepoList
          rows={rows}
          empty={<Blank icon='repo' title={`${data.login} doesn’t have any public repositories yet.`} />}
        />
      ) : tab === 'stars' ? (
        <Blank icon='star' title='Stars of real people are not read' />
      ) : top.length ? (
        <Pins title='Popular repositories' rows={top} owner={data.login} />
      ) : (
        <Blank icon='repo' title='Nothing public yet' />
      )}
    </Layout>
  );
}

/** GitHub does not answer. What a company has done in this world is there all the same. */
function UnreadOrg({ login, tab, retry }: { login: string; tab: Tab; retry: () => void }): React.JSX.Element {
  const { repos, orgs } = changed.use((s) => ({ repos: s.repos, orgs: s.orgs }));
  const ofThem = (owner: string): boolean => owner.toLowerCase() === login.toLowerCase();
  const names = Object.values(repos)
    .filter((change) => ofThem(change.full.split('/')[0]) && !change.deletedAt && !change.private)
    .map(nameNow);
  const real = useAsync(() => rowsByName(names), [names.join()], login).data ?? [];
  const opened = allRepos().filter(
    ({ owner, private: hidden, removal }) => ofThem(owner) && !hidden && !removal
  );
  const rows = [...ownRows(opened), ...real];
  const org = orgs[login.toLowerCase()];
  return (
    <Layout
      person={{
        login,
        name: org?.name ?? orgNamed(login)?.name,
        avatarUrl: `https://github.com/${login}.png?size=160`,
        provenance: 'mirrored'
      }}
      tab={tab}
      about={{ bio: org?.bio, location: org?.location, website: org?.blog ?? domainOf(login) }}
    >
      {rows.length > 0 && tab !== 'stars' && (
        <div className='mb-6'>
          <RepoList rows={rows} empty={null} />
        </div>
      )}
      <Offline retry={retry} what={rows.length ? `Everything else of ${login}` : `The profile of ${login}`} />
    </Layout>
  );
}

/** GitHub has locked the organisation: the page is there, and nothing on it. */
function LockedProfile({ login }: { login: string }): React.JSX.Element {
  return (
    <div className='mx-auto w-full max-w-3xl p-6'>
      <Blank icon='no-entry' title={`The ${login} organization has been flagged.`}>
        <p>
          Because of that, its profile and repositories are hidden from the public. If you are an owner of
          this organization and believe this is a mistake, contact support.
        </p>
        <p className='mt-4'>
          GitHub: “{holdOn(login)?.said}” <SimMark provenance='simulated' />
        </p>
      </Blank>
    </div>
  );
}

export function ProfilePage({ login, tab: given }: { login: string; tab: string | null }): React.JSX.Element {
  const account = useMe();
  const tab: Tab = given === 'repositories' || given === 'stars' ? given : 'overview';
  levers.use((s) => s.holds);
  if (isMe(login, account)) return <MyProfile tab={tab} />;
  if (holdOn(login)) return <LockedProfile login={login} />;
  // An organisation that has written here is still the real one with its real repositories.
  const person = domainOf(login) ? undefined : findPerson(login);
  if (person) return <Simulated person={person} tab={tab} />;
  return <RealProfile login={login} tab={tab} />;
}
