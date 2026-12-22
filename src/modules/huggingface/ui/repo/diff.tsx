import { Fragment, useState } from 'react';
import cn from 'clsx';
import { useSize } from './use-size';
import { sideBySide } from '../../engine/diff';
import { A, Icon, line, mono } from '../kit';
import { fileSize } from '../format';
import { encodePath } from './text';
import type { FileDiff } from '../../engine/patch';
import type { DiffLine } from '../../engine/diff';
import type { RepoView } from './view';

export interface ShownDiff extends FileDiff {
  sizeBefore?: number;
  sizeAfter?: number;
}

const TONE: Record<DiffLine['kind'], string> = {
  same: '',
  added: 'bg-green-50 dark:bg-green-950/50',
  removed: 'bg-red-50 dark:bg-red-950/40'
};
const number = 'w-10 shrink-0 pr-2 text-right text-gray-300 select-none dark:text-gray-600';

function Cell({ entry, side }: { entry?: DiffLine; side: 'before' | 'after' | 'both' }): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1',
        entry
          ? side === 'both' || entry.kind !== 'same'
            ? TONE[entry.kind]
            : ''
          : 'bg-gray-50 dark:bg-gray-900/60'
      )}
    >
      {side !== 'after' && <span className={number}>{entry?.before}</span>}
      {side !== 'before' && <span className={number}>{entry?.after}</span>}
      <span className='w-4 shrink-0 text-gray-400 select-none'>
        {entry?.kind === 'added' ? '+' : entry?.kind === 'removed' ? '-' : ''}
      </span>
      <span className='min-w-0 flex-1 break-words whitespace-pre-wrap'>{entry?.text}</span>
    </div>
  );
}

const LONG = 400;

function OneFile({
  repo,
  diff,
  split
}: {
  repo: RepoView;
  diff: ShownDiff;
  split: boolean;
}): React.JSX.Element {
  const [open, setOpen] = useState(true);
  const lines = diff.hunks.reduce((sum, hunk) => sum + hunk.lines.length, 0);
  const [all, setAll] = useState(lines <= LONG);
  const gap = (n: number): React.JSX.Element | null =>
    n > 0 ? (
      <div className='border-y border-gray-100 bg-gray-50 py-1 text-center text-gray-400 dark:border-gray-800 dark:bg-gray-900'>
        {n} unmodified line{n === 1 ? '' : 's'}
      </div>
    ) : null;
  return (
    <div className={cn('mb-6 overflow-hidden rounded-lg border', line)}>
      <div
        className={cn(
          'flex items-center gap-2 border-b bg-linear-to-t from-gray-50 to-white px-3 py-2 text-sm dark:from-gray-900 dark:to-[#101623]',
          line
        )}
      >
        <button
          type='button'
          aria-label={open ? 'Collapse' : 'Expand'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='cursor-pointer text-gray-400'
        >
          <Icon name='chevron-down' className={open ? '' : '-rotate-90'} />
        </button>
        <span className={cn('min-w-0 truncate', mono)}>
          {diff.from ? `${diff.from} → ${diff.path}` : diff.path}
        </span>
        {diff.kind !== 'modified' && (
          <span className='rounded-sm bg-gray-100 px-1.5 text-xs text-gray-500 uppercase dark:bg-gray-800'>
            {diff.kind}
          </span>
        )}
        <span className='ml-auto shrink-0'>
          <span className='text-green-600'>+{diff.added}</span>{' '}
          <span className='text-red-600'>-{diff.removed}</span>
        </span>
        {diff.kind !== 'deleted' && (
          <A
            to={`${repo.path}/blob/main/${encodePath(diff.path)}`}
            aria-label='View file'
            title='View file'
            className='shrink-0 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'
          >
            <Icon name='link' />
          </A>
        )}
      </div>
      {open && (
        <div className={cn('text-[0.8rem] leading-5', mono)}>
          {diff.binary || !lines ? (
            <p className='px-4 py-3 font-source text-base text-gray-500'>
              {diff.kind === 'renamed' && !diff.binary
                ? 'File renamed without changes'
                : diff.sizeAfter !== undefined
                  ? `Binary or large file: ${fileSize(diff.sizeBefore ?? 0)} → ${fileSize(diff.sizeAfter)}`
                  : 'Binary file, or no visible changes'}
            </p>
          ) : !all ? (
            <button
              type='button'
              className='w-full cursor-pointer px-4 py-4 font-source text-base text-blue-600 hover:underline'
              onClick={() => setAll(true)}
            >
              {`Load diff (${lines} lines)`}
            </button>
          ) : (
            diff.hunks.map((hunk, i) => (
              <Fragment key={i}>
                {gap(hunk.skipped)}
                {split
                  ? sideBySide(hunk.lines).map(({ left, right }, k) => (
                      <div key={k} className='flex'>
                        <Cell entry={left} side='before' />
                        <span className='w-px bg-gray-100 dark:bg-gray-800' />
                        <Cell entry={right} side='after' />
                      </div>
                    ))
                  : hunk.lines.map((entry, k) => <Cell key={k} entry={entry} side='both' />)}
              </Fragment>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export function Diffs({ repo, files }: { repo: RepoView; files: ShownDiff[] }): React.JSX.Element {
  const [box, width] = useSize();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const split = chosen ?? width >= 768;
  const added = files.reduce((sum, file) => sum + file.added, 0);
  const removed = files.reduce((sum, file) => sum + file.removed, 0);
  return (
    <div ref={box}>
      <div className='mb-3 flex items-center text-sm'>
        <span>
          {files.length} file{files.length === 1 ? '' : 's'} changed
        </span>
        <span className='ml-2 text-green-600'>+{added}</span>
        <span className='ml-1 text-red-600'>-{removed}</span>
        <span
          className={cn('ml-auto flex overflow-hidden rounded-lg border', line)}
          role='group'
          aria-label='Diff view'
        >
          {[true, false].map((value) => (
            <button
              key={String(value)}
              type='button'
              aria-pressed={split === value}
              onClick={() => setChosen(value)}
              className={cn(
                'cursor-pointer px-2 py-0.5',
                split === value ? 'bg-gray-100 font-semibold dark:bg-gray-800' : 'text-gray-500'
              )}
            >
              {value ? 'Split' : 'Unified'}
            </button>
          ))}
        </span>
      </div>
      {files.map((file) => (
        <OneFile key={file.path} repo={repo} diff={file} split={split} />
      ))}
    </div>
  );
}
