import { useEffect, useState } from 'react';
import cn from 'clsx';
import { Dialog } from '@/ui/dialog';
import { useHub } from '../data/client';
import { canSee } from '../engine/repos';
import { hub, liveRepos, pathOf, repos } from '../engine/state';
import { Busy, Face, Icon, mono, panel, soft, useNav } from './kit';
import type { ReactNode } from 'react';
import type { QuickSearch } from '../data/api';

const KINDS = ['model', 'dataset', 'space', 'org', 'user', 'paper', 'collection']
  .map((kind) => `&type=${kind}`)
  .join('');

interface Hit {
  path: string;
  label: string;
  icon: ReactNode;
  mono?: boolean;
  more?: boolean;
}

export function useDebounced(text: string, ms = 250): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), ms);
    return () => clearTimeout(timer);
  }, [text, ms]);
  return settled;
}

export function SearchDialog({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      label='Search'
      placement='top'
      backdropClassName='bg-black/50 dark:bg-black/70'
      className={cn(
        panel,
        'flex max-h-full w-full max-w-2xl! flex-col font-source text-gray-800 dark:text-gray-300'
      )}
    >
      <Search onClose={onClose} />
    </Dialog>
  );
}

function Search({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { navigate } = useNav();
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const query = useDebounced(text.trim());
  const { recentSearches } = hub.use();
  repos.use();
  const found = useHub<QuickSearch>(`/api/quicksearch?q=${encodeURIComponent(query)}&limit=4${KINDS}`);
  const data = found.data ?? {};
  const words = query.toLowerCase();
  const ours = words
    ? liveRepos().filter((repo) => canSee(repo) && !repo.disabled && repo.id.toLowerCase().includes(words))
    : [];

  const count = (n: number | undefined, what: string, path: string): Hit[] =>
    words && n && n > 4
      ? [
          {
            path: `/${path}?search=${encodeURIComponent(query)}`,
            label: `View ${n.toLocaleString('en-US')} ${what} results for "${query}" →`,
            icon: null,
            more: true
          }
        ]
      : [];
  const kind = (type: 'model' | 'dataset' | 'space', list: { id: string; emoji?: string }[] = []): Hit[] =>
    [
      ...ours.filter((repo) => repo.type === type).map((repo) => ({ id: repo.id, emoji: repo.meta.emoji })),
      ...list
    ].map((item) => ({
      path: pathOf(type, item.id),
      label: item.id,
      mono: true,
      icon: item.emoji ? (
        <span className='w-4 text-center text-sm'>{item.emoji}</span>
      ) : (
        <Icon name={`${type}s`} className='text-gray-400' />
      )
    }));
  const sections: [string, Hit[]][] = [
    ['Models', [...kind('model', data.models), ...count(data.modelsCount, 'model', 'models')]],
    ['Datasets', [...kind('dataset', data.datasets), ...count(data.datasetsCount, 'dataset', 'datasets')]],
    ['Spaces', [...kind('space', data.spaces), ...count(data.spacesCount, 'Space', 'spaces')]],
    [
      'Organizations',
      (data.orgs ?? []).map(({ name, avatarUrl, fullname }) => ({
        path: `/${name}`,
        label: fullname ? `${name} · ${fullname}` : name,
        icon: <Face src={avatarUrl} name={name} org />
      }))
    ],
    [
      'Users',
      (data.users ?? []).map(({ user, avatarUrl, fullname }) => ({
        path: `/${user}`,
        label: fullname ? `${user} · ${fullname}` : user,
        icon: <Face src={avatarUrl} name={user} />
      }))
    ],
    [
      'Papers',
      (data.papers ?? []).map((paper) => ({
        path: `/papers/${paper.id}`,
        label: paper.title ?? paper.id,
        icon: <Icon name='papers' className='text-gray-400' />
      }))
    ]
  ];
  const all = sections.flatMap(([, hits]) => hits);

  const go = (path: string): void => {
    if (query)
      hub.set(
        (s) =>
          void (s.recentSearches = [query, ...s.recentSearches.filter((old) => old !== query)].slice(0, 8))
      );
    navigate(path);
    onClose();
  };

  return (
    <>
      <div className={cn('flex items-center gap-3 border-b px-4', soft)}>
        {found.loading && query ? <Busy /> : <Icon name='search' className='text-gray-400' />}
        <input
          autoFocus
          type='search'
          aria-label='Search models, datasets, users...'
          placeholder='Search models, datasets, users...'
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setAt((i) => Math.max(0, Math.min(all.length - 1, i + (event.key === 'ArrowDown' ? 1 : -1))));
            }
            if (event.key === 'Enter')
              go(all[at]?.path ?? `/models?search=${encodeURIComponent(text.trim())}`);
          }}
          className='h-13 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-gray-400 dark:placeholder:text-gray-500'
        />
        <button
          type='button'
          onClick={onClose}
          className='cursor-pointer rounded-sm border border-gray-200 px-1.5 font-plex-mono text-xs text-gray-400 dark:border-gray-700'
        >
          esc
        </button>
      </div>
      <div className='min-h-40 flex-1 overflow-y-auto pb-2'>
        {!query && recentSearches.length > 0 && (
          <section>
            <h3 className='px-4 pt-3 pb-1 text-sm text-gray-400'>Recent searches</h3>
            {recentSearches.map((old) => (
              <button
                key={old}
                type='button'
                onClick={() => setText(old)}
                className='flex w-full cursor-pointer items-center gap-2 px-4 py-1.5 text-left hover:bg-gray-50 dark:hover:bg-gray-900'
              >
                <Icon name='clock-small' className='text-gray-400' />
                {old}
              </button>
            ))}
          </section>
        )}
        {sections.map(
          ([title, hits]) =>
            hits.length > 0 && (
              <section key={title}>
                <h3 className='px-4 pt-3 pb-1 text-sm text-gray-400'>{title}</h3>
                {hits.map((hit) => {
                  const index = all.indexOf(hit);
                  return (
                    <button
                      key={hit.path}
                      type='button'
                      onMouseMove={() => setAt(index)}
                      onClick={() => go(hit.path)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2 px-4 py-1.5 text-left',
                        index === at && 'bg-gray-100/70 dark:bg-gray-900',
                        hit.more &&
                          'text-sm text-gray-500 underline decoration-gray-300 dark:decoration-gray-600',
                        hit.mono && cn(mono, 'text-[.9rem]')
                      )}
                    >
                      {hit.icon}
                      <span className='truncate'>{hit.label}</span>
                    </button>
                  );
                })}
              </section>
            )
        )}
        {query && !found.loading && !all.length && (
          <p className='px-4 py-10 text-center text-gray-400'>
            {found.failed
              ? 'The real Hub cannot be reached, and none of your own repositories match.'
              : `No results found for "${query}"`}
          </p>
        )}
      </div>
      <div className={cn('flex gap-4 border-t px-4 py-2 text-xs text-gray-400', soft)}>
        <span>↑↓ Navigate</span>
        <span>⏎ Select</span>
      </div>
    </>
  );
}
