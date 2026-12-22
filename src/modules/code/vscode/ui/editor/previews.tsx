import { useCallback, useEffect, useState } from 'react';
import { vfs } from '@/kernel/vfs';
import { HtmlFrame } from '@/ui/html-frame';
import { Markdown } from '@/ui/markdown';
import { vfsUrl } from '@/ui/media-url';
import { mimeOf } from '@/ui/mime';
import { currentText, keyFor, useDisk } from '../../engine/docs';
import { code } from '../../engine/state';
import { openFile, openTab } from '../../engine/tabs';
import { Tool } from '../kit';
import { useSettled } from '../use';
import { bundle, resolveIn } from './bundle';
import type { Folder } from '../../engine/types';

function useText(folder: Folder, path: string): string | undefined {
  const file = useDisk(folder.volume, path);
  const { draft } = code.use((s) => ({ draft: s.drafts[keyFor(folder.volume, path)] }));
  return draft?.text ?? (file?.missing ? undefined : file?.text);
}

export function MarkdownPreview({
  folder,
  path,
  base
}: {
  folder: Folder;
  path: string;
  base: 'dark' | 'light';
}): React.JSX.Element {
  const text = useSettled(useText(folder, path), 150);
  const local = useCallback(
    (href: string): string | null =>
      /^([a-z]+:|#|\/\/)/i.test(href) ? null : resolveIn(folder, path, href.replace(/[?#].*$/, '')),
    [folder, path]
  );
  const resolve = useCallback(
    (url: string, kind: 'image' | 'link'): string => {
      const target = local(url);
      return target && kind === 'image' ? vfsUrl(folder.volume, target) : url;
    },
    [local, folder.volume]
  );
  return (
    <div className='thin-scrollbar h-full overflow-y-auto px-6 py-4 text-sm leading-[1.6] select-text'>
      <Markdown
        text={text ?? ''}
        resolveUrl={resolve}
        codeTheme={base}
        onLink={(url) => {
          const target = local(url);
          if (!target) return false;
          if (/\.md$/i.test(target)) openTab({ kind: 'markdown', path: target });
          else openFile(target, { preview: true });
          return true;
        }}
      />
    </div>
  );
}

/** The page with everything it takes from the folder built in, made again whenever a file of the folder changes. */
export function WebPreview({ folder, path }: { folder: Folder; path: string }): React.JSX.Element {
  const [page, setPage] = useState({ path, html: '', round: 0 });
  const [at, setAt] = useState(path);
  const { drafts } = code.use((s) => ({ drafts: s.drafts }));
  useEffect(() => {
    let alive = true;
    const build = async (): Promise<void> => {
      const text = await currentText(folder.volume, at).catch(
        () => '<p>This file does not exist any more.</p>'
      );
      const html = mimeOf(at) === 'image/svg+xml' ? text : await bundle(folder, at, text);
      if (alive)
        setPage((old) =>
          old.html === html && old.path === at ? old : { path: at, html, round: old.round + 1 }
        );
    };
    let timer = setTimeout(() => void build(), 250);
    const off = vfs.watch(folder.volume, () => {
      clearTimeout(timer);
      timer = setTimeout(() => void build(), 250);
    });
    return () => {
      alive = false;
      off();
      clearTimeout(timer);
    };
  }, [folder, at, drafts]);
  const follow = (data: unknown): boolean => {
    const { type, href } = (data ?? {}) as { type?: string; href?: string };
    if (type !== 'link' || !href || /^([a-z]+:|\/\/|#)/i.test(href)) return false;
    const target = resolveIn(folder, at, href.replace(/[?#].*$/, '') || 'index.html');
    if (target) setAt(/\.html?$/.test(target) ? target : `${target.replace(/\/$/, '')}/index.html`);
    return true;
  };
  return (
    <div className='flex h-full flex-col'>
      <div className='flex h-9 shrink-0 items-center gap-1 border-b border-(--v-line) px-1.5'>
        <Tool icon='home' label='Back to the start page' disabled={at === path} onClick={() => setAt(path)} />
        <Tool
          icon='refresh'
          label='Reload'
          onClick={() => setPage((old) => ({ ...old, round: old.round + 1 }))}
        />
        <p className='min-w-0 flex-1 truncate rounded border border-(--v-input-line) bg-(--v-input) px-2 text-xs leading-6 text-(--v-dim)'>
          {at}
        </p>
      </div>
      <div className='min-h-0 flex-1 bg-white'>
        {page.html && (
          <HtmlFrame
            key={page.round}
            html={page.html}
            title={at}
            scripts
            onMessage={follow}
            className='size-full'
          />
        )}
      </div>
    </div>
  );
}
