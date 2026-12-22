import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { TOKENS } from '@/ui/code-tags';
import { highlight } from '@/ui/highlight';
import { languageOf } from '@/ui/code-language';
import { changedParts, diffTexts } from '../../../git/diff';
import { keyFor, useDisk } from '../../engine/docs';
import { showFile } from '../../engine/git';
import { relative } from '../../engine/folders';
import { code } from '../../engine/state';
import { useScm } from '../../engine/scm';
import { openFile } from '../../engine/tabs';
import { Tool } from '../kit';
import { useNarrow } from '../use';
import type { DiffLine, Edit } from '../../../git/diff';
import type { Folder, Tab } from '../../engine/types';
import type { Token } from '@/ui/highlight';

/** Text of one side: a revision, ':' for what is staged, or '' for the file as it is now. */
function useSide(folder: Folder, path: string, ref: string): string | null | undefined {
  const [shown, setShown] = useState<{ key: string; text: string | null }>();
  const state = useScm(folder);
  const now = useDisk(ref ? undefined : folder.volume, path);
  const { draft } = code.use((s) => ({ draft: s.drafts[keyFor(folder.volume, path)] }));
  const key = `${ref}:${path}`;
  useEffect(() => {
    if (!ref) return;
    let alive = true;
    void showFile(folder, ref, relative(folder, path)).then((text) => alive && setShown({ key, text }));
    return () => {
      alive = false;
    };
    // `state` changes with every commit and every change of the index.
  }, [folder, ref, path, key, state]);
  if (!ref) return draft?.text ?? (now ? (now.missing ? null : now.text) : undefined);
  return shown?.key === key ? shown.text : undefined;
}
const useTokens = (text: string | null | undefined, path: string): Token[][] | null => {
  const [tokens, setTokens] = useState<{ text: string; lines: Token[][] | null } | null>(null);
  useEffect(() => {
    if (!text || text.length > 300_000) return;
    let alive = true;
    void highlight(text, languageOf(path)).then((lines) => alive && setTokens({ text, lines }));
    return () => {
      alive = false;
    };
  }, [text, path]);
  return tokens && tokens.text === text ? tokens.lines : null;
};

/** One line in its colours; the parts that changed inside it are marked. */
function Line({
  text,
  tokens,
  marks
}: {
  text: string;
  tokens?: Token[];
  marks?: Edit[];
}): React.JSX.Element {
  const runs = tokens ?? [[text, -1] as Token];
  const content = runs.map(([word, style], i) => (
    <span key={i} style={TOKENS[style]?.style}>
      {word}
    </span>
  ));
  return (
    <span className='relative block min-w-0 pr-3 pl-1 [overflow-wrap:anywhere] whitespace-pre-wrap'>
      {marks && (
        <span
          aria-hidden
          className='absolute inset-0 pl-1 pr-3 [overflow-wrap:anywhere] whitespace-pre-wrap text-transparent select-none'
        >
          {marks.map((part, i) => (
            <span
              key={i}
              className={
                part.op === '-' ? 'bg-(--v-del-word)' : part.op === '+' ? 'bg-(--v-add-word)' : undefined
              }
            >
              {part.text}
            </span>
          ))}
        </span>
      )}
      <span className='relative'>{text ? content : ' '}</span>
    </span>
  );
}

interface Pair {
  left?: DiffLine;
  right?: DiffLine;
  marks?: [Edit[], Edit[]] | null;
}
/** Removed and added lines that stand for each other go next to each other. */
export function pairs(lines: DiffLine[]): Pair[] {
  const out: Pair[] = [];
  for (let i = 0; i < lines.length;) {
    if (lines[i].op === ' ') {
      out.push({ left: lines[i], right: lines[i] });
      i++;
      continue;
    }
    const gone: DiffLine[] = [];
    const come: DiffLine[] = [];
    for (; i < lines.length && lines[i].op !== ' '; i++) (lines[i].op === '-' ? gone : come).push(lines[i]);
    for (let n = 0; n < Math.max(gone.length, come.length); n++)
      out.push({
        left: gone[n],
        right: come[n],
        marks: gone[n] && come[n] ? changedParts(gone[n].text, come[n].text) : null
      });
  }
  return out;
}

