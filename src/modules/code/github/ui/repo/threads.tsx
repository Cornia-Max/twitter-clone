import { useMemo, useState } from 'react';
import cn from 'clsx';
import { useMe } from '../../engine/account';
import { threads, threadsOf } from '../../engine/state';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Blank, Button, Counter, Dropdown, Loading, Offline } from '../kit';
import { useAsync } from '../use';
import { useRepo } from './context';
import { filterRows, loadThreads, parseQuery, rowOf, withPart } from './thread-list';
import { StateIcon, ThreadLine, Title } from './thread-row';
import type { IconName } from '../icon';

function QueryField({
  value,
  onSubmit
}: {
  value: string;
  onSubmit: (value: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState(value);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(text.trim());
      }}
      className='flex h-8 min-w-0 flex-1 items-center overflow-hidden rounded-md border border-(--c-line) text-sm focus-within:border-(--c-link) focus-within:ring-1 focus-within:ring-(--c-link)'
    >
      <span className='relative min-w-0 flex-1'>
        <span aria-hidden className='pointer-events-none absolute inset-0 truncate px-3 whitespace-pre'>
          {text.split(/(\w+:(?:"[^"]*"|\S+))/g).map((part, i) => {
            const match = /^(\w+:)(.+)$/.exec(part);
            return match && i % 2 ? (
              <span key={i}>
                {match[1]}
                <span className='bg-(--c-chip) text-(--c-link)'>{match[2]}</span>
              </span>
            ) : (
              part
            );
          })}
        </span>
        <input
          aria-label='Search all issues'
          value={text}
          onChange={(e) => setText(e.target.value)}
          className='w-full bg-transparent px-3 text-transparent caret-(--c-fg) outline-none'
        />
      </span>
      <button
        type='submit'
        aria-label='Search'
        className='grid h-full w-8 cursor-pointer place-items-center border-l border-(--c-line) bg-(--c-muted) text-(--c-fg2)'
      >
        <Icon name='search' />
      </button>
    </form>
  );
}

const SORT = [
  ['Newest', null],
  ['Oldest', 'created-asc'],
  ['Most commented', 'comments-desc'],
  ['Recently updated', 'updated-desc']
] as const;

