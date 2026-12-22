import { useState } from 'react';
import cn from 'clsx';
import { createBranch } from '../../engine/commits';
import { toast } from '@/os/api';
import { usePage } from '../context';
import { Icon } from '../icon';
import { Button, Dropdown, IconButton, inputClass } from '../kit';
import { useRepo } from './context';
import type { Refs } from './ref';

/** "main ▾": switches between branches and tags, and makes a new branch from the one shown. */
export function BranchMenu({
  refs,
  value,
  onPick,
  wide,
  creating = true
}: {
  refs: Refs;
  value: string;
  onPick: (name: string) => void;
  wide?: boolean;
  creating?: boolean;
}): React.JSX.Element {
  const { repo, base, writable, reload } = useRepo();
  const { navigate } = usePage();
  const [text, setText] = useState('');
  const [tab, setTab] = useState<'branches' | 'tags'>('branches');
  const isHash = /^[0-9a-f]{40}$/.test(value);
  const names = refs[tab].map(({ name }) => name);
  const shown = names
    .filter((name) => name.toLowerCase().includes(text.trim().toLowerCase()))
    .sort((a, b) => Number(b === repo.defaultBranch) - Number(a === repo.defaultBranch));
  const wanted = text.trim().replace(/\s+/g, '-');
  const make = async (close: () => void): Promise<void> => {
    if (!repo.own) return;
    const done = await createBranch(repo.own.key, wanted, value);
    if (!done.ok) return toast(done.error);
    close();
    setText('');
    reload();
    onPick(wanted);
  };
  return (
    <Dropdown
      align='start'
      label='Switch branches/tags'
      className='w-80 max-w-[92cqw] p-0!'
      trigger={
        <button
          type='button'
          aria-label={`${value} branch`}
          className={cn(
            'inline-flex h-8 max-w-56 cursor-pointer items-center gap-2 rounded-md border border-(--c-line) bg-(--c-btn) px-3 text-sm hover:bg-(--c-btn-hover)',
            wide && 'w-full max-w-none'
          )}
        >
          <Icon
            name={isHash ? 'git-commit' : refs.tags.some(({ name }) => name === value) ? 'tag' : 'git-branch'}
            className='text-(--c-fg2)'
          />
          <span className='min-w-0 flex-1 truncate text-left'>{isHash ? value.slice(0, 10) : value}</span>
          <Icon name='triangle-down' className='text-(--c-fg2)' />
        </button>
      }
    >
      {(close) => (
        <div>
          <div className='flex items-center py-2 pr-2 pl-4'>
            <b className='flex-1 text-sm font-semibold'>Switch branches/tags</b>
            <IconButton icon='x' label='Close' onClick={close} />
          </div>
          <div className='px-3 pb-2'>
            <input
              autoFocus
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={
                writable && creating
                  ? 'Find or create a branch…'
                  : `Find a ${tab === 'tags' ? 'tag' : 'branch'}…`
              }
              aria-label='Filter branches'
              className={inputClass}
            />
          </div>
          <div className='flex gap-1 border-b border-(--c-line) px-3 text-sm'>
            {(['branches', 'tags'] as const).map((id) => (
              <button
                key={id}
                type='button'
                onClick={() => setTab(id)}
                className={cn(
                  '-mb-px cursor-pointer rounded-t-md border border-transparent px-3 py-1.5 capitalize',
                  tab === id && 'border-(--c-line) border-b-(--c-bg)! font-semibold'
                )}
              >
                {id}
              </button>
            ))}
          </div>
          <ul className='max-h-64 overflow-y-auto p-2'>
            {shown.map((name) => (
              <li key={name}>
                <button
                  type='button'
                  role='menuitem'
                  onClick={() => {
                    close();
                    onPick(name);
                  }}
                  className='flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-(--c-hover)'
                >
                  <Icon name='check' className={name === value ? '' : 'invisible'} />
                  <span className='min-w-0 flex-1 truncate'>{name}</span>
                  {tab === 'branches' && name === repo.defaultBranch && (
                    <span className='rounded-full border border-(--c-line) px-1.5 text-xs text-(--c-fg2)'>
                      default
                    </span>
                  )}
                </button>
              </li>
            ))}
            {!shown.length && !(writable && wanted) && (
              <li className='p-2 text-(--c-fg2)'>Nothing to show</li>
            )}
            {writable && creating && tab === 'branches' && wanted && !names.includes(wanted) && (
              <li>
                <button
                  type='button'
                  onClick={() => void make(close)}
                  className='flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-(--c-hover)'
                >
                  <Icon name='git-branch' />
                  <span className='min-w-0 truncate'>
                    Create branch <b className='font-semibold'>{wanted}</b> from{' '}
                    <b className='font-semibold'>{value}</b>
                  </span>
                </button>
              </li>
            )}
          </ul>
          <div className='border-t border-(--c-line-soft) p-2'>
            <Button
              look='invisible'
              className='w-full text-(--c-link)!'
              onClick={() => {
                close();
                navigate(`${base}/${tab}`);
              }}
            >
              View all {tab}
            </Button>
          </div>
        </div>
      )}
    </Dropdown>
  );
}
