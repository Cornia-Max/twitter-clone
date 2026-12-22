import { useEffect, useState } from 'react';
import cn from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  Code,
  Copy,
  Download,
  Eye,
  Maximize2,
  Minimize2,
  RotateCw,
  X
} from 'lucide-react';
import { onBack, toast } from '@/os/api';
import { CodeBlock, copyText } from '@/ui/code-block';
import { HtmlFrame } from '@/ui/html-frame';
import { Markdown } from '@/ui/markdown';
import { SafeSvg } from '@/ui/safe-svg';
import { extensionOf, fileNameOf } from '../../engine/chat/parse';
import { useApp } from './app';
import { saveFile } from './files';
import { IconButton } from './kit';
import { ArtifactIcon, subtitleOf } from './artifact-icon';
import { closeArtifact, openArtifact, view } from './view';
import css from './look.module.css';
import type { Artifact } from '../../engine/chat/parse';
import type { Work } from './view';

/** Scripts of a page may load well-known libraries, nothing else. */
const LIBRARIES = 'https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://esm.sh';

function Preview({ artifact, turn }: { artifact: Artifact; turn: number }): React.JSX.Element {
  const { dark } = useApp();
  const { kind, body, title } = artifact;
  if (kind === 'html')
    return (
      <HtmlFrame
        key={turn}
        html={body}
        title={title}
        scripts
        connect={LIBRARIES}
        className='h-full w-full border-0 bg-white'
      />
    );
  if (kind === 'svg')
    return (
      <div className='grid h-full place-items-center overflow-auto bg-white p-6'>
        <SafeSvg svg={body} alt={title} className='max-h-full max-w-full' />
      </div>
    );
  return (
    <div className='thin-scrollbar h-full overflow-y-auto px-6 py-6 @xl:px-10'>
      <Markdown
        text={body}
        codeTheme={dark ? 'dark' : 'light'}
        className={cn(css.answer, 'mx-auto max-w-2xl text-[16px] leading-[26px]')}
      />
    </div>
  );
}

