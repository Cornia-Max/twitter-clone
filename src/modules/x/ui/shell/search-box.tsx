import { useRef, useState } from 'react';
import cn from 'clsx';
import { Popover } from '@/ui/popover';
import { useSize } from '@/ui/gestures';
import { forgetSearch, rememberSearch, useRecentSearches, useSuggestions } from '../../engine';
import { useNav } from '../core/nav';
import { Icon } from '../core/icons';
import { to } from '../core/routes';
import { useXClass } from '../core/theme';
import { AvatarImage, NameBadges } from '../parts/avatar';
import type { StoredAccount } from '../../engine/types';

type Row =
  | { kind: 'query'; text: string; recent?: boolean }
  | { kind: 'account'; account: StoredAccount }
  | { kind: 'handle'; handle: string };

/** The search field with recent searches and people while typing. */
export function SearchBox({
  value = '',
  scope,
  autoFocus,
  className
}: {
  value?: string;
  /** Searches only this account's posts. */
  scope?: string;
  autoFocus?: boolean;
  className?: string;
}): React.JSX.Element {
  const theme = useXClass();
  const { navigate } = useNav();
  const field = useRef<HTMLLabelElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const { width } = useSize(field);
  const [text, setText] = useState(value);
  const [shownFor, setShownFor] = useState(value);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(-1);
  if (shownFor !== value) {
    setShownFor(value);
    setText(value);
  }
  const wanted = text.trim();
  const { accounts, handles } = useSuggestions(wanted);
  const recent = useRecentSearches();
  const rows: Row[] = wanted
    ? [
        { kind: 'query', text: wanted },
        ...accounts.slice(0, 7).map((account) => ({ kind: 'account' as const, account })),
        ...handles.slice(0, 4).map((handle) => ({ kind: 'handle' as const, handle })),
        ...(/^@?\w{1,15}$/.test(wanted) &&
        ![...handles, ...accounts.map(({ handle }) => handle)].some(
          (h) => h.toLowerCase() === wanted.replace('@', '').toLowerCase()
        )
          ? [{ kind: 'handle' as const, handle: wanted.replace('@', '') }]
          : [])
      ]
    : recent.map((query) => ({ kind: 'query' as const, text: query, recent: true }));

  // The list gives focus back to the field as it goes; that must not open it again.
  const closedAt = useRef(-Infinity);
  const close = (): void => input.current?.blur();
  const go = (row: Row): void => {
    close();
    if (row.kind === 'query') {
      const query = scope && !row.recent ? `from:${scope} ${row.text}` : row.text;
      rememberSearch(query);
      navigate(to.search(query));
    } else navigate(to.profile(row.kind === 'account' ? row.account.handle : row.handle));
  };

  return (
    <div className={cn('relative min-w-0', className)}>
      <label
        ref={field}
        className='group flex h-[42px] items-center gap-2 rounded-full border border-(--x-line-strong) bg-(--x-bg) px-4 focus-within:border-(--x-accent) focus-within:shadow-[0_0_0_1px_var(--x-accent)]'
      >
        <Icon
          name='search'
          size={18}
          className='shrink-0 text-(--x-dim) group-focus-within:text-(--x-accent)'
        />
        <input
          ref={input}
          value={text}
          autoFocus={autoFocus}
          data-x-search
          role='combobox'
          aria-expanded={open}
          aria-controls={undefined}
          aria-label={scope ? `Search @${scope}’s posts` : 'Search'}
          placeholder='Search'
          enterKeyHint='search'
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
          onFocus={(event) => {
            if (performance.now() - closedAt.current < 150) event.currentTarget.blur();
            else setOpen(true);
          }}
          onBlur={() => {
            closedAt.current = performance.now();
            setOpen(false);
          }}
          onChange={(event) => {
            setText(event.target.value);
            setPicked(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setPicked(Math.max(-1, Math.min(rows.length - 1, picked + step)));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              const row = rows[picked] ?? (wanted ? { kind: 'query' as const, text: wanted } : undefined);
              if (row) go(row);
            } else if (event.key === 'Escape') {
              event.stopPropagation();
              close();
            }
          }}
        />
        {text && (
          <button
            type='button'
            aria-label='Clear'
            className='grid size-[22px] shrink-0 place-items-center rounded-full bg-(--x-accent) text-(--x-on-accent)'
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              setText('');
              input.current?.focus();
            }}
          >
            <Icon name='close' size={14} />
          </button>
        )}
      </label>
      <Popover
        open={open}
        // eslint-disable-next-line react-hooks/refs -- only read once the popover is open
        anchor={field.current}
        onClose={close}
        takeFocus={false}
        align='start'
        gap={4}
        role='listbox'
        label='Suggestions'
        className={cn(theme, 'max-h-[70cqh] overflow-y-auto rounded-lg shadow-(--x-shadow)')}
      >
        <div style={{ width }} onPointerDown={(event) => event.preventDefault()}>
          {!rows.length && (
            <p className='px-4 pt-4 pb-6 text-center text-(--x-dim)'>
              {wanted
                ? `Press Enter to search for “${wanted}”`
                : 'Try searching for people, lists, or keywords'}
            </p>
          )}
          {!wanted && rows.length > 0 && (
            <div className='flex items-center justify-between px-4 py-3'>
              <h2 className='text-xl font-extrabold'>Recent</h2>
              <button
                type='button'
                className='text-[14px] font-bold text-(--x-accent) hover:underline'
                onClick={() => forgetSearch()}
              >
                Clear all
              </button>
            </div>
          )}
          {rows.map((row, i) => (
            <div
              key={i}
              role='option'
              aria-selected={i === picked}
              className={cn(
                'flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors hover:bg-(--x-hover)',
                i === picked && 'bg-(--x-press)',
                i === 0 && wanted && rows.length > 1 && 'border-b border-(--x-line)'
              )}
              onClick={() => go(row)}
            >
              {row.kind === 'account' ? (
                <>
                  <AvatarImage account={row.account} />
                  <span className='min-w-0'>
                    <span className='flex items-center gap-0.5 font-bold'>
                      <span className='truncate'>{row.account.name}</span>
                      <NameBadges account={row.account} />
                    </span>
                    <span className='block truncate text-(--x-dim)'>@{row.account.handle}</span>
                  </span>
                </>
              ) : (
                <>
                  <Icon name={row.kind === 'handle' ? 'user' : 'search'} size={22} className='shrink-0' />
                  <span className='min-w-0 flex-1 truncate'>
                    {row.kind === 'handle' ? `Go to @${row.handle}` : row.text}
                  </span>
                  {row.kind === 'query' && row.recent && (
                    <button
                      type='button'
                      aria-label={`Remove ${row.text}`}
                      className='grid size-7 place-items-center rounded-full text-(--x-accent) hover:bg-(--x-accent-soft)'
                      onClick={(event) => {
                        event.stopPropagation();
                        forgetSearch(row.text);
                      }}
                    >
                      <Icon name='close' size={16} />
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </Popover>
    </div>
  );
}
