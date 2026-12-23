import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { actorOfDomain } from '@/world/desks';
import { findOrg } from '@/world/orgs';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { useTextOf } from './repo/text';
import { useHub } from '../data/client';
import { colleagues, domainOf, isPro, owns, useMe } from '../engine/me';
import { canSee, ownerAvatar } from '../engine/repos';
import { splitCard } from '../engine/card';
import { hub, liveRepos, repos } from '../engine/state';
import {
  A,
  btn,
  Empty,
  Face,
  Icon,
  link,
  mono,
  Offline,
  SearchInput,
  SortMenu,
  Tag,
  useFollow,
  useNav,
  Waiting,
  wrap
} from './kit';
import { fromDataset, fromModel, fromRecord, fromSpace, RepoCard, SpaceCard } from './cards';
import { CollectionCard } from './collections';
import { Articles, OrgTools, Pinned } from './org';
import { changed } from '../engine/changes';
import { Activity } from './activity';
import { NotFound } from './frame';
import { holdOn } from '../engine/held';
import { levers } from '@/world/levers';
import { Locked } from './locked';
import type { OrgMember } from '../engine/types';
import type { RepoType } from '@/contracts/hub';
import type { Collection, DatasetsPage, ModelsPage, Overview, SpacesPage } from '../data/api';
import type { Listed } from './cards';
import type { IconName } from '../data/icons';

export const toggleFollow = (name: string): void =>
  hub.set((s) => {
    const key = name.toLowerCase();
    if (s.follows[key]) delete s.follows[key];
    else s.follows[key] = clock.now();
  });

/** Opens in the player's own browser, outside of this world. */
const viewOriginal = (url: string): void => void window.open(url, '_blank', 'noopener,noreferrer');

const h3 = 'mb-3 flex items-center text-lg font-semibold';

interface Social {
  bio?: string;
  website?: string;
  github?: string;
  x?: string;
  linkedin?: string;
}

