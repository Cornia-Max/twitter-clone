import cn from 'clsx';
import { Markdown } from '@/ui/markdown';
import { openUrl } from '@/os/api';
import { headingsOf } from '../engine/cells';
import { linkOf } from '../engine/store';
import styles from './colab.module.css';
import { CellEditor } from './editor';
import { IconButton, Pill } from './parts';
import { useNotebook } from './context';
import type { IconName } from './icons';
import type { Cell } from '../engine/nbformat';

type Edit = (selected: string) => { text: string; caret?: [number, number] };
const wrap =
  (before: string, after: string, sample: string): Edit =>
  (selected) => {
    const inner = selected || sample;
    return { text: before + inner + after, caret: [before.length, before.length + inner.length] };
  };
const lines =
  (prefix: (i: number) => string, sample: string): Edit =>
  (selected) => ({
    text: (selected || sample)
      .split('\n')
      .map((line, i) => prefix(i) + line)
      .join('\n')
  });

const TOOLS: { icon: IconName; label: string; edit: Edit; block?: boolean }[] = [
  {
    icon: 'textSize',
    label: 'Toggle heading',
    block: true,
    edit: (selected) => {
      const level = /^#*/.exec(selected)?.[0].length ?? 0;
      const plain = selected.replace(/^#+\s*/, '') || 'Heading';
      return { text: level >= 4 ? plain : `${'#'.repeat(level + 1)} ${plain}` };
    }
  },
  { icon: 'bold', label: 'Bold', edit: wrap('**', '**', 'bold text') },
  { icon: 'italic', label: 'Italics', edit: wrap('*', '*', 'italic text') },
  {
    icon: 'code',
    label: 'Format as code',
    edit: (selected) =>
      selected.includes('\n') ? wrap('```\n', '\n```', '')(selected) : wrap('`', '`', 'code')(selected)
  },
  { icon: 'link', label: 'Insert link', edit: wrap('[', '](https://)', 'link text') },
  { icon: 'image', label: 'Insert image', edit: wrap('![', '](https://)', 'description') },
  { icon: 'quote', label: 'Add blockquote', block: true, edit: lines(() => '> ', 'Quote') },
  {
    icon: 'numbered',
    label: 'Add numbered list',
    block: true,
    edit: lines((i) => `${i + 1}. `, 'List item')
  },
  { icon: 'toc', label: 'Add bulleted list', block: true, edit: lines(() => '*   ', 'List item') },
  {
    icon: 'rule',
    label: 'Add horizontal rule',
    block: true,
    edit: (selected) => ({ text: `${selected}\n\n---\n\n` })
  }
];

function Tools({ id }: { id: string }): React.JSX.Element {
  const { view } = useNotebook();
  const apply = ({ edit, block }: (typeof TOOLS)[number]): void => {
    const editor = view.editors.get(id);
    if (!editor) return;
    const { state } = editor;
    let { from, to } = state.selection.main;
    if (block) {
      from = state.doc.lineAt(from).from;
      to = state.doc.lineAt(to).to;
    }
    const { text, caret } = edit(state.sliceDoc(from, to));
    editor.dispatch({
      changes: { from, to, insert: text },
      selection: caret ? { anchor: from + caret[0], head: from + caret[1] } : { anchor: from + text.length }
    });
    editor.focus();
  };
  return (
    <div
      role='toolbar'
      aria-label='Text formatting'
      className='flex h-10 items-center border-b border-(--c-soft) px-1'
    >
      <div className='flex min-w-0 flex-1 [scrollbar-width:none] overflow-x-auto'>
        {TOOLS.map((tool) => (
          <IconButton
            key={tool.icon}
            icon={tool.icon}
            label={tool.label}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => apply(tool)}
          />
        ))}
      </div>
      <Pill tone='text' className='h-8' onClick={() => view.leave()}>
        Close
      </Pill>
    </div>
  );
}

function Rendered({ cell, className }: { cell: Cell; className?: string }): React.JSX.Element {
  const { theme, navigate, doc, view } = useNotebook();
  if (!cell.source.trim())
    return (
      <p className={cn('text-base text-(--c-faint) italic', className)}>
        Empty text cell, double-click to edit
      </p>
    );
  if (cell.type === 'raw')
    return <pre className={cn('font-mono text-sm whitespace-pre-wrap', className)}>{cell.source}</pre>;
  return (
    <Markdown
      text={cell.source}
      codeTheme={theme}
      className={cn(styles.text, 'text-(--c-text)', className)}
      resolveUrl={(url, kind) => {
        if (kind === 'image' && url.startsWith('attachment:')) {
          const files = cell.metadata.attachments as Record<string, Record<string, string>> | undefined;
          const [mime, data] = Object.entries(files?.[url.slice(11)] ?? {})[0] ?? [];
          return mime ? `data:${mime};base64,${data}` : url;
        }
        return url;
      }}
      onLink={(url) => {
        const inside = /^(?:https?:\/\/colab\.research\.google\.com)?(\/(?!\/).*)$/.exec(url);
        if (inside) navigate(inside[1]);
        else if (url.startsWith('#')) {
          const wanted = decodeURIComponent(url.replace(/^#(scrollTo=)?/, ''));
          const { cells } = doc.get();
          const heading = headingsOf(cells).find(
            ({ text, cellId }) =>
              cellId === wanted || text.toLowerCase().replace(/\W+/g, '-') === wanted.toLowerCase()
          );
          if (heading) view.reveal(heading.cellId);
        } else openUrl(new URL(url, linkOf(doc.key)).href);
        return true;
      }}
    />
  );
}

export function TextCell({
  cell,
  active,
  editing
}: {
  cell: Cell;
  active: boolean;
  editing: boolean;
}): React.JSX.Element {
  const frame = active ? 'border-(--c-link) shadow-[inset_0_0_0_1px_var(--c-link)]' : 'border-transparent';
  if (editing)
    return (
      <div className='rounded-lg border border-(--c-link) shadow-[0_0_0_1px_var(--c-link)]'>
        <Tools id={cell.id} />
        <div className='grid min-w-0 @2xl:grid-cols-2'>
          <div className='min-w-0 border-(--c-soft) px-1.5 @max-2xl:border-b @2xl:border-r'>
            <CellEditor cell={cell} markdown />
          </div>
          <div className='min-w-0 px-3 py-2.5' aria-label='Preview'>
            <Rendered cell={cell} />
          </div>
        </div>
      </div>
    );
  return (
    <div className={cn('rounded-lg border px-[9px] py-2', frame)}>
      <Rendered cell={cell} />
    </div>
  );
}
