import { useState } from 'react';
import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { useHub } from '../../data/client';
import { apiOf, time } from '../../data/api';
import { adopt } from '../../engine/adopt';
import { useMe } from '../../engine/me';
import { threads } from '../../engine/state';
import {
  A,
  btn,
  Busy,
  Empty,
  Face,
  Icon,
  line,
  link,
  Notice,
  Offline,
  Pills,
  SearchInput,
  SortMenu,
  Time,
  useNav,
  Waiting,
  wrap
} from '../kit';
import { NotFound } from '../frame';
import { useChanges } from './changes';
import { Diffs } from './diff';
import { NewThread } from './new-thread';
import { Bubble, EventLine, OwnThread } from './thread';
import type { ApiDiscussionPage, ApiThread } from '../../data/api';
import type { Person } from '../../engine/types';
import type { RepoView } from './view';

interface Listed {
  num: number;
  title: string;
  pull: boolean;
  status: 'open' | 'closed' | 'merged' | 'draft';
  at: number;
  author: Person;
  comments: number;
  reactions: number;
  pinned?: boolean;
}

const SORTS = [
  { id: 'recent', label: 'Recently created' },
  { id: 'old', label: 'Oldest' },
  { id: 'comments', label: 'Most commented' },
  { id: 'reactions', label: 'Most reactions' }
];