export function Profile({ name, section }: { name: string; section?: string }): React.JSX.Element {
  const me = useMe();
  const state = hub.use();
  repos.use();
  const changes = changed.use();
  const mine = me?.username.toLowerCase() === name.toLowerCase();
  const myOrg = state.orgs[name.toLowerCase()];
  const own = liveRepos().filter((repo) => repo.owner.toLowerCase() === name.toLowerCase() && canSee(repo));
  const colleague = mine || myOrg ? undefined : colleagues.get().byName[name.toLowerCase()];
  const here = mine || !!myOrg || !!colleague;
  const org = useHub<Overview>(here ? null : `/api/organizations/${name}/overview`);
  const user = useHub<Overview>(here || org.data || org.loading ? null : `/api/users/${name}/overview`);
  // The Hub is silent. That the organisation is there, and what was changed on its page here, is known all the same.
  const domain = domainOf(name);
  const unread: Overview | undefined =
    !here && !org.data && !user.data && !org.loading && org.failed && domain
      ? { name, fullname: findOrg(domain)?.name, avatarUrl: actorOfDomain(domain)?.avatarUrl }
      : undefined;
  const about = org.data ?? unread;
  const person = about ?? user.data;
  // Somebody who only exists in this world.
  const invented = !here && !person ? own.find((repo) => repo.by === 'fictional') : undefined;
  const isOrg = !!myOrg || !!about;

  levers.use((s) => s.holds);
  if (!here && holdOn(name)) return <Locked namespace={name} what={`the ${name} organization`} />;
  if (!here && !person && !invented) {
    if (org.loading || user.loading) return <Waiting rows={6} className={cn(wrap, 'flex-1 pt-12')} />;
    if (org.failed || user.failed)
      return <Offline reload={org.failed ? org.reload : user.reload} what='this profile' />;
    return <NotFound />;
  }
  // What was changed at the page of a real organisation in this world.
  const { pinned = [], ...ours } = changes.orgs[name.toLowerCase()] ?? {};
  const social: Social = { ...state.profile[name.toLowerCase()], ...ours };
  const view = {
    name:
      myOrg?.name ??
      colleague?.username ??
      (mine ? (me?.username ?? name) : (person?.name ?? person?.user ?? name)),
    fullName: myOrg?.fullName ?? (mine ? me?.displayName : person?.fullname) ?? name,
    avatarUrl:
      myOrg?.avatarUrl ??
      colleague?.avatarUrl ??
      (mine ? me?.avatarUrl : person?.avatarUrl) ??
      (invented && ownerAvatar(invented)),
    provenance:
      here && !colleague
        ? ('player' as const)
        : invented || colleague
          ? ('fictional' as const)
          : ('mirrored' as const),
    pro: mine ? isPro(state) : !!person?.isPro,
    kind: myOrg?.kind ?? (about ? '' : undefined),
    bio: social.bio ?? myOrg?.interests ?? person?.details,
    social: { ...social, website: social.website ?? myOrg?.website }
  };
  const lists =
    section === 'activity' ? (
      <Activity
        name={view.name}
        own={own}
        real={about ? 'org' : user.data ? 'user' : undefined}
        mine={mine}
        all
      />
    ) : (
      <Lists name={view.name} own={own} real={!!person} counts={person ?? {}} section={section} />
    );

  if (isOrg)
    return (
      <main className='flex-1'>
        <header className='bg-linear-to-t from-gray-50 to-white pt-4 @3xl:pt-10 dark:from-gray-900/60 dark:to-[#0b0f19]'>
          <div
            className={cn(wrap, 'relative flex flex-col justify-between gap-3 pb-6 @3xl:pb-10 @5xl:flex-row')}
          >
            <div className='items-center @3xl:flex'>
              <Face src={view.avatarUrl} name={view.name} org size={80} className='mr-4 @max-3xl:mb-2' />
              <div>
                <h1 className='mb-1.5 flex flex-wrap items-center gap-3 text-2xl font-bold'>
                  {view.fullName}
                  {person?.plan && (
                    <span className='-skew-x-12 rounded-lg bg-linear-to-br from-gray-800 to-gray-900 px-2 py-1 text-sm leading-none font-semibold text-white dark:from-gray-50 dark:to-gray-200 dark:text-gray-800'>
                      {person.plan === 'team' ? 'Team' : 'Enterprise'}
                    </span>
                  )}
                  {myOrg?.verified && (
                    <span
                      className='flex items-center gap-1 rounded-lg border border-green-600/40 px-1.5 py-0.5 text-sm font-normal text-green-700 dark:text-green-400'
                      title={`Verified through ${myOrg.verified.domain}`}
                    >
                      <Icon name='verified' />
                      Verified
                    </span>
                  )}
                  {view.kind && (
                    <span className='rounded-lg bg-gray-100 px-1.5 text-sm font-normal text-gray-600 dark:bg-gray-900 dark:text-gray-300'>
                      {view.kind}
                    </span>
                  )}
                </h1>
                <Socials social={view.social} name={name} org />
                {!!about && changes.orgs[name.toLowerCase()] && (
                  <p className='mt-1 text-xs text-gray-500'>
                    A real page that was changed in this world ·{' '}
                    <button
                      type='button'
                      className='cursor-pointer underline'
                      onClick={() => viewOriginal(`https://huggingface.co/${view.name}`)}
                    >
                      View original on Hugging Face
                    </button>
                  </p>
                )}
              </div>
            </div>
            <div className='flex items-center gap-2 self-start @5xl:self-end'>
              {owns(view.name) ? (
                <>
                  {!!about && <OrgTools name={view.name} overview={about} />}
                  <A to='/new' className={cn(btn, 'text-sm')}>
                    <Icon name='new' className='mr-1.5 text-xs' />
                    New
                  </A>
                </>
              ) : (
                <Follow name={view.name} count={person?.numFollowers} />
              )}
            </div>
          </div>
        </header>
        <div className={cn(wrap, 'grid gap-6 pt-8 pb-16 @3xl:grid-cols-10')}>
          <aside className='min-w-0 @3xl:col-span-4 @3xl:pr-6 @5xl:col-span-3'>
            <Interests text={view.bio} />
            <Activity name={view.name} own={own} real={about ? 'org' : undefined} />
            <Members
              name={view.name}
              real={!!about}
              count={person?.numUsers}
              me={myOrg ? me?.username : undefined}
              avatar={me?.avatarUrl}
              others={myOrg?.members}
            />
          </aside>
          <div className='min-w-0 @3xl:col-span-6 @5xl:col-span-7'>
            {!section && <OrgCard name={view.name} mine={!!myOrg || owns(view.name)} />}
            {!section && <Pinned keys={pinned} />}
            {!section && <Articles owner={view.name} />}
            {lists}
          </div>
        </div>
        {unread && <Offline reload={org.reload} what='the rest of this page' />}
      </main>
    );

  return (
    <main className={cn(wrap, 'grid flex-1 content-start gap-6 @3xl:grid-cols-12')}>
      <aside className='min-w-0 pt-8 @3xl:col-span-5 @3xl:border-r @3xl:border-gray-100 @3xl:bg-linear-to-l @3xl:from-gray-50 @3xl:to-white @3xl:pr-6 @5xl:col-span-4 @7xl:col-span-3 @3xl:dark:border-gray-800/70 @3xl:dark:from-gray-900/40 @3xl:dark:to-[#0b0f19]'>
        <span
          className={cn(
            'mb-6 inline-block rounded-full p-[3px]',
            view.pro && 'bg-linear-to-br from-pink-300 via-green-400 to-yellow-300'
          )}
        >
          <Face
            src={view.avatarUrl}
            name={view.name}
            size={160}
            className='border-[3px] border-white bg-white dark:border-gray-950 dark:bg-gray-950'
          />
        </span>
        <h1 className='mb-1 flex items-center gap-2 text-2xl leading-none font-bold'>
          {view.fullName}
          {view.pro && (
            <span className='-skew-x-12 rounded-lg border border-gray-200 bg-linear-to-br from-pink-300 via-green-200 to-yellow-200 px-2 py-0.5 text-sm font-bold text-black'>
              PRO
            </span>
          )}
        </h1>
        <p className='mb-4 flex items-center gap-1.5'>
          <span className={cn(mono, 'rounded-sm bg-gray-200 px-1 text-sm dark:bg-gray-800')}>
            {view.name}
          </span>
          {(person?.orgs ?? []).slice(0, 5).map((entry) => (
            <A key={entry.name} to={`/${entry.name}`} title={entry.fullname}>
              <Face src={entry.avatarUrl} name={entry.name} org size={20} />
            </A>
          ))}
        </p>
        {(invented ?? colleague) && <SimMark provenance='fictional' verbose className='mb-4' />}
        {person && (
          <p className='mb-4 flex gap-1 text-sm text-gray-500'>
            {(
              [
                ['community', person.numDiscussions, ''],
                ['upvote', person.numUpvotes, 'text-orange-500'],
                ['heart-red', person.numLikes, 'text-red-500']
              ] as [IconName, number | undefined, string][]
            ).map(
              ([icon, count, look]) =>
                count !== undefined && (
                  <span
                    key={icon}
                    className='flex items-center gap-1.5 rounded-full border border-gray-200 py-px pr-2.5 pl-2 dark:border-gray-800'
                  >
                    <Icon name={icon} className={cn('size-3', look)} />
                    {count}
                  </span>
                )
            )}
          </p>
        )}
        <div className='mt-3 mb-4'>
          {mine ? (
            <A to='/settings/profile' className={cn(btn, 'h-[38px] w-40 rounded-full')}>
              Edit profile
            </A>
          ) : (
            <Follow name={view.name} big />
          )}
        </div>
        <p className='mb-8 text-gray-500'>
          {(person?.numFollowers ?? 0).toLocaleString('en-US')} followers{' '}
          <span className='text-gray-400'>·</span>{' '}
          {(mine ? Object.keys(state.follows).length : (person?.numFollowing ?? 0)).toLocaleString('en-US')}{' '}
          following
        </p>
        <div className='mb-8'>
          <Socials social={view.social} name={name} />
        </div>
        <Interests text={view.bio} />
        {section !== 'activity' && (
          <Activity name={view.name} own={own} real={user.data ? 'user' : undefined} mine={mine} />
        )}
        {mine && Object.values(state.orgs).length > 0 && (
          <>
            <h3 className={h3}>
              <Icon name='orgs' className='mr-2 text-gray-500' />
              Organizations
            </h3>
            <p className='flex flex-wrap gap-2 pb-8'>
              {Object.values(state.orgs).map((entry) => (
                <A key={entry.name} to={`/${entry.name}`} title={entry.fullName}>
                  <Face src={entry.avatarUrl} name={entry.name} org size={44} />
                </A>
              ))}
            </p>
          </>
        )}
      </aside>
      <div className='min-w-0 pt-8 pb-16 @3xl:col-span-7 @5xl:col-span-8 @7xl:col-span-9'>{lists}</div>
    </main>
  );
}

