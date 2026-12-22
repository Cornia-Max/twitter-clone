import { Fragment, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { languageOf } from '@/ui/code-language';
import { changedParts, hunkHeader } from '../../../git/diff';
import { A } from '../context';
import { Icon } from '../icon';
import { Button, Copy, Segments } from '../kit';
import type { DiffLine, Hunk } from '../../../git/diff';
import type { FileDiff } from '../../../git/history';
import type { CSSProperties, ReactNode } from 'react';
import type { Token } from '@/ui/highlight';

export interface LineSpot {
  path: string;
  side: 'before' | 'after';
  number: number;
}
interface LineTools {
  /** Shown below a line: comments that were left there. */
  below?: (spot: LineSpot) => ReactNode;
  /** The blue "+" beside a line. */
  onAdd?: (spot: LineSpot) => void;
}

const spotOf = (path: string, line: DiffLine): LineSpot =>
  line.after !== undefined
    ? { path, side: 'after', number: line.after }
    : { path, side: 'before', number: line.before ?? 0 };

/** For each removed line the added one that took its place, so that the changed words can be marked. */
function pairsIn({ lines }: Hunk): Map<DiffLine, DiffLine> {
  const pairs = new Map<DiffLine, DiffLine>();
  let i = 0;
  while (i < lines.length) {
    const gone: DiffLine[] = [];
    const fresh: DiffLine[] = [];
    while (lines[i]?.op === '-') gone.push(lines[i++]);
    while (lines[i]?.op === '+') fresh.push(lines[i++]);
    gone.slice(0, fresh.length).forEach((line, n) => {
      pairs.set(line, fresh[n]);
      pairs.set(fresh[n], line);
    });
    if (!gone.length && !fresh.length) i++;
  }
  return pairs;
}

interface Colours {
  tokens: Map<DiffLine, Token[]>;
  styles: CSSProperties[];
}
/** Colours both sides of every hunk as whole pieces, so strings and comments over several lines come out right. */
function useColours({ path, hunks }: FileDiff): Colours | null {
  const [colours, setColours] = useState<Colours | null>(null);
  useEffect(() => {
    const language = languageOf(path);
    if (language === 'text') return;
    let alive = true;
    const paint = async (): Promise<Colours> => {
      const [{ highlight }, { TOKENS }] = await Promise.all([
        import('@/ui/highlight'),
        import('@/ui/code-tags')
      ]);
      const tokens = new Map<DiffLine, Token[]>();
      for (const { lines } of hunks)
        for (const drop of ['+', '-']) {
          const side = lines.filter(({ op }) => op !== drop);
          const painted = await highlight(side.map(({ text }) => text).join('\n'), language);
          side.forEach((line, i) => painted?.[i] && tokens.set(line, painted[i]));
        }
      return { tokens, styles: TOKENS.map(({ style }) => style) };
    };
    void paint().then((next) => alive && setColours(next));
    return () => {
      alive = false;
    };
  }, [path, hunks]);
  return colours;
}

function Text({
  line,
  pair,
  colours
}: {
  line: DiffLine;
  pair?: DiffLine;
  colours: Colours | null;
}): React.JSX.Element {
  const parts = useMemo(() => {
    if (!pair) return null;
    const both = line.op === '-' ? changedParts(line.text, pair.text) : changedParts(pair.text, line.text);
    return both?.[line.op === '-' ? 0 : 1] ?? null;
  }, [line, pair]);
  const tokens = colours?.tokens.get(line);
  const paint = (from: number, to: number): ReactNode => {
    if (!tokens || !colours) return line.text.slice(from, to);
    const out: ReactNode[] = [];
    let start = 0;
    for (const [text, style] of tokens) {
      const end = start + text.length;
      const piece = line.text.slice(Math.max(from, start), Math.min(to, end));
      if (end > from && start < to && piece)
        out.push(
          style < 0 ? (
            piece
          ) : (
            <span key={start} style={colours.styles[style]}>
              {piece}
            </span>
          )
        );
      start = end;
    }
    return out;
  };
  if (!line.text) return <>{'\n'}</>;
  if (!parts?.some(({ op }) => op !== ' ') || !parts.some(({ op, text }) => op === ' ' && text.trim()))
    return <>{paint(0, line.text.length)}</>;
  let position = 0;
  return (
    <>
      {parts.map(({ op, text }, i) => {
        const from = position;
        position += text.length;
        return op === ' ' ? (
          <Fragment key={i}>{paint(from, position)}</Fragment>
        ) : (
          <span
            key={i}
            className={cn('rounded-[3px]', op === '-' ? 'bg-(--c-diff-del-word)' : 'bg-(--c-diff-add-word)')}
          >
            {paint(from, position)}
          </span>
        );
      })}
    </>
  );
}

const CELL = { '+': 'bg-(--c-diff-add)', '-': 'bg-(--c-diff-del)', ' ': '' };
const NUM = { '+': 'bg-(--c-diff-add-num)', '-': 'bg-(--c-diff-del-num)', ' ': 'text-(--c-fg2)' };
const numCell = 'w-10 min-w-10 px-2 text-right align-top select-none';
const textCell = 'relative pr-3 pl-6 align-top break-words whitespace-pre-wrap [overflow-wrap:anywhere]';

function Unified({ file, tools }: { file: FileDiff; tools: LineTools }): React.JSX.Element {
  const colours = useColours(file);
  return (
    <table className='w-full border-collapse font-mono text-xs leading-5'>
      <tbody>
        {file.hunks.map((hunk, i) => {
          const pairs = pairsIn(hunk);
          return (
            <Fragment key={i}>
              <HunkRow hunk={hunk} columns={3} />
              {hunk.lines.map((line, n) => {
                const spot = spotOf(file.path, line);
                return (
                  <Fragment key={n}>
                    <tr className='group'>
                      <td className={cn(numCell, NUM[line.op])}>{line.before}</td>
                      <td className={cn(numCell, NUM[line.op])}>{line.after}</td>
                      <td className={cn(textCell, CELL[line.op])}>
                        <Marker line={line} spot={spot} onAdd={tools.onAdd} />
                        <Text line={line} pair={pairs.get(line)} colours={colours} />
                      </td>
                    </tr>
                    <Below spot={spot} tools={tools} columns={3} />
                  </Fragment>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

const HunkRow = ({ hunk, columns }: { hunk: Hunk; columns: number }): React.JSX.Element => (
  <tr className='bg-(--c-diff-hunk) text-(--c-fg2)'>
    <td colSpan={columns} className='px-3 py-1 break-all'>
      {hunkHeader(hunk)}
    </td>
  </tr>
);

const Marker = ({
  line,
  spot,
  onAdd
}: {
  line: DiffLine;
  spot: LineSpot;
  onAdd?: (spot: LineSpot) => void;
}): React.JSX.Element => (
  <>
    <span className='absolute left-2 select-none'>{line.op === ' ' ? '' : line.op}</span>
    {onAdd && (
      <button
        type='button'
        aria-label={`Comment on line ${spot.number}`}
        onClick={() => onAdd(spot)}
        className='absolute -left-2.5 z-1 grid size-5 cursor-pointer place-items-center rounded-md bg-(--c-link) text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:inset-0 pointer-coarse:size-full pointer-coarse:opacity-0!'
      >
        <Icon name='plus' size={14} />
      </button>
    )}
  </>
);

function Below({
  spot,
  tools,
  columns
}: {
  spot: LineSpot;
  tools: LineTools;
  columns: number;
}): React.JSX.Element | null {
  const content = tools.below?.(spot);
  if (!content) return null;
  return (
    <tr>
      <td
        colSpan={columns}
        className='border-y border-(--c-line-soft) bg-(--c-bg) p-3 font-sans text-sm whitespace-normal'
      >
        <div className='max-w-3xl'>{content}</div>
      </td>
    </tr>
  );
}

function Split({ file, tools }: { file: FileDiff; tools: LineTools }): React.JSX.Element {
  const colours = useColours(file);
  return (
    <table className='w-full table-fixed border-collapse font-mono text-xs leading-5'>
      <colgroup>
        <col className='w-10' />
        <col />
        <col className='w-10' />
        <col />
      </colgroup>
      <tbody>
        {file.hunks.map((hunk, i) => {
          const pairs = pairsIn(hunk);
          const rows: { left?: DiffLine; right?: DiffLine }[] = [];
          for (const line of hunk.lines)
            if (line.op === ' ') rows.push({ left: line, right: line });
            else if (line.op === '-') rows.push({ left: line, right: pairs.get(line) });
            else if (!pairs.has(line)) rows.push({ right: line });
          return (
            <Fragment key={i}>
              <HunkRow hunk={hunk} columns={4} />
              {rows.map(({ left, right }, n) => {
                const line = right ?? left;
                if (!line) return null;
                const spot = spotOf(file.path, line);
                return (
                  <Fragment key={n}>
                    <tr className='group'>
                      <td className={cn(numCell, left ? NUM[left.op] : 'bg-(--c-muted)')}>{left?.before}</td>
                      <td className={cn(textCell, left ? CELL[left.op] : 'bg-(--c-muted)')}>
                        {left && (
                          <>
                            <span className='absolute left-2 select-none'>{left.op === '-' ? '-' : ''}</span>
                            <Text line={left} pair={pairs.get(left)} colours={colours} />
                          </>
                        )}
                      </td>
                      <td
                        className={cn(
                          numCell,
                          'border-l border-(--c-line-soft)',
                          right ? NUM[right.op] : 'bg-(--c-muted)'
                        )}
                      >
                        {right?.after}
                      </td>
                      <td className={cn(textCell, right ? CELL[right.op] : 'bg-(--c-muted)')}>
                        {right && (
                          <>
                            <Marker line={right} spot={spot} onAdd={tools.onAdd} />
                            <Text line={right} pair={pairs.get(right)} colours={colours} />
                          </>
                        )}
                      </td>
                    </tr>
                    <Below spot={spot} tools={tools} columns={4} />
                  </Fragment>
                );
              })}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** Five squares, green and red in the proportion of what changed. */
export function Squares({
  additions,
  deletions
}: {
  additions: number;
  deletions: number;
}): React.JSX.Element {
  const total = additions + deletions;
  const scale = total > 5 ? 5 / total : 1;
  const green = additions ? Math.max(1, Math.round(additions * scale)) : 0;
  const red = deletions ? Math.min(5 - green, Math.max(1, Math.round(deletions * scale))) : 0;
  return (
    <span className='inline-flex gap-px' aria-hidden>
      {Array.from({ length: 5 }, (_, i) => (
        <span
          key={i}
          className={cn(
            'size-2 rounded-[2px]',
            i < green ? 'bg-(--c-open-bg)' : i < green + red ? 'bg-(--c-danger)' : 'bg-(--c-line)'
          )}
        />
      ))}
    </span>
  );
}

const LARGE_DIFF = 600;
const STATUS = { added: 'File added', removed: 'File deleted', renamed: 'File renamed', modified: '' };

function FileCard({
  file,
  split,
  tools,
  href
}: {
  file: FileDiff;
  split: boolean;
  tools: LineTools;
  href?: (path: string) => string;
}): React.JSX.Element {
  const lines = file.hunks.reduce((n, hunk) => n + hunk.lines.length, 0);
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(lines < LARGE_DIFF);
  return (
    <section
      id={`diff-${file.path}`}
      className='scroll-mt-2 overflow-clip rounded-md border border-(--c-line)'
    >
      <header
        className={cn(
          'sticky top-0 z-2 flex min-h-11 items-center gap-2 bg-(--c-muted) px-2 text-xs',
          open && 'border-b border-(--c-line)'
        )}
      >
        <button
          type='button'
          aria-label={open ? 'Collapse file' : 'Expand file'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-(--c-fg2) hover:bg-(--c-hover)'
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} />
        </button>
        <span className='min-w-0 truncate font-mono' title={file.path}>
          {file.from && `${file.from} → `}
          {href && file.status !== 'removed' ? (
            <A to={href(file.path)} className='hover:text-(--c-link) hover:underline'>
              {file.path}
            </A>
          ) : (
            file.path
          )}
        </span>
        <Copy text={file.path} label='Copy file name' />
        <span className='ml-auto flex shrink-0 items-center gap-1.5 pr-1 font-semibold'>
          <span className='text-(--c-open)'>+{file.additions}</span>
          <span className='text-(--c-danger)'>-{file.deletions}</span>
          <Squares {...file} />
        </span>
      </header>
      {open &&
        (file.binary || !file.hunks.length ? (
          <p className='p-6 text-center text-sm text-(--c-fg2)'>
            {file.binary
              ? 'Binary file not shown.'
              : STATUS[file.status] || 'No changes in the text of this file.'}
          </p>
        ) : !all ? (
          <div className='p-8 text-center text-sm'>
            <Button look='invisible' className='text-(--c-link)!' onClick={() => setAll(true)}>
              Load diff
            </Button>
            <p className='mt-1 text-xs text-(--c-fg2)'>Large diffs are not rendered by default.</p>
          </div>
        ) : split ? (
          <Split file={file} tools={tools} />
        ) : (
          <Unified file={file} tools={tools} />
        ))}
    </section>
  );
}

const STATE_ICON = {
  added: 'diff-added',
  removed: 'diff-removed',
  renamed: 'diff-renamed',
  modified: 'diff-modified'
} as const;
const STATE_COLOR = {
  added: 'text-(--c-open)',
  removed: 'text-(--c-danger)',
  renamed: 'text-(--c-fg2)',
  modified: 'text-(--c-attention)'
};

/** Everything that changed, with the list of files on top and beside. */
export function DiffView({
  files,
  href,
  ...tools
}: LineTools & { files: FileDiff[]; href?: (path: string) => string }): React.JSX.Element {
  const [split, setSplit] = useState(false);
  const [listed, setListed] = useState(false);
  const additions = files.reduce((n, file) => n + file.additions, 0);
  const deletions = files.reduce((n, file) => n + file.deletions, 0);
  const jump = (path: string): void => {
    document.getElementById(`diff-${path}`)?.scrollIntoView({ block: 'start' });
  };
  if (!files.length)
    return (
      <p className='rounded-md border border-(--c-line) p-8 text-center text-sm text-(--c-fg2)'>
        There isn’t anything to compare.
      </p>
    );
  return (
    <div>
      <div className='mb-3 flex flex-wrap items-center gap-2 text-sm'>
        <button
          type='button'
          aria-expanded={listed}
          onClick={() => setListed(!listed)}
          className='cursor-pointer text-left'
        >
          Showing{' '}
          <b className='font-semibold text-(--c-link)'>
            {files.length} changed {files.length === 1 ? 'file' : 'files'}
          </b>{' '}
          with{' '}
          <b className='font-semibold'>
            {additions} {additions === 1 ? 'addition' : 'additions'}
          </b>{' '}
          and{' '}
          <b className='font-semibold'>
            {deletions} {deletions === 1 ? 'deletion' : 'deletions'}
          </b>
          .
        </button>
        {tools.onAdd && (
          <span className='hidden text-xs text-(--c-fg2) pointer-coarse:inline'>
            Tap a line to comment on it.
          </span>
        )}
        <span className='ml-auto hidden @3xl:block'>
          <Segments
            label='Diff layout'
            value={split ? 'split' : 'unified'}
            onChange={(id) => setSplit(id === 'split')}
            options={[
              { id: 'split', label: 'Split' },
              { id: 'unified', label: 'Unified' }
            ]}
          />
        </span>
      </div>
      {listed && (
        <ul className='mb-4 rounded-md border border-(--c-line) py-1 text-xs'>
          {files.map((file) => (
            <li key={file.path}>
              <button
                type='button'
                onClick={() => jump(file.path)}
                className='flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left hover:bg-(--c-muted)'
              >
                <Icon name={STATE_ICON[file.status]} className={STATE_COLOR[file.status]} />
                <span className='min-w-0 flex-1 truncate font-mono'>{file.path}</span>
                <span className='text-(--c-open)'>+{file.additions}</span>
                <span className='text-(--c-danger)'>-{file.deletions}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className='grid gap-4'>
        {files.map((file) => (
          <FileCard key={file.path} file={file} split={split} tools={tools} href={href} />
        ))}
      </div>
    </div>
  );
}