export function CommunityPage({ repo }: { repo: RepoView }): React.JSX.Element {
  const { query } = useNav();
  const me = useMe();
  const real = useHub<ApiDiscussionPage>(repo.record ? null : `${apiOf(repo.type, repo.id)}/discussions`);
  const { byId } = threads.use();
  const [kind, setKind] = useState<'all' | 'discussion' | 'pull'>('all');
  const [title, setTitle] = useState('');
  const [closed, setClosed] = useState(false);
  const [sort, setSort] = useState('recent');
  if (repo.discussionsOff)
    return (
      <section className={cn(wrap, 'flex-1 py-10')}>
        <Empty>Discussions and pull requests are turned off in this repository.</Empty>
      </section>
    );
  const start = query.get('new');
  if (start)
    return (
      <NewThread
        key={start}
        repo={repo}
        pull={start === 'pull'}
        after={real.data?.discussions[0]?.num ?? 0}
      />
    );
  const all: Listed[] = [
    ...Object.values(byId)
      .filter((thread) => thread.key === repo.key)
      .map((thread) => ({
        num: thread.num,
        title: thread.title,
        pull: thread.pull,
        status: thread.status,
        at: thread.createdAt,
        author: thread.author,
        pinned: thread.pinned,
        comments: thread.events.filter((event) => event.kind === 'comment').length - 1,
        reactions: thread.events.reduce(
          (sum, { reactions }) => sum + Object.values(reactions ?? {}).flat().length,
          0
        )
      })),
    ...(real.data?.discussions ?? []).map((item) => ({
      num: item.num,
      title: item.title,
      pull: item.isPullRequest,
      status: item.status,
      at: time(item.createdAt),
      author: {
        name: item.author?.name ?? 'deleted',
        avatarUrl: item.author?.avatarUrl,
        provenance: 'mirrored' as const
      },
      pinned: item.pinned,
      comments: (item.numComments ?? 1) - 1,
      reactions: item.numReactionUsers ?? 0
    }))
  ];
  const isClosed = (item: Listed): boolean =>
    item.status === 'closed' || item.status === 'merged' || item.status === 'draft';
  const shown = all
    .filter(
      (item) =>
        (kind === 'all' || (kind === 'pull') === item.pull) &&
        (closed || !isClosed(item)) &&
        item.title.toLowerCase().includes(title.trim().toLowerCase())
    )
    .sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) ||
        (sort === 'old'
          ? a.at - b.at
          : sort === 'comments'
            ? b.comments - a.comments
            : sort === 'reactions'
              ? b.reactions - a.reactions
              : b.at - a.at)
    );
  const linkTo = (pull: boolean): string =>
    me
      ? `${repo.path}/discussions?new=${pull ? 'pull' : 'discussion'}`
      : `/login?next=${repo.path}/discussions`;
  return (
    <section className={cn(wrap, 'grid flex-1 grid-cols-1 gap-x-6 gap-y-6 pt-8 pb-16 @5xl:grid-cols-12')}>
      <div className='@5xl:col-span-3'>
        <div className='flex flex-wrap gap-2 @5xl:flex-col @5xl:items-start'>
          <A to={linkTo(false)} className={cn(btn, 'font-semibold')}>
            <Icon name='discussion' className='mr-2 text-blue-600' />
            New discussion
          </A>
          <A to={linkTo(true)} className={cn(btn, 'font-semibold')}>
            <Icon name='branch' className='mr-2 text-green-600' />
            New pull request
          </A>
        </div>
        <div className='mt-8 @max-5xl:hidden'>
          <h2 className='mb-3 font-semibold'>Resources</h2>
          <ul className='space-y-1.5 text-[.95rem]'>
            {[
              ['PR & discussions documentation', '/docs/hub/repositories-pull-requests-discussions'],
              ['Code of Conduct', '/code-of-conduct'],
              ['Hub documentation', '/docs/hub/index']
            ].map(([label, to]) => (
              <li key={to}>
                <A to={to} className='flex items-center hover:underline'>
                  <Icon name='attach' className='mr-2 text-sm text-gray-400' />
                  {label}
                </A>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className='min-w-0 @5xl:col-span-9'>
        <div className='mb-6 flex flex-wrap items-center gap-x-4 gap-y-3'>
          <Pills
            value={kind}
            onChange={setKind}
            options={[
              { id: 'all', label: 'All' },
              { id: 'discussion', label: 'Discussions' },
              { id: 'pull', label: 'Pull requests' }
            ]}
          />
          <span className='w-full @lg:w-[218px]'>
            <SearchInput
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder='Filter by title'
              aria-label='Filter by title'
            />
          </span>
          <label className='ml-auto flex cursor-pointer items-center gap-1.5 text-sm'>
            <input type='checkbox' checked={closed} onChange={(event) => setClosed(event.target.checked)} />
            View closed ({all.filter(isClosed).length})
          </label>
          <SortMenu small value={sort} options={SORTS} onChange={setSort} />
        </div>
        {real.loading && !all.length ? (
          <Waiting rows={5} />
        ) : real.failed && !all.length ? (
          <Offline reload={real.reload} what='this community tab' />
        ) : shown.length ? (
          <ul className='space-y-3.5'>
            {shown.map((item) => (
              <ThreadRow key={item.num} repo={repo} item={item} />
            ))}
          </ul>
        ) : (
          <Empty>
            {title || kind !== 'all' || all.length ? 'No results' : 'Be the first to start a discussion'}
          </Empty>
        )}
      </div>
    </section>
  );
}

function ThreadRow({ repo, item }: { repo: RepoView; item: Listed }): React.JSX.Element {
  const done = item.status !== 'open';
  return (
    <li className='relative flex min-h-16 items-stretch overflow-hidden rounded-lg border border-gray-100 hover:shadow-sm dark:border-gray-800'>
      <span
        className={cn(
          'flex w-12 shrink-0 items-center justify-center bg-linear-to-br to-white text-lg @lg:w-16 dark:to-[#0b0f19]',
          item.status === 'merged'
            ? 'from-indigo-50 text-indigo-600 dark:from-indigo-950/60'
            : done
              ? 'from-gray-50 text-gray-400 dark:from-gray-900'
              : item.pull
                ? 'from-green-50 text-green-600 dark:from-green-950/50'
                : 'from-blue-50 text-blue-600 dark:from-blue-950/50'
        )}
      >
        <Icon name={item.pull ? 'branch' : 'discussion'} />
      </span>
      <span className='min-w-0 flex-1 px-3 py-1.5 @lg:px-4'>
        <A
          to={`${repo.path}/discussions/${item.num}`}
          className='flex items-center font-semibold after:absolute after:inset-0'
        >
          <span className='truncate'>{item.title}</span>
          {done && (
            <span className='ml-2 shrink-0 rounded-sm bg-gray-100 px-1.5 text-xs font-normal text-gray-500 dark:bg-gray-800'>
              {item.status}
            </span>
          )}
          {item.pinned && <span className='ml-2 shrink-0 text-xs font-normal text-gray-400'>pinned</span>}
        </A>
        <span className='flex flex-wrap items-center text-sm text-gray-500'>
          #{item.num} opened&nbsp;
          <Time at={item.at} />
          &nbsp;by
          <A to={`/${item.author.name}`} className={cn(link, 'relative z-1 ml-1 inline-flex items-center')}>
            <Face src={item.author.avatarUrl} name={item.author.name} size={12} className='mr-1' />
            {item.author.name}
          </A>
          <SimMark provenance={item.author.provenance} className='ml-1' />
        </span>
      </span>
      <span className='flex items-start gap-1 p-2.5 text-sm text-gray-500'>
        {item.reactions > 0 && (
          <span className={cn('flex h-5 items-center rounded-md border px-1.5', line)}>
            <Icon name='reaction' className='mr-1 text-xs' />
            {item.reactions}
          </span>
        )}
        {item.comments > 0 && (
          <span className={cn('flex h-5 items-center rounded-md border px-1.5', line)}>
            <Icon name='comments' className='mr-1 text-xs' />
            {item.comments}
          </span>
        )}
      </span>
    </li>
  );
}

export function ThreadPage({ repo, num }: { repo: RepoView; num: number }): React.JSX.Element {
  const { byId } = threads.use();
  const own = Object.values(byId).find((thread) => thread.key === repo.key && thread.num === num);
  if (own) return <OwnThread repo={repo} thread={own} />;
  if (repo.record || !Number.isInteger(num)) return <NotFound />;
  return <RealThread repo={repo} num={num} />;
}

/** Whoever runs the repository can answer, close and merge what is on the real Hub. */
function TakeUp({ repo, num }: { repo: RepoView; num: number }): React.JSX.Element {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return (
    <Notice>
      This conversation happened on the real Hub between real people. You run this repository, so you can go
      on with it in this world: answer it, close it, pin it, hide comments or merge the change. What the
      others wrote stays as it is, and none of them will be made to answer.
      <button
        type='button'
        className={cn(btn, 'mt-3 block text-sm')}
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          void adopt(repo.key, num).then((thread) => !thread && setState('failed'));
        }}
      >
        {state === 'busy' ? 'One moment…' : 'Answer or manage'}
      </button>
      {state === 'failed' && (
        <span role='alert' className='mt-2 block text-sm text-red-600'>
          The Hub cannot be reached right now.
        </span>
      )}
    </Notice>
  );
}