function Socials({ social, name, org }: { social: Social; name: string; org?: boolean }): React.JSX.Element {
  const { data } = useHub<{
    socialHandles?: { twitter?: string; github?: string; linkedin?: string; website?: string };
  }>(`/api/${org ? 'organizations' : 'users'}/${name}/socials`);
  const real = data?.socialHandles ?? {};
  const follow = useFollow();
  const rows: [IconName, string | undefined, (value: string) => string][] = [
    ['home-url', social.website ?? real.website, (url) => (/^https?:/.test(url) ? url : `https://${url}`)],
    ['x', social.x ?? real.twitter, (value) => `https://x.com/${value}`],
    ['github', social.github ?? real.github, (value) => `https://github.com/${value}`],
    [
      'linkedin',
      social.linkedin ?? real.linkedin,
      (value) =>
        `https://www.linkedin.com/${value.includes('/') ? value.replace(/^\//, '') : `${org ? 'company' : 'in'}/${value}`}`
    ]
  ];
  return (
    <p className='flex flex-wrap gap-x-3 gap-y-0.5 text-gray-600 dark:text-gray-400'>
      {rows.map(
        ([icon, value, url]) =>
          value && (
            <button
              key={icon}
              type='button'
              onClick={() => follow(url(value))}
              className='flex cursor-pointer items-center truncate hover:underline'
            >
              <Icon name={icon} className='mr-1.5 text-gray-500' />
              {value}
            </button>
          )
      )}
    </p>
  );
}

