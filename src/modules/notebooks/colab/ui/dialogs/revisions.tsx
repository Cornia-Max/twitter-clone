import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { vfs } from '@/kernel/vfs';
import { countChanges, diffLines, hunksOf } from '@/ui/diff';
import { bytes, fullDate } from '@/ui/format';
import { compareCells } from '../../engine/cells';
import { REVISIONS, revisionsOf } from '../../engine/document';
import { parseNotebook } from '../../engine/nbformat';
import { drivePath } from '../../engine/store';
import { useNotebook } from '../context';
import { FOCUS, Note, Pill } from '../parts';
import { Frame } from './frame';
import type { CellChange } from '../../engine/cells';
import type { Cell } from '../../engine/nbformat';

const SIGN = { same: ' ', added: '+', removed: '-' };
const TINT = {
  same: '',
  added: 'bg-[color-mix(in_srgb,#34a853_22%,transparent)]',
  removed: 'bg-[color-mix(in_srgb,#ea4335_22%,transparent)]'
};

function Change({ before, after }: CellChange): React.JSX.Element {
  const lines = useMemo(() => diffLines(before?.source ?? '', after?.source ?? ''), [before, after]);
  const { added, removed } = countChanges(lines);
  const cell = after ?? before;
  return (
    <li className='mb-3 overflow-hidden rounded border border-(--c-soft)'>
      <p className='flex gap-2 bg-(--c-bar) px-3 py-1 text-xs text-(--c-quiet)'>
        <span className='flex-1'>
          {cell?.type === 'code' ? 'Code' : 'Text'} cell
          {!before ? ' added' : !after ? ' deleted' : ''}
        </span>
        <span className='text-[#188038] dark:text-[#81c995]'>+{added}</span>
        <span className='text-[#d93025] dark:text-[#f28b82]'>-{removed}</span>
      </p>
      {hunksOf(lines).map((hunk, i) => (
        <div key={i} className='overflow-x-auto font-mono text-xs leading-5'>
          {hunk.skipped > 0 && <p className='px-3 text-(--c-faint)'>{hunk.skipped} unchanged lines</p>}
          {hunk.lines.map((line, n) => (
            <pre key={n} className={cn('px-3 whitespace-pre-wrap', TINT[line.kind])}>
              {SIGN[line.kind]} {line.text}
            </pre>
          ))}
        </div>
      ))}
    </li>
  );
}

/** Every version of a notebook in Drive, and what was different then. */
export function RevisionsDialog(): React.JSX.Element {
  const { doc, view } = useNotebook();
  const close = (): void => view.set({ dialog: null });
  const path = drivePath(doc.key) ?? '';
  const [list, setList] = useState<{ path: string; at: number; size: number }[] | null>(null);
  const [chosen, setChosen] = useState(0);
  const [versions, setVersions] = useState<{ before: Cell[]; after: Cell[] } | null>(null);
  useEffect(() => void revisionsOf(path).then(setList), [path]);
  const item = list?.[chosen];
  const older = list?.[chosen + 1];
  useEffect(() => {
    if (!item) return;
    let alive = true;
    const read = async (file?: { path: string }): Promise<Cell[]> =>
      file ? parseNotebook(await vfs.readText(REVISIONS, file.path)).cells : [];
    void Promise.all([read(older), read(item)]).then(
      ([before, after]) => alive && setVersions({ before, after })
    );
    return () => {
      alive = false;
    };
  }, [item, older]);
  const changes = useMemo(() => versions && compareCells(versions.before, versions.after), [versions]);
  return (
    <Frame
      title='Revision history'
      className='h-[640px] w-[900px]'
      buttons={
        <>
          <Pill tone='text' onClick={close}>
            Cancel
          </Pill>
          <Pill
            disabled={!item}
            onClick={() =>
              item &&
              void vfs.readText(REVISIONS, item.path).then((text) => {
                doc.restore(text);
                close();
                view.snack('Version restored', { label: 'Undo', run: () => doc.undo() });
              })
            }
          >
            Restore
          </Pill>
        </>
      }
    >
      {list?.length === 0 && (
        <Note>
          No versions yet. One is kept when you save with Ctrl+S, and every ten minutes while you work.
        </Note>
      )}
      {list && list.length > 0 && (
        <div className='flex flex-col gap-4 @2xl:flex-row'>
          <ul className='max-h-40 shrink-0 overflow-y-auto @2xl:max-h-none @2xl:w-56'>
            {list.map((revision, i) => (
              <li key={revision.path}>
                <button
                  type='button'
                  onClick={() => setChosen(i)}
                  className={cn(
                    'w-full rounded-lg px-3 py-2 text-left text-sm',
                    i === chosen ? 'bg-(--c-rail) text-(--c-on-rail)' : 'hover:bg-(--c-hover)',
                    FOCUS
                  )}
                >
                  {fullDate(revision.at)}
                  <span className='block text-xs opacity-75'>{bytes(revision.size)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className='min-w-0 flex-1'>
            <Note className='mb-2 text-xs'>
              {older ? `Compared with ${fullDate(older.at)}` : 'The first version that was kept'}
            </Note>
            {changes?.length === 0 && <Note>Only outputs or settings changed.</Note>}
            <ul>
              {changes?.map((change) => (
                <Change key={(change.after ?? change.before)?.id} {...change} />
              ))}
            </ul>
          </div>
        </div>
      )}
    </Frame>
  );
}