function RealThread({ repo, num }: { repo: RepoView; num: number }): React.JSX.Element {
  const { query } = useNav();
  const state = useHub<ApiThread>(`${apiOf(repo.type, repo.id)}/discussions/${num}`);
  const files = query.get('tab') === 'files';
  const changes = useChanges(files ? { url: `${repo.path}/discussions/${num}/files.diff` } : null);
  const thread = state.data;
  if (state.loading) return <Waiting rows={5} className={cn(wrap, 'flex-1 pt-10')} />;
  if (!thread) return state.failed ? <Offline reload={state.reload} what='this discussion' /> : <NotFound />;
  return (
    <>
      <ThreadHeader
        repo={repo}
        num={num}
        title={thread.title}
        pull={thread.isPullRequest}
        status={thread.status}
        author={{ name: thread.author?.name ?? 'deleted', provenance: 'mirrored' }}
        at={time(thread.createdAt)}
        files={files}
      />
      <section className={cn(wrap, 'flex-1 space-y-6 pt-8 pb-16')}>
        {files ? (
          changes.files ? (
            changes.files.length ? (
              <Diffs repo={repo} files={changes.files} />
            ) : (
              <Empty>No changes left: the files are already like this.</Empty>
            )
          ) : changes.failed ? (
            <Empty>The Hub no longer serves the changes of this pull request.</Empty>
          ) : (
            <Busy />
          )
        ) : (
          (thread.events ?? []).map((event) => {
            const author: Person = {
              name: event.author?.name ?? 'deleted',
              avatarUrl: event.author?.avatarUrl,
              provenance: 'mirrored'
            };
            const at = time(event.createdAt);
            if (event.type === 'comment')
              return (
                <Bubble
                  key={event.id}
                  author={author}
                  at={at}
                  badge={event.author?.isOwner ? 'Owner' : event.author?.isOrgMember ? repo.owner : undefined}
                  text={event.data?.hidden ? null : (event.data?.latest?.raw ?? '')}
                  edited={event.data?.edited}
                  reactions={Object.fromEntries(
                    (event.data?.reactions ?? []).map(({ reaction, users }) => [reaction, users])
                  )}
                />
              );
            const text =
              event.type === 'status-change'
                ? {
                    closed: 'changed discussion status to closed',
                    open: 'changed discussion status to open',
                    merged: 'changed pull request status to merged'
                  }[event.data?.status ?? '']
                : event.type === 'title-change'
                  ? `changed discussion title from ${event.data?.from} to ${event.data?.to}`
                  : event.type === 'commit'
                    ? (event.data?.subject ?? 'pushed a commit')
                    : event.type === 'pinning-change'
                      ? 'changed the pinned discussion'
                      : event.type === 'locking-change'
                        ? 'changed who may comment'
                        : undefined;
            return text ? (
              <EventLine
                key={event.id}
                author={author}
                at={at}
                text={text}
                commit={event.type === 'commit' ? event.data?.oid : undefined}
              />
            ) : null;
          })
        )}
        {repo.mine && <TakeUp repo={repo} num={num} />}
        {!files && !repo.mine && (
          <Notice>
            This conversation happened on the real Hub between real people, so it is shown as it is and cannot
            be answered from here. To talk to the maintainers in this world, open{' '}
            <A to={`${repo.path}/discussions?new=discussion`} className={link}>
              a discussion of your own
            </A>
            .
          </Notice>
        )}
      </section>
    </>
  );
}

