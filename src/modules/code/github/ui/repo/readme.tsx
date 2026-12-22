import { useCallback } from 'react';
import { Markdown } from '@/ui/markdown';
import { Icon } from '../icon';
import { usePage } from '../context';
import { at, useRepo } from './context';

/** Markdown of a file in the repository: its relative links and pictures point to the same branch. */
export function RepoMarkdown({
  text,
  dir = '',
  ref_
}: {
  text: string;
  dir?: string;
  ref_: string;
}): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate } = usePage();
  const { fullName, own } = repo;
  const resolveUrl = useCallback(
    (url: string, kind: 'image' | 'link'): string => {
      if (/^(?:[a-z][a-z\d+.-]*:|#|\/\/)/i.test(url)) return url;
      const parts = url.startsWith('/') ? [] : dir.split('/').filter(Boolean);
      for (const part of url.replace(/[?#].*$/, '').split('/'))
        if (part === '..') parts.pop();
        else if (part && part !== '.') parts.push(part);
      const path = parts.join('/');
      if (kind === 'image')
        return own
          ? `vfs:${own.volume}:/${path}`
          : `https://raw.githubusercontent.com/${fullName}/${ref_}/${path}`;
      return `https://github.com${at(base, 'blob', ref_, path)}`;
    },
    [fullName, own, base, dir, ref_]
  );
  const onLink = useCallback(
    (url: string): boolean => {
      const inside = /^https:\/\/github\.com(\/.*)?$/.exec(url);
      if (!inside) return false;
      navigate(inside[1] ?? '/');
      return true;
    },
    [navigate]
  );
  return (
    <Markdown
      text={text}
      resolveUrl={resolveUrl}
      onLink={onLink}
      className="text-base [&_[class*='--code-bg']]:[--code-bg:var(--c-muted)]!"
    />
  );
}

export function ReadmeBox({
  path,
  text,
  ref_,
  onEdit,
  license
}: {
  path: string;
  text: string;
  ref_: string;
  onEdit?: () => void;
  license?: { name: string; open: () => void };
}): React.JSX.Element {
  const dir = path.split('/').slice(0, -1).join('/');
  return (
    <section className='mt-4 rounded-md border border-(--c-line)'>
      <header className='sticky top-0 z-10 flex h-12 items-center gap-4 rounded-t-md border-b border-(--c-line-soft) bg-(--c-bg) px-4 text-sm'>
        <span className='relative flex h-full items-center gap-2 font-semibold after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-(--c-tab)'>
          <Icon name='book' className='text-(--c-fg2)' /> README
        </span>
        {license && (
          <button
            type='button'
            onClick={license.open}
            className='flex cursor-pointer items-center gap-2 text-(--c-fg2) hover:text-(--c-fg)'
          >
            <Icon name='law' /> {license.name}
          </button>
        )}
        {onEdit && (
          <button
            type='button'
            aria-label='Edit file'
            title='Edit README'
            onClick={onEdit}
            className='ml-auto grid size-8 cursor-pointer place-items-center rounded-md text-(--c-fg2) hover:bg-(--c-hover)'
          >
            <Icon name='pencil' />
          </button>
        )}
      </header>
      <div className='p-5 @3xl:p-8'>
        {/\.(md|markdown|mdx)$/i.test(path) ? (
          <RepoMarkdown text={text} dir={dir} ref_={ref_} />
        ) : (
          <pre className='overflow-x-auto font-mono text-xs leading-5 whitespace-pre-wrap'>{text}</pre>
        )}
      </div>
    </section>
  );
}