const Interests = ({ text }: { text?: string }): React.JSX.Element => (
  <>
    <h3 className={h3}>
      <Icon name='interests' className='mr-2 text-gray-500' />
      AI &amp; ML interests
    </h3>
    <p className='mb-9 break-words text-gray-700 dark:text-gray-400'>{text || 'None defined yet.'}</p>
  </>
);

function Follow({ name, count, big }: { name: string; count?: number; big?: boolean }): React.JSX.Element {
  const me = useMe();
  const { navigate } = useNav();
  const on = !!hub.use((s) => ({ at: s.follows[name.toLowerCase()] })).at;
  return (
    <button
      type='button'
      aria-pressed={on}
      onClick={() => (me ? toggleFollow(name) : navigate(`/login?next=/${name}`))}
      className={cn(
        'flex cursor-pointer items-center justify-center rounded-full border-[1.5px]',
        big ? 'h-[38px] w-40 text-lg' : 'h-[30px] pr-1.5 pl-2.5 text-sm',
        on
          ? 'border-gray-200 bg-white text-black dark:border-gray-700 dark:bg-transparent dark:text-white'
          : 'border-transparent bg-black text-white dark:bg-white dark:text-black'
      )}
    >
      {on ? 'Following' : 'Follow'}
      {!big && count !== undefined && (
        <span className='ml-1.5 rounded-full bg-gray-700 px-2 text-xs leading-normal text-white dark:bg-gray-200 dark:text-black'>
          {(count + (on ? 1 : 0)).toLocaleString('en-US')}
        </span>
      )}
    </button>
  );
}

