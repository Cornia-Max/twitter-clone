import { useState } from 'react';
import cn from 'clsx';
import { useMe } from '../engine/account';
import { github, threads } from '../engine/state';
import { fullNameOf } from '../engine/state';
import { Icon } from './icon';
import { Blank, Counter, inputClass } from './kit';
import { filterRows, parseQuery, rowOf } from './repo/thread-list';
import { ThreadLine } from './repo/thread-row';
import type { ThreadRow } from './repo/thread-list';

/** "Your issues" and "Your pull requests" over every repository. */
export function GlobalThreads({ kind }: { kind: 'issue' | 'pull' }): React.JSX.Element {
  const account = useMe();
  const { byId } = threads.use((s) => ({ byId: s.byId }));
  const { repos } = github.use((s) => ({ repos: s.repos }));
  const [view, setView] = useState<'all' | 'created' | 'assigned'>('all');
  const [state, setState] = useState<'open' | 'closed'>('open');
  const [text, setText] = useState('');
  const all = Object.values(byId).filter((thread) => thread.kind === kind);
  const involved = all.filter(
    (thread) =>
      repos[thread.repo]?.accountId === account?.id ||
      thread.events.some(({ author }) => author.provenance === 'player')
  );
  const chosen = involved.filter((thread) =>
    view === 'created' ? thread.author.provenance === 'player' : view === 'assigned' ? thread.assigned : true
  );
  const rows = (which: 'open' | 'closed'): ThreadRow[] =>
    filterRows(chosen.map(rowOf), { ...parseQuery(text), state: which });
  const shown = rows(state);
  const repoOf = (id: string): string => {
    const key = id.slice(0, id.lastIndexOf('#'));
    return repos[key] ? fullNameOf(repos[key]) : key;
  };
  return (
    <div className='mx-auto w-full max-w-[1012px] px-4 py-6'>
      <h1 className='mb-4 text-xl font-semibold'>{kind === 'pull' ? 'Pull requests' : 'Issues'}</h1>
      <div className='mb-4 flex flex-wrap gap-2'>
        <span className='flex rounded-md border border-(--c-line) text-sm font-medium'>
          {(['all', 'created', 'assigned'] as const).map((id) => (
            <button
              key={id}
              type='button'
              onClick={() => setView(id)}
              className={cn(
                'h-8 cursor-pointer px-4 capitalize first:rounded-l-md last:rounded-r-md',
                id === view && 'bg-[#0969da] text-white'
              )}
            >
              {id === 'all' ? 'Involved' : id}
            </button>
          ))}
        </span>
        <span className='relative min-w-0 flex-1 basis-48'>
          <Icon name='search' className='absolute top-2 left-2.5 text-(--c-fg2)' />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label='Search'
            placeholder={`Search all ${kind === 'pull' ? 'pull requests' : 'issues'}`}
            className={cn(inputClass, 'pl-8!')}
          />
        </span>
      </div>
      <section className='rounded-md border border-(--c-line)'>
        <header className='flex h-12 items-center gap-4 rounded-t-md border-b border-(--c-line-soft) bg-(--c-muted) px-4 text-sm'>
          {(['open', 'closed'] as const).map((id) => (
            <button
              key={id}
              type='button'
              onClick={() => setState(id)}
              className={cn(
                'flex cursor-pointer items-center gap-1.5 capitalize',
                id === state ? 'font-semibold' : 'text-(--c-fg2)'
              )}
            >
              {id} <Counter>{rows(id).length}</Counter>
            </button>
          ))}
        </header>
        {shown.length ? (
          <ul>
            {shown.map((row) => (
              <ThreadLine key={row.id} row={row} repo={repoOf(row.id)} full />
            ))}
          </ul>
        ) : (
          <Blank
            boxed={false}
            icon={kind === 'pull' ? 'git-pull-request' : 'issue-opened'}
            title='No results matched your search.'
          >
            {involved.length
              ? 'Try another filter.'
              : `${kind === 'pull' ? 'Pull requests' : 'Issues'} of your repositories, and those you open elsewhere, appear here.`}
          </Blank>
        )}
      </section>
    </div>
  );
}