export function DiffEditor({
  folder,
  tab
}: {
  folder: Folder;
  tab: Tab & { kind: 'diff' };
}): React.JSX.Element {
  const narrow = useNarrow();
  const { inline, fontSize } = code.use((s) => ({ inline: s.inlineDiff, fontSize: s.settings.fontSize }));
  const [whole, setWhole] = useState(false);
  const before = useSide(folder, tab.path, tab.from);
  const after = useSide(folder, tab.path, tab.to);
  const old = useTokens(before, tab.path);
  const fresh = useTokens(after, tab.path);
  const hunks = useMemo(
    () =>
      before === undefined || after === undefined
        ? null
        : diffTexts(before ?? '', after ?? '', whole ? 1e6 : 3),
    [before, after, whole]
  );
  if (!hunks) return <div className='h-full' />;
  const count = hunks.reduce((sum, hunk) => sum + hunk.lines.filter(({ op }) => op !== ' ').length, 0);
  const oneColumn = narrow || inline;
  const number =
    'shrink-0 select-none px-2 text-right text-(--code-gutter,var(--code-default-gutter)) tabular-nums';
  const half = (line: DiffLine | undefined, side: 'left' | 'right', marks?: Edit[]): React.JSX.Element => {
    const at = side === 'left' ? line?.before : line?.after;
    return (
      <div
        className={cn(
          'flex w-1/2 min-w-0',
          side === 'right' && 'border-l border-(--v-line)',
          !line
            ? 'bg-[repeating-linear-gradient(-45deg,var(--v-hover)_0_2px,transparent_2px_8px)]'
            : line.op === '-'
              ? 'bg-(--v-del)'
              : line.op === '+' && 'bg-(--v-add)'
        )}
      >
        {line && (
          <>
            <span className={cn(number, 'w-12')}>{at}</span>
            <span className='w-3 shrink-0 text-center select-none'>{line.op === ' ' ? '' : line.op}</span>
            <div className='min-w-0 flex-1'>
              <Line
                text={line.text}
                tokens={at ? (side === 'left' ? old : fresh)?.[at - 1] : undefined}
                marks={marks}
              />
            </div>
          </>
        )}
      </div>
    );
  };
  return (
    <div className='flex h-full flex-col'>
      <div className='flex h-8 shrink-0 items-center gap-1 border-b border-(--v-line) px-3 text-xs text-(--v-dim) pointer-coarse:h-10'>
        <span className='min-w-0 flex-1 truncate'>
          {tab.label} · {count === 0 ? 'no changes' : `${count} changed ${count === 1 ? 'line' : 'lines'}`}
        </span>
        <Tool
          icon='unfold'
          label={whole ? 'Show changes only' : 'Show whole file'}
          on={whole}
          onClick={() => setWhole(!whole)}
        />
        {!narrow && (
          <Tool
            icon='diff'
            label='Inline view'
            on={inline}
            onClick={() => code.set((s) => void (s.inlineDiff = !inline))}
          />
        )}
        {!tab.to && <Tool icon='go-to-file' label='Open file' onClick={() => openFile(tab.path)} />}
      </div>
      <div
        className='thin-scrollbar min-h-0 flex-1 overflow-y-auto py-1 font-mono leading-[1.5] select-text'
        style={{ fontSize }}
      >
        {!hunks.length && (
          <p className='p-6 text-center font-sans text-[13px] text-(--v-dim)'>The files are the same.</p>
        )}
        {hunks.map((hunk, i) => (
          <div key={`${hunk.fromA}:${hunk.fromB}`}>
            {(i > 0 || hunk.fromA > 1) && (
              <div className='my-1 bg-(--v-hover) px-3 font-sans text-xs leading-6 text-(--v-dim)'>
                {i > 0 || hunk.fromA > 1
                  ? `Line ${hunk.fromB}${hunk.heading ? ` · ${hunk.heading}` : ''}`
                  : ''}
              </div>
            )}
            {oneColumn
              ? hunk.lines.map((line, n) => (
                  <div
                    key={n}
                    className={cn(
                      'flex',
                      line.op === '-' ? 'bg-(--v-del)' : line.op === '+' && 'bg-(--v-add)'
                    )}
                  >
                    <span className={cn(number, narrow ? 'w-10' : 'w-12')}>
                      {line.op === '-' ? line.before : line.after}
                    </span>
                    <span className='w-3 shrink-0 text-center select-none'>
                      {line.op === ' ' ? '' : line.op}
                    </span>
                    <div className='min-w-0 flex-1'>
                      <Line
                        text={line.text}
                        tokens={
                          line.op === '-' ? old?.[(line.before ?? 0) - 1] : fresh?.[(line.after ?? 0) - 1]
                        }
                      />
                    </div>
                  </div>
                ))
              : pairs(hunk.lines).map(({ left, right, marks }, n) => (
                  <div key={n} className='flex'>
                    {half(left, 'left', marks?.[0])}
                    {half(right, 'right', marks?.[1])}
                  </div>
                ))}
          </div>
        ))}
      </div>
    </div>
  );
}