export function ArtifactPanel({ work }: { work: Work }): React.JSX.Element {
  const { product, dark } = useApp();
  const { open, wide } = view.use((s) => s);
  const index = Math.min(open?.version ?? work.versions.length - 1, work.versions.length - 1);
  const { artifact } = work.versions[index];
  const canPreview = artifact.kind !== 'code';
  const [wanted, setWanted] = useState<'preview' | 'code'>('preview');
  const [turn, setTurn] = useState(0);
  // A half-written page would flicker through every broken state it goes through.
  const mode = !canPreview || (artifact.open && artifact.kind !== 'markdown') ? 'code' : wanted;
  const go = (to: number): void =>
    openArtifact(work.chatId, work.id, to === work.versions.length - 1 ? undefined : to);

  useEffect(
    () =>
      onBack(() => {
        closeArtifact();
        return true;
      }),
    []
  );
  const copy = (): void =>
    void copyText(artifact.body).then((ok) => toast(ok ? 'Copied' : 'Copying is not allowed here'));

  return (
    <section
      aria-label={artifact.title}
      className={cn(
        '@container absolute inset-0 z-20 flex flex-col border-(--line) bg-(--page)',
        wide ? '' : '@3xl/app:static @3xl/app:w-[52%] @3xl/app:shrink-0 @3xl/app:border-l'
      )}
    >
      <header className='flex h-12 shrink-0 items-center gap-1 border-b border-(--line) pr-2 pl-3'>
        {canPreview && (
          <div className='mr-2 flex rounded-lg bg-(--hover) p-0.5' role='tablist' aria-label='View'>
            {(['preview', 'code'] as const).map((tab) => (
              <button
                key={tab}
                type='button'
                role='tab'
                aria-label={tab === 'preview' ? 'Preview' : 'Code'}
                title={tab === 'preview' ? 'Preview' : 'Code'}
                aria-selected={mode === tab}
                disabled={artifact.open}
                onClick={() => setWanted(tab)}
                className={cn(
                  'grid h-7 w-8 cursor-pointer place-items-center rounded-md text-(--soft) disabled:cursor-default',
                  mode === tab && 'bg-(--box) text-(--ink) shadow-sm'
                )}
              >
                {tab === 'preview' ? (
                  <Eye size={16} strokeWidth={1.7} />
                ) : (
                  <Code size={16} strokeWidth={1.7} />
                )}
              </button>
            ))}
          </div>
        )}
        <h2 className='min-w-0 flex-1 truncate text-sm font-medium'>
          {artifact.title}
          <span className='ml-1.5 font-normal text-(--soft) uppercase'>{` · ${extensionOf(artifact)}`}</span>
        </h2>
        {mode === 'preview' && artifact.kind === 'html' && (
          <IconButton label='Reload' onClick={() => setTurn(turn + 1)}>
            <RotateCw size={16} strokeWidth={1.7} />
          </IconButton>
        )}
        <IconButton label='Copy' onClick={copy}>
          <Copy size={16} strokeWidth={1.7} />
        </IconButton>
        <IconButton
          label='Download'
          disabled={artifact.open}
          onClick={() => void saveFile(fileNameOf(artifact), artifact.body)}
        >
          <Download size={16} strokeWidth={1.7} />
        </IconButton>
        <IconButton
          label={wide ? 'Smaller' : 'Full width'}
          className='hidden @3xl/app:grid'
          onClick={() => view.set((s) => void (s.wide = !s.wide))}
        >
          {wide ? <Minimize2 size={16} strokeWidth={1.7} /> : <Maximize2 size={16} strokeWidth={1.7} />}
        </IconButton>
        <IconButton label={`Close ${product.canvas.toLowerCase()}`} onClick={closeArtifact}>
          <X size={18} strokeWidth={1.7} />
        </IconButton>
      </header>
      <div className='min-h-0 flex-1'>
        {mode === 'preview' ? (
          <Preview artifact={artifact} turn={turn} />
        ) : (
          <CodeBlock
            code={artifact.body}
            language={artifact.language}
            theme={dark ? 'dark' : 'light'}
            lineNumbers
            className='h-full overflow-auto rounded-none! border-0!'
          />
        )}
      </div>
      {work.versions.length > 1 && (
        <footer className='flex h-11 shrink-0 items-center justify-between border-t border-(--line) px-3 text-[13px] text-(--soft)'>
          <span className='flex items-center'>
            <IconButton label='Older version' disabled={index === 0} onClick={() => go(index - 1)}>
              <ChevronLeft size={16} />
            </IconButton>
            Version {index + 1} of {work.versions.length}
            <IconButton
              label='Newer version'
              disabled={index === work.versions.length - 1}
              onClick={() => go(index + 1)}
            >
              <ChevronRight size={16} />
            </IconButton>
          </span>
        </footer>
      )}
    </section>
  );
}

/** What stands in the answer for a document next to it. */
export function ArtifactCard({
  artifact,
  messageId,
  works
}: {
  artifact: Artifact;
  messageId: string;
  works: Work[];
}): React.JSX.Element {
  const work = works.find(({ id }) => id === artifact.id);
  const versions = work?.versions ?? [];
  const version = versions.findIndex((entry) => entry.messageId === messageId);
  return (
    <button
      type='button'
      disabled={!work}
      onClick={() =>
        work && openArtifact(work.chatId, artifact.id, version === versions.length - 1 ? undefined : version)
      }
      className='my-3 flex w-full max-w-xl cursor-pointer items-center gap-3 rounded-2xl border border-(--line) bg-(--card) p-3 text-left font-(family-name:--sans) hover:border-(--box-line) disabled:cursor-default'
    >
      <ArtifactIcon kind={artifact.kind} />
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[15px] leading-5 font-medium text-(--ink)'>
          {artifact.title}
        </span>
        <span className={cn('block text-[13px] leading-5 text-(--soft)', artifact.open && css.shimmer)}>
          {artifact.open ? 'Writing…' : subtitleOf(artifact, versions.length > 1 ? version + 1 : 0)}
        </span>
      </span>
    </button>
  );
}