function Members({
  name,
  real,
  count,
  me,
  avatar,
  others = []
}: {
  name: string;
  real: boolean;
  count?: number;
  me?: string;
  avatar?: string;
  others?: OrgMember[];
}): React.JSX.Element {
  const { data } = useHub<{ user: string; fullname?: string; avatarUrl?: string }[]>(
    real ? `/api/organizations/${name}/members?limit=30` : null
  );
  const people = me
    ? [
        { user: me, avatarUrl: avatar },
        ...others.map((member) => ({ user: member.name, avatarUrl: member.avatarUrl }))
      ]
    : (data ?? []);
  return (
    <>
      <h3 className={h3}>
        <Icon name='orgs' className='mr-2 text-gray-500' />
        Team members
        <span className='ml-3 font-normal text-gray-400'>
          {me ? people.length : (count ?? people.length)}
        </span>
        {(me ?? (real && owns(name))) && (
          <A to={`/organizations/${name}/members`} className={cn(btn, 'ml-auto h-10 text-sm font-normal')}>
            Manage
          </A>
        )}
      </h3>
      <p className='mb-6 flex flex-wrap'>
        {people.slice(0, 30).map((person) => (
          <A key={person.user} to={`/${person.user}`} title={person.user} className='-mr-2'>
            <Face
              src={person.avatarUrl}
              name={person.user}
              size={44}
              className='border-2 border-white dark:border-gray-950'
            />
          </A>
        ))}
      </p>
    </>
  );
}

/** An organisation introduces itself with the README of its Space called README. */
function OrgCard({ name, mine }: { name: string; mine: boolean }): React.JSX.Element | null {
  const { text } = useTextOf('space', `${name}/README`, 'README.md');
  const follow = useFollow();
  const body = text ? splitCard(text).body.trim() : '';
  if (!body && !mine) return null;
  return (
    <section className='relative mb-12 rounded-xl border border-gray-200 px-5 pt-4 pb-5 dark:border-gray-800'>
      <h3 className={h3}>
        <Icon name='org-card' className='mr-2 text-gray-500' />
        Organization Card
        {mine && body && (
          <A
            to={`/spaces/${name}/README/edit/main/README.md`}
            className={cn(btn, 'ml-auto h-8 text-sm font-normal')}
          >
            Edit
          </A>
        )}
      </h3>
      {body ? (
        <Markdown text={body} onLink={(url) => (follow(url), true)} />
      ) : (
        <p className='text-gray-500'>
          Introduce your organization: create a Space named{' '}
          <A to='/new-space' className={cn(link, mono, 'text-sm')}>{`${name}/README`}</A> and its README is
          shown here.
        </p>
      )}
    </section>
  );
}

const SECTIONS: { type: RepoType; path: string; label: string; icon: IconName }[] = [
  { type: 'space', path: 'spaces', label: 'spaces', icon: 'spaces' },
  { type: 'model', path: 'models', label: 'models', icon: 'models' },
  { type: 'dataset', path: 'datasets', label: 'datasets', icon: 'datasets' }
];

function Lists({
  name,
  own,
  real,
  counts,
  section
}: {
  name: string;
  own: ReturnType<typeof liveRepos>;
  real: boolean;
  counts: Overview;
  section?: string;
}): React.JSX.Element {
  const collections = useHub<Collection[]>(
    real && (!section || section === 'collections')
      ? `/api/collections?owner=${name}&limit=${section ? 40 : 4}&sort=lastModified`
      : null
  );
  const now = clock.now();
  const shown = SECTIONS.filter(({ path }) => !section || section === path);
  const total = { space: counts.numSpaces, model: counts.numModels, dataset: counts.numDatasets };
  return (
    <>
      {section && (
        <p className='mb-6'>
          <Tag to={`/${name}`} icon='arrow'>{`Back to ${name}`}</Tag>
        </p>
      )}
      {!!collections.data?.length && (
        <section className='mb-12'>
          <h3 className='mb-4 flex items-center text-lg font-semibold'>
            <Icon name='collections' className='mr-2 text-gray-400' />
            <A to={`/${name}/collections`} className='hover:underline'>
              Collections
            </A>
          </h3>
          <div className='grid gap-4 @5xl:grid-cols-2'>
            {collections.data.map((item) => (
              <CollectionCard key={item.slug} item={item} />
            ))}
          </div>
        </section>
      )}
      {shown.map((entry) => (
        <List
          key={entry.type}
          {...entry}
          name={name}
          own={own.filter((repo) => repo.type === entry.type).map((repo) => fromRecord(repo, now))}
          real={real}
          total={total[entry.type]}
          all={section === entry.path}
        />
      ))}
    </>
  );
}

