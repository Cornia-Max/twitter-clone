import { useState } from 'react';
import { A } from '../context';
import { Icon } from '../icon';
import { Face, PersonLink, When } from '../kit';
import { useRepo } from './context';
import type { ReactNode } from 'react';
import type { CommitView } from '../../data/source';

/** Text with "#12" as a link to the issue or pull request. */
export function WithRefs({ text, base }: { text: string; base: string }): React.JSX.Element {
  return (
    <>
      {text.split(/((?<![\w/&])#\d+\b)/g).map((part, i) =>
        /^#\d+$/.test(part) ? (
          <A key={i} to={`${base}/issues/${part.slice(1)}`} className='text-(--c-link) hover:underline'>
            {part}
          </A>
        ) : (
          part
        )
      )}
    </>
  );
}

/** The newest commit, above a list of files or a file. */
export function CommitLine({
  commit,
  children
}: {
  commit: CommitView;
  children?: ReactNode;
}): React.JSX.Element {
  const { base } = useRepo();
  const [open, setOpen] = useState(false);
  return (
    <div className='text-sm'>
      <div className='flex min-h-[53px] items-center gap-2 px-4 py-2'>
        <Face person={commit.author} />
        <PersonLink person={commit.author} />
        <A
          to={`${base}/commit/${commit.sha}`}
          className='hidden min-w-0 truncate text-(--c-fg2) hover:text-(--c-link) hover:underline @lg:block'
        >
          {commit.title}
        </A>
        {(commit.body || commit.title.length > 40) && (
          <button
            type='button'
            aria-label='Show commit message'
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className='shrink-0 cursor-pointer rounded-[1px] bg-(--c-pill) px-1 leading-3 text-(--c-fg2)'
          >
            <Icon name='kebab-horizontal' size={12} />
          </button>
        )}
        <span className='ml-auto flex shrink-0 items-center gap-1 pl-2 text-xs text-(--c-fg2)'>
          <A
            to={`${base}/commit/${commit.sha}`}
            className='hidden hover:text-(--c-link) hover:underline @lg:inline'
          >
            {commit.sha.slice(0, 7)}
          </A>
          <span className='hidden @lg:inline'>·</span> <When at={commit.at} bare />
        </span>
        {children}
      </div>
      {open && (
        <div className='border-t border-(--c-line-soft) px-4 py-3'>
          <p className='font-semibold'>
            <WithRefs text={commit.title} base={base} />
          </p>
          {commit.body && (
            <pre className='mt-2 font-mono text-xs whitespace-pre-wrap text-(--c-fg2)'>
              <WithRefs text={commit.body} base={base} />
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