const HEAD = {
  open: 'from-blue-50/70 dark:from-blue-950/30',
  pull: 'from-green-50/70 dark:from-green-950/30',
  merged: 'from-indigo-50/70 dark:from-indigo-950/30',
  closed: 'from-gray-100/70 dark:from-gray-900/60'
};

export function ThreadHeader({
  repo,
  num,
  title,
  pull,
  status,
  author,
  at,
  files,
  children
}: {
  repo: RepoView;
  num: number;
  title: string;
  pull: boolean;
  status: Listed['status'];
  author: Person;
  at: number;
  files: boolean;
  children?: React.ReactNode;
}): React.JSX.Element {
  const tone = status === 'merged' ? 'merged' : status !== 'open' ? 'closed' : pull ? 'pull' : 'open';
  const path = `${repo.path}/discussions/${num}`;
  const tab = (on: boolean): string =>
    cn(
      '-mb-px flex h-12 items-center border-b-2 px-3.5',
      on
        ? 'border-gray-700 font-semibold dark:border-gray-300'
        : 'border-transparent text-gray-500 hover:border-gray-200'
    );
  return (
    <header
      className={cn(
        'border-b border-gray-100 bg-linear-to-r to-transparent pt-8 dark:border-gray-800',
        HEAD[tone]
      )}
    >
      <div className={wrap}>
        <div className='flex items-start gap-4'>
          <span
            className={cn(
              'flex size-12 shrink-0 items-center justify-center rounded-2xl text-lg @max-lg:hidden',
              {
                open: 'bg-blue-50 text-blue-600 dark:bg-blue-950',
                pull: 'bg-green-50 text-green-600 dark:bg-green-950',
                merged: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950',
                closed: 'bg-gray-100 text-gray-500 dark:bg-gray-900'
              }[tone]
            )}
          >
            <Icon name={pull ? 'branch' : 'discussion'} />
          </span>
          <div className='min-w-0 flex-1'>
            <h1 className='text-lg font-semibold break-words'>
              {title}
              <span className='ml-2 font-normal text-gray-400'>#{num}</span>
              {status !== 'open' && (
                <span className='ml-2 inline-block rounded-md border border-gray-200 px-1.5 align-middle text-sm font-normal text-gray-500 dark:border-gray-700'>
                  {status}
                </span>
              )}
            </h1>
            <p className='flex flex-wrap items-center gap-1 text-sm text-gray-500'>
              by{' '}
              <A to={`/${author.name}`} className='hover:underline'>
                {author.name}
              </A>
              <SimMark provenance={author.provenance} />- opened <Time at={at} style='list' />
            </p>
          </div>
          {children}
        </div>
        <nav className='mt-4 flex'>
          <A to={path} className={tab(!files)}>
            <Icon name='discussion' className='mr-1.5 text-gray-400' />
            Discussion
          </A>
          {pull && (
            <A to={`${path}?tab=files`} className={tab(files)}>
              <Icon name='files' className='mr-1.5 text-gray-400' />
              Files changed
            </A>
          )}
        </nav>
      </div>
    </header>
  );
}