function List({
  type,
  path,
  label,
  icon,
  name,
  own,
  real,
  total = 0,
  all
}: (typeof SECTIONS)[number] & {
  name: string;
  own: Listed[];
  real: boolean;
  total?: number;
  all: boolean;
}): React.JSX.Element | null {
  const [sort, setSort] = useState('modified');
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const { navigate } = useNav();
  const asked = new URLSearchParams({ author: name, sort, withCount: 'true', p: '0' });
  if (words) asked.set('search', words);
  const found = useHub<ModelsPage & DatasetsPage & SpacesPage>(
    real && (total > 0 || all) ? `/${path}-json?${asked}` : null
  );
  const { data } = found;
  const listed = [
    ...(data?.models ?? []).map(fromModel),
    ...(data?.datasets ?? []).map(fromDataset),
    ...(data?.spaces ?? []).map(fromSpace)
  ];
  const list = [...own.filter(({ id }) => id.toLowerCase().includes(words.toLowerCase())), ...listed];
  const count = total + own.length;
  return (
    <section className='mb-12'>
      <h3 className='mb-4 flex flex-wrap items-center gap-3 text-lg font-semibold'>
        <A to={`/${name}/${path}`} className='flex items-center capitalize hover:underline'>
          <Icon name={icon} className='mr-2 text-gray-400' />
          {label}
        </A>
        <span className='font-normal text-gray-400'>{count.toLocaleString('en-US')}</span>
        {count > 0 &&
          (open ? (
            <span className='w-44 font-normal'>
              <SearchInput
                autoFocus
                placeholder={`Search ${label}`}
                aria-label={`Search ${label}`}
                value={words}
                onChange={(event) => setWords(event.target.value)}
              />
            </span>
          ) : (
            <button
              type='button'
              aria-label={`Search ${label}`}
              onClick={() => setOpen(true)}
              className='flex h-[25px] w-7 cursor-pointer items-center justify-center rounded-full border border-gray-200/70 text-xs text-gray-400 dark:border-gray-800'
            >
              <Icon name='search' />
            </button>
          ))}
        {count > 0 && (
          <span className='ml-auto font-normal'>
            <SortMenu
              small
              value={sort}
              onChange={setSort}
              options={[
                { id: 'modified', label: 'Recently updated' },
                { id: 'trending', label: 'Trending' },
                { id: 'likes', label: 'Most likes' },
                ...(type === 'space' ? [] : [{ id: 'downloads', label: 'Most downloads' }])
              ]}
            />
          </span>
        )}
      </h3>
      {found.loading ? (
        <Waiting rows={3} />
      ) : found.failed && !list.length ? (
        <Offline reload={found.reload} what={`the ${label} of ${name}`} />
      ) : list.length ? (
        <div
          className={cn(
            'grid gap-4',
            type === 'space' ? '@5xl:grid-cols-2 @7xl:grid-cols-3' : '@7xl:grid-cols-2'
          )}
        >
          {list.slice(0, all ? 60 : type === 'space' ? 6 : 10).map((repo) => (
            <div key={repo.provenance + repo.id} className='@container min-w-0'>
              {type === 'space' ? <SpaceCard repo={repo} /> : <RepoCard repo={repo} />}
            </div>
          ))}
        </div>
      ) : (
        <Empty>{words ? `No ${label} match "${words}"` : 'None public yet'}</Empty>
      )}
      {!words && count > list.slice(0, all ? 60 : type === 'space' ? 6 : 10).length && (
        <p className='mt-6 flex items-center gap-2 before:h-px before:flex-1 before:bg-linear-to-l before:from-gray-200 after:h-px after:flex-1 after:bg-linear-to-r after:from-gray-200 dark:before:from-gray-800 dark:after:from-gray-800'>
          <button
            type='button'
            onClick={() => navigate(all ? `/${path}?author=${name}` : `/${name}/${path}`)}
            className='flex cursor-pointer items-center rounded-lg border border-gray-100 px-2.5 py-1 hover:shadow-xs dark:border-gray-800'
          >
            <Icon name='chevron-down' className='mr-2 text-gray-500' />
            {`View ${count.toLocaleString('en-US')} ${label}`}
          </button>
        </p>
      )}
    </section>
  );
}
