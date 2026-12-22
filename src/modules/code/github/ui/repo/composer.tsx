import { useRef, useState } from 'react';
import cn from 'clsx';
import { mimeOf } from '@/ui/mime';
import { pickFiles } from '@/ui/file-picker';
import { vfsUrl } from '@/ui/media-url';
import { Icon } from '../icon';
import { areaClass, IconButton } from '../kit';
import { RepoMarkdown } from './readme';
import { useRepo } from './context';
import type { IconName } from '../icon';

const TOOLS: { icon: IconName; label: string; before: string; after?: string; line?: boolean }[] = [
  { icon: 'heading', label: 'Heading', before: '### ', line: true },
  { icon: 'bold', label: 'Bold', before: '**', after: '**' },
  { icon: 'italic', label: 'Italic', before: '_', after: '_' },
  { icon: 'quote', label: 'Quote', before: '> ', line: true },
  { icon: 'code', label: 'Code', before: '`', after: '`' },
  { icon: 'link', label: 'Link', before: '[', after: '](url)' },
  { icon: 'list-unordered', label: 'Unordered list', before: '- ', line: true },
  { icon: 'list-ordered', label: 'Numbered list', before: '1. ', line: true },
  { icon: 'tasklist', label: 'Task list', before: '- [ ] ', line: true }
];

/** The box to write Markdown in: "Write" and "Preview", tools, pictures. */
export function Composer({
  value,
  onChange,
  placeholder = 'Use Markdown to format your comment',
  rows = 5,
  autoFocus,
  label = 'Comment',
  onSubmit
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
  label?: string;
  onSubmit?: () => void;
}): React.JSX.Element {
  const { repo } = useRepo();
  const [preview, setPreview] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = (before: string, after = '', line = false): void => {
    const box = area.current;
    if (!box) return;
    const { selectionStart: from, selectionEnd: to } = box;
    const chosen = value.slice(from, to);
    const text = line
      ? chosen
          .split('\n')
          .map((l) => before + l)
          .join('\n')
      : before + chosen + after;
    onChange(value.slice(0, from) + text + value.slice(to));
    requestAnimationFrame(() => {
      box.focus();
      const caret = chosen || line ? from + text.length : from + before.length;
      box.setSelectionRange(caret, caret);
    });
  };
  const attach = async (): Promise<void> => {
    const files = await pickFiles({ accept: 'image/*,video/*', multiple: true });
    const text = files
      .map(({ volume, path, name }) =>
        mimeOf(name).startsWith('video/')
          ? `[${name}](${vfsUrl(volume, path)})`
          : `![${name.replace(/\.\w+$/, '')}](${vfsUrl(volume, encodeURI(path))})`
      )
      .join('\n');
    if (text) onChange(`${value}${value && !value.endsWith('\n') ? '\n' : ''}${text}\n`);
  };
  return (
    <div className='overflow-hidden rounded-md border border-(--c-line) focus-within:border-(--c-link) focus-within:ring-1 focus-within:ring-(--c-link)'>
      <div className='flex flex-wrap items-center border-b border-(--c-line) bg-(--c-muted)'>
        {[false, true].map((on) => (
          <button
            key={String(on)}
            type='button'
            onClick={() => setPreview(on)}
            className={cn(
              '-mb-px h-10 cursor-pointer border border-transparent px-4 text-sm',
              on === preview &&
                'border-x-(--c-line) border-b-(--c-bg)! bg-(--c-bg) first:border-l-transparent'
            )}
          >
            {on ? 'Preview' : 'Write'}
          </button>
        ))}
        {!preview && (
          <span className='no-scrollbar ml-auto flex overflow-x-auto px-1'>
            {TOOLS.map(({ icon, label: name, before, after, line }) => (
              <IconButton
                key={icon}
                icon={icon}
                label={name}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(before, after, line)}
              />
            ))}
          </span>
        )}
      </div>
      {preview ? (
        <div className='min-h-28 p-4'>
          {value.trim() ? (
            <RepoMarkdown text={value} ref_={repo.defaultBranch} />
          ) : (
            <p className='text-sm text-(--c-fg2)'>Nothing to preview</p>
          )}
        </div>
      ) : (
        <>
          <textarea
            ref={area}
            rows={rows}
            autoFocus={autoFocus}
            aria-label={label}
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) onSubmit?.();
            }}
            className={cn(areaClass, 'block rounded-none border-0! ring-0!')}
          />
          <button
            type='button'
            onClick={() => void attach()}
            className='flex w-full cursor-pointer items-center gap-2 border-t border-(--c-line-soft) px-3 py-1.5 text-left text-xs text-(--c-fg2) hover:text-(--c-link)'
          >
            <Icon name='image' /> Add pictures or videos
          </button>
        </>
      )}
    </div>
  );
}
