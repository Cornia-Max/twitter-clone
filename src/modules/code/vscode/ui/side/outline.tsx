import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { timeAgo } from '@/ui/format';
import { keyFor, useDisk } from '../../engine/docs';
import { relative } from '../../engine/folders';
import { history } from '../../engine/git';
import { useScm } from '../../engine/scm';
import { code, live } from '../../engine/state';
import { symbolsOf } from '../../engine/symbols';
import { activePath, openFile, openTab } from '../../engine/tabs';
import { Icon } from '../icon';
import { SYMBOL } from '../symbol';
import { useSettled } from '../use';
import { Section } from './section';
import type { LogEntry } from '../../engine/git';
import type { Folder } from '../../engine/types';

const useFront = (): string | null => {
  code.use((s) => ({ layouts: s.layouts, folder: s.folder }));
  return activePath();
};

function Symbols({ folder, path }: { folder: Folder; path: string }): React.JSX.Element {
  const file = useDisk(folder.volume, path);
  const { draft } = code.use((s) => ({ draft: s.drafts[keyFor(folder.volume, path)] }));
  const { line } = live.use((s) => ({ line: s.cursor?.line ?? 0 }));
  const text = useSettled(draft?.text ?? file?.text ?? '', 300);
  const symbols = useMemo(() => symbolsOf(path, text), [path, text]);
  const current = symbols.findLast((symbol) => symbol.line <= line);
  if (!symbols.length)
    return (
      <p className='px-5 py-2 text-[13px]'>
        No symbols found in document ‘{path.slice(path.lastIndexOf('/') + 1)}’
      </p>
    );
  return (
    <div className='pb-2'>
      {symbols.map((symbol, i) => (
        <button
          key={i}
          type='button'
          onClick={() => openFile(path, { line: symbol.line, column: symbol.column, preview: true })}
          style={{ paddingLeft: 20 + symbol.depth * 10 }}
          className={cn(
            'flex h-[22px] w-full items-center gap-1.5 pr-3 text-left text-[13px] pointer-coarse:h-9',
            symbol === current ? 'bg-(--v-select)' : 'hover:bg-(--v-hover)'
          )}
        >
          <Icon name={SYMBOL[symbol.kind][0]} className={SYMBOL[symbol.kind][1]} />
          <span className='truncate'>{symbol.name}</span>
        </button>
      ))}
    </div>
  );
}
export function Outline({ folder }: { folder: Folder }): React.JSX.Element {
  const path = useFront();
  return (
    <Section title='Outline' start={false}>
      {path ? (
        <Symbols key={path} folder={folder} path={path} />
      ) : (
        <p className='px-5 py-2 text-[13px]'>The active editor cannot provide outline information.</p>
      )}
    </Section>
  );
}

function Commits({ folder, path }: { folder: Folder; path: string }): React.JSX.Element {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  const state = useScm(folder);
  useEffect(() => {
    let alive = true;
    if (state) void history(folder, relative(folder, path)).then((found) => alive && setLog(found));
    return () => {
      alive = false;
    };
  }, [folder, path, state]);
  if (state === null || (log && !log.length))
    return <p className='px-5 py-2 text-[13px]'>No timeline information was provided.</p>;
  return (
    <div className='pb-2'>
      {state &&
        state.changes.concat(state.staged).some((change) => relative(folder, path) === change.path) && (
          <button
            type='button'
            onClick={() =>
              openTab({
                kind: 'diff',
                path,
                from: 'HEAD',
                to: '',
                label: 'Uncommitted Changes',
                preview: true
              })
            }
            className='flex h-[22px] w-full items-center gap-1.5 px-5 text-left text-[13px] hover:bg-(--v-hover) pointer-coarse:h-9'
          >
            <Icon name='edit' />
            Uncommitted Changes
          </button>
        )}
      {log?.map((entry) => (
        <button
          key={entry.sha}
          type='button'
          title={`${entry.subject}\n${entry.author}`}
          onClick={() =>
            openTab({
              kind: 'diff',
              path,
              from: entry.parents[0] ?? entry.sha,
              to: entry.sha,
              label: entry.sha.slice(0, 7),
              preview: true
            })
          }
          className='flex h-[22px] w-full items-center gap-1.5 px-5 text-left text-[13px] hover:bg-(--v-hover) pointer-coarse:h-9'
        >
          <Icon name='git-commit' />
          <span className='min-w-0 flex-1 truncate'>{entry.subject}</span>
          <span className='shrink-0 text-xs text-(--v-dim)'>{timeAgo(entry.at, { style: 'short' })}</span>
        </button>
      ))}
    </div>
  );
}
export function Timeline({ folder }: { folder: Folder }): React.JSX.Element {
  const path = useFront();
  return (
    <Section title='Timeline' start={false}>
      {path ? (
        <Commits key={path} folder={folder} path={path} />
      ) : (
        <p className='px-5 py-2 text-[13px]'>The active editor cannot provide timeline information.</p>
      )}
    </Section>
  );
}