export function ThreadsPage({
  kind,
  query: given
}: {
  kind: 'issue' | 'pull';
  query: string | null;
}): React.JSX.Element {
  const { repo, base, mine, writable } = useRepo();
  const { navigate } = usePage();
  const account = useMe();
  const { byId } = threads.use((s) => ({ byId: s.byId }));
  const text = given ?? `is:${kind === 'pull' ? 'pr' : 'issue'} state:open`;
  const query = useMemo(() => parseQuery(text), [text]);
  const { own } = repo;
  const { data, loading, reload } = useAsync(
    () => (own ? null : loadThreads(repo, kind, query)),
    [text, byId],
    `${repo.fullName}:${kind}:${text}`
  );
  const all = own
    ? threadsOf(own.key)
        .filter((thread) => thread.kind === kind)
        .map(rowOf)
    : [];
  const rows = own ? filterRows(all, query) : (data?.rows ?? []);
  const base_ = { ...query, state: undefined };
  const open = own ? filterRows(all, { ...base_, state: 'open' }).length : data?.open;
  const closed = own ? filterRows(all, { ...base_, state: 'closed' }).length : data?.closed;
  const go = (next: string): void =>
    navigate(`${base}/${kind === 'pull' ? 'pulls' : 'issues'}?q=${encodeURIComponent(next)}`);
  const labels = own
    ? own.labels
    : [...new Map(rows.flatMap((row) => row.labels).map((label) => [label.name, label])).values()];
  const authors = [...new Set((own ? all : rows).map((row) => row.author.login))];
  const pinned = kind === 'issue' ? all.filter((row) => row.pinned && row.state === 'open').slice(0, 3) : [];
  const noun = kind === 'pull' ? 'pull requests' : 'issues';
  const make = (): void =>
    navigate(!account ? '/login' : kind === 'pull' ? `${base}/compare` : `${base}/issues/new`);
  const side: { icon: IconName; label: string; q: string }[] = [
    { icon: 'issue-opened', label: 'Issues', q: 'is:issue state:open' },
    ...(account
      ? ([
          { icon: 'people', label: 'Assigned to me', q: 'is:issue state:open assignee:@me' },
          { icon: 'smiley', label: 'Created by me', q: `is:issue state:open author:${account.username}` }
        ] as const)
      : []),
    { icon: 'clock', label: 'Recent activity', q: 'is:issue sort:updated-desc' }
  ];
  const filter = (
    label: string,
    items: { label: React.ReactNode; checked: boolean; onSelect: () => void }[]
  ): React.JSX.Element => (
    <Dropdown
      label={label}
      className='max-h-80 overflow-y-auto'
      trigger={
        <button
          type='button'
          disabled={!items.length}
          className='flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-sm text-(--c-fg2) hover:text-(--c-fg) disabled:cursor-default disabled:opacity-50'
        >
          {label} <Icon name='triangle-down' />
        </button>
      }
      items={items}
    />
  );
  return (
    <div className='flex min-h-full'>
      {kind === 'issue' && (
        <aside className='hidden w-64 shrink-0 border-r border-(--c-line) px-2 py-4 @5xl:block'>
          {side.map(({ icon, label, q }) => (
            <A
              key={label}
              to={`${base}/issues?q=${encodeURIComponent(q)}`}
              className={cn(
                'relative mb-px ml-2 flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-(--c-hover)',
                q === text &&
                  'bg-(--c-hover) font-semibold before:absolute before:inset-y-1 before:-left-2 before:w-1 before:rounded-full before:bg-(--c-link)'
              )}
            >
              <Icon name={icon} className='text-(--c-fg2)' /> {label}
            </A>
          ))}
          <hr className='my-3 border-(--c-line-soft)' />
          {own && (
            <A
              to={`${base}/labels`}
              className='ml-2 flex h-8 items-center gap-2 rounded-md px-2 text-sm hover:bg-(--c-hover)'
            >
              <Icon name='tag' className='text-(--c-fg2)' /> Labels
            </A>
          )}
        </aside>
      )}
      <div className={cn('min-w-0 flex-1 p-4 @3xl:p-6', kind === 'pull' && 'mx-auto max-w-[1280px]')}>
        <div className='mb-4 flex items-center justify-between gap-2'>
          <h1 className='text-xl font-semibold'>{kind === 'pull' ? 'Pull requests' : 'Issues'}</h1>
          <span className='flex gap-2'>
            {own && (
              <Button className='@5xl:hidden' icon='tag' onClick={() => navigate(`${base}/labels`)}>
                Labels
              </Button>
            )}
            {(kind === 'issue' || writable) && !repo.archived && (
              <Button look='primary' onClick={make}>
                New {kind === 'pull' ? 'pull request' : 'issue'}
              </Button>
            )}
          </span>
        </div>
        {pinned.length > 0 && (
          <div className='mb-3 grid gap-3 @2xl:grid-cols-2'>
            {pinned.map((row) => (
              <A
                key={row.id}
                to={`${base}/issues/${row.num}`}
                className='rounded-md border border-(--c-line) p-3 hover:bg-(--c-muted)'
              >
                <span className='flex items-start gap-2 font-semibold'>
                  <StateIcon row={row} /> <Title text={row.title} />
                </span>
                <span className='mt-1 block text-xs text-(--c-fg2)'>
                  #{row.num} · {row.author.login}
                </span>
              </A>
            ))}
          </div>
        )}
        <div className='mb-4 flex'>
          <QueryField key={text} value={text} onSubmit={go} />
        </div>
        <section className='rounded-md border border-(--c-line)'>
          <header className='flex min-h-12 flex-wrap items-center gap-x-1 rounded-t-md border-b border-(--c-line-soft) bg-(--c-muted) px-4 py-1'>
            {(['open', 'closed'] as const).map((state) => (
              <button
                key={state}
                type='button'
                onClick={() => go(withPart(text.replace(/\bis:(open|closed)\b/g, ''), 'state', state))}
                className={cn(
                  'mr-3 flex cursor-pointer items-center gap-1.5 text-sm capitalize',
                  query.state === state ? 'font-semibold' : 'text-(--c-fg2)'
                )}
              >
                {state}{' '}
                {(state === 'open' ? open : closed) !== undefined && (
                  <Counter>{(state === 'open' ? open : closed)?.toLocaleString('en-US')}</Counter>
                )}
              </button>
            ))}
            <span className='ml-auto flex flex-wrap'>
              {filter(
                'Author',
                authors.map((login) => ({
                  label: login,
                  checked: query.author === login,
                  onSelect: () => go(withPart(text, 'author', query.author === login ? null : login))
                }))
              )}
              {filter(
                'Labels',
                labels.map(({ name, color }) => ({
                  label: (
                    <span className='flex items-center gap-2'>
                      <span className='size-3 rounded-full' style={{ background: `#${color}` }} /> {name}
                    </span>
                  ),
                  checked: query.label.includes(name),
                  onSelect: () => go(withPart(text, 'label', query.label.includes(name) ? null : name))
                }))
              )}
              {filter(
                'Sort',
                SORT.map(([label, sort]) => ({
                  label,
                  checked: (query.sort ?? null) === sort,
                  onSelect: () => go(withPart(text, 'sort', sort))
                }))
              )}
            </span>
          </header>
          {loading && !own && !data ? (
            <Loading />
          ) : data?.offline && !rows.length ? (
            <Offline retry={reload} what={`The list of ${noun}`} />
          ) : rows.length ? (
            <ul>
              {rows.map((row) => (
                <ThreadLine key={row.id} row={row} repo={repo.fullName} />
              ))}
            </ul>
          ) : all.length || !own ? (
            <Blank boxed={false} icon='search' title='No results'>
              Try another search, or take a filter out.
            </Blank>
          ) : (
            <Blank
              boxed={false}
              icon={kind === 'pull' ? 'git-pull-request' : 'issue-opened'}
              title={kind === 'pull' ? 'Welcome to pull requests!' : 'Welcome to issues!'}
            >
              {kind === 'pull'
                ? `Pull requests help you collaborate on code with other people. ${mine ? 'Push a branch, or edit a file on a new one, to open the first.' : ''}`
                : 'Issues are used to track todos, bugs, feature requests, and more. As issues are created, they’ll appear here in a searchable and filterable list.'}
            </Blank>
          )}
        </section>
      </div>
    </div>
  );
}
