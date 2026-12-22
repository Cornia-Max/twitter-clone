import { memo, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { Menu } from '@/ui/menu';
import { fullDate } from '@/ui/format';
import { sectionCells, sectionLevel } from '../engine/cells';
import { colab } from '../engine/store';
import { runCells } from './commands';
import styles from './colab.module.css';
import { useDoc, useKernel, useNotebook, useView } from './context';
import { CellEditor } from './editor';
import { Icon } from './icons';
import { Outputs } from './outputs';
import { FOCUS, IconButton, MENU, MENU_ITEM, MENU_LINE } from './parts';
import { elapsed } from './status-bar';
import { TextCell } from './text-cell';
import type { MouseEvent } from 'react';
import type { MenuEntry } from '@/ui/menu';
import type { CellRun } from '../engine/document';
import type { Cell } from '../engine/nbformat';

interface ExecutionInfo {
  status: 'ok' | 'error';
  timestamp: number;
  elapsed: number;
  user?: { displayName?: string };
}

/** "[ ]" or the count at rest, a play button under the pointer, a turning ring while it runs. */
function RunButton({ cell, run, active }: { cell: Cell; run?: CellRun; active: boolean }): React.JSX.Element {
  const context = useNotebook();
  const running = run?.state === 'running';
  const queued = run?.state === 'queued';
  const info = cell.metadata.executionInfo as ExecutionInfo | undefined;
  const title = running
    ? `Interrupt execution (Ctrl+M I)`
    : info && cell.count !== null
      ? `Run cell (Ctrl+Enter)\nExecuted ${fullDate(info.timestamp)}${info.user?.displayName ? ` by ${info.user.displayName}` : ''}\nDuration: ${elapsed(info.elapsed)}`
      : 'Run cell (Ctrl+Enter)\nCell has not been executed in this session';
  return (
    <button
      type='button'
      aria-label={running || queued ? 'Interrupt execution' : 'Run cell'}
      title={title}
      onClick={(event) => {
        event.stopPropagation();
        if (running || queued) context.kernel.interrupt();
        else runCells(context, [cell.id]);
      }}
      className={cn('relative grid size-7 place-items-center rounded-full', FOCUS)}
    >
      {(running || queued) && (
        <svg viewBox='0 0 28 28' className={cn('absolute inset-0', running && styles.ring)} aria-hidden>
          <circle
            cx='14'
            cy='14'
            r='12.5'
            fill='none'
            stroke='var(--c-text)'
            strokeWidth='1.6'
            strokeDasharray={running ? '58 20' : '3 4'}
          />
        </svg>
      )}
      <span
        className={cn(
          'grid place-items-center rounded-full',
          running || queued ? 'size-5' : 'size-6',
          'bg-(--c-play) text-(--c-on-play)',
          !active &&
            !running &&
            !queued &&
            '@3xl:opacity-0 @3xl:group-focus-within/cell:opacity-100 @3xl:group-hover/cell:opacity-100'
        )}
      >
        <Icon name={running || queued ? 'stop' : 'playSolid'} size={running || queued ? 14 : 16} />
      </span>
    </button>
  );
}

function Elapsed({ run }: { run: CellRun }): React.JSX.Element {
  const now = useNow(1000);
  return <>{elapsed(now - (run.startedAt ?? now))}</>;
}

function CellToolbar({ cell }: { cell: Cell }): React.JSX.Element {
  const { view, commands } = useNotebook();
  const editing = useView((s) => s.editing === cell.id);
  const all = commands();
  const entry = (id: keyof typeof all): MenuEntry => ({
    label: all[id].label,
    hint: all[id].keys,
    onSelect: () => commands()[id].run(),
    disabled: all[id].disabled
  });
  return (
    <div
      role='toolbar'
      aria-label='Cell actions'
      className='absolute -top-5.5 right-2 z-10 flex h-8 @3xl:-top-4 rounded-lg bg-(--c-raised) shadow-[0_1px_3px_1px_rgb(0_0_0/0.15),0_1px_2px_rgb(0_0_0/0.3)] @3xl:right-4'
    >
      <IconButton
        icon='arrowUp'
        label='Move cell up (Ctrl+M K)'
        disabled={all.moveUp.disabled}
        onClick={all.moveUp.run}
      />
      <IconButton
        icon='arrowDown'
        label='Move cell down (Ctrl+M J)'
        disabled={all.moveDown.disabled}
        onClick={all.moveDown.run}
      />
      {cell.type !== 'code' && (
        <IconButton
          icon={editing ? 'eye' : 'edit'}
          label={editing ? 'Close editor' : 'Edit cell'}
          onClick={() => (editing ? view.leave() : view.edit(cell.id))}
        />
      )}
      <IconButton icon='delete' label='Delete cell (Ctrl+M D)' onClick={() => view.remove()} />
      <Menu
        align='end'
        label='More cell actions'
        className={MENU}
        itemClassName={MENU_ITEM}
        dividerClassName={MENU_LINE}
        trigger={<IconButton icon='more' label='More cell actions' />}
        items={[
          ...(cell.type === 'code'
            ? [entry('runFocused'), entry('runAfter'), 'divider' as const]
            : sectionLevel(cell) !== null
              ? [entry('runSection'), 'divider' as const]
              : []),
          entry('cut'),
          entry('copy'),
          entry('paste'),
          'divider',
          entry(cell.type === 'code' ? 'toText' : 'toCode'),
          entry('split'),
          entry('merge'),
          'divider',
          entry('comment'),
          {
            ...(entry('gemini') as object),
            label: 'Ask Gemini about this cell',
            onSelect: () => view.set({ right: 'gemini' })
          },
          'divider',
          entry('addCodeAbove'),
          cell.type === 'code' && {
            label: 'Clear output',
            disabled: !cell.outputs.length,
            onSelect: () => view.doc.clearOutputs([cell.id])
          }
        ]}
      />
    </div>
  );
}

/** "+ Code" and "+ Text" between two cells. */
export function InsertHere({ at }: { at: number }): React.JSX.Element {
  const { view } = useNotebook();
  const add = (type: 'code' | 'markdown'): void => view.edit(view.insertAt(at, type));
  const button =
    'flex h-6 items-center gap-1 rounded border border-(--c-line) bg-(--c-card) pr-2 pl-1 text-xs hover:bg-(--c-bar)';
  return (
    <div className='group/insert absolute inset-x-0 -bottom-3 z-[5] flex h-6 items-center justify-center gap-2 opacity-0 transition-opacity focus-within:opacity-100 hover:opacity-100'>
      <span className='pointer-events-none absolute inset-x-0 h-px bg-(--c-line)' />
      <button type='button' className={cn('relative', button, FOCUS)} onClick={() => add('code')}>
        <Icon name='add' size={16} /> Code
      </button>
      <button type='button' className={cn('relative', button, FOCUS)} onClick={() => add('markdown')}>
        <Icon name='add' size={16} /> Text
      </button>
    </div>
  );
}

/** Editors are heavy: those far outside of the window wait as plain text until they come near. */
function useNear(): [React.RefObject<HTMLDivElement | null>, boolean] {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !box.current) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), {
      rootMargin: '900px 0px'
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [near]);
  return [box, near];
}

function CodeCell({ cell, active }: { cell: Cell; active: boolean }): React.JSX.Element {
  const { view } = useNotebook();
  const run = useDoc((s) => s.runs[cell.id]);
  const hidden = useView((s) => s.hiddenOutputs.includes(cell.id));
  const asksFiles = useKernel((s) => s.question?.kind === 'upload' && s.question.cellId === cell.id);
  const fontSize = colab.use((s) => s.settings.fontSize);
  const [box, near] = useNear();
  const busy = run?.state === 'running';
  const shows = cell.outputs.length > 0 || run?.asking || asksFiles;
  const info = cell.metadata.executionInfo as ExecutionInfo | undefined;
  return (
    <div ref={box} className='relative'>
      <div className='absolute top-[9px] -left-9 hidden w-8 text-center text-xs text-(--c-quiet) tabular-nums @3xl:block'>
        {busy ? (
          <Elapsed run={run} />
        ) : (
          <>
            [{cell.count ?? ' '}]
            {info && cell.count !== null && (
              <span className='mt-0.5 flex flex-col items-center text-[10px] leading-3'>
                <Icon
                  name={info.status === 'ok' ? 'check' : 'warning'}
                  size={14}
                  className={info.status === 'ok' ? 'text-(--c-ok)' : 'text-(--c-error)'}
                />
                {elapsed(info.elapsed)}
              </span>
            )}
          </>
        )}
      </div>
      <div
        className={cn(
          'min-w-0 overflow-visible rounded-lg border',
          active ? 'border-(--c-link) shadow-[0_0_0_1px_var(--c-link)]' : 'border-(--c-line)'
        )}
      >
        <div className='flex min-w-0'>
          <div className='flex w-10 shrink-0 flex-col items-center pt-1.5 @3xl:w-[42px]'>
            <RunButton cell={cell} run={run} active={active} />
            <span className='mt-0.5 text-[10px] text-(--c-quiet) @3xl:hidden'>
              {busy ? <Elapsed run={run} /> : `[${cell.count ?? ' '}]`}
            </span>
          </div>
          <div className='min-w-0 flex-1 pr-2'>
            {near ? (
              <CellEditor cell={cell} />
            ) : (
              <pre
                className='overflow-hidden px-1.5 py-[10px] font-mono'
                style={{ fontSize, lineHeight: 1.36 }}
              >
                {cell.source || ' '}
              </pre>
            )}
          </div>
        </div>
        {shows && (
          <div className='group/output relative border-t border-(--c-soft)'>
            <button
              type='button'
              aria-label={hidden ? 'Show output' : 'Hide output'}
              aria-expanded={!hidden}
              onClick={() => view.toggleOutput(cell.id)}
              className={cn(
                'absolute top-1 -left-8 hidden size-6 place-items-center rounded-full hover:bg-(--c-hover) @3xl:grid',
                FOCUS
              )}
            >
              <Icon name={hidden ? 'right' : 'down'} size={20} />
            </button>
            {hidden ? (
              <button
                type='button'
                onClick={() => view.toggleOutput(cell.id)}
                className={cn('px-11 py-2 text-sm text-(--c-quiet) hover:underline', FOCUS)}
              >
                Show hidden output
              </button>
            ) : (
              <div className='flex min-w-0'>
                <div className='hidden w-[42px] shrink-0 pt-1 text-center @3xl:block'>
                  <Menu
                    label='Output actions'
                    className={cn(MENU, 'w-[260px]')}
                    itemClassName={MENU_ITEM}
                    trigger={
                      <IconButton
                        icon='moreHorizontal'
                        label='Output actions'
                        box={24}
                        className='mx-auto opacity-0 group-hover/output:opacity-100 focus:opacity-100'
                      />
                    }
                    items={[
                      {
                        label: 'Show/hide output',
                        hint: 'Ctrl+M O',
                        onSelect: () => view.toggleOutput(cell.id)
                      },
                      { label: 'Clear output', onSelect: () => view.doc.clearOutputs([cell.id]) }
                    ]}
                  />
                </div>
                <div className='min-w-0 flex-1 px-2 py-2 @3xl:px-1 @3xl:pr-2'>
                  <Outputs cellId={cell.id} outputs={cell.outputs} run={run} />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export const CellBox = memo(function CellBox({
  id,
  at
}: {
  id: string;
  at: number;
}): React.JSX.Element | null {
  const { doc, view } = useNotebook();
  const cell = useDoc((s) => s.cells.find((item) => item.id === id));
  const { selected, current, editing, collapsed, many } = useView((s) => ({
    selected: s.selected.includes(id),
    current: s.current === id,
    editing: s.editing === id,
    collapsed: s.collapsed.includes(id),
    many: s.selected.length > 1
  }));
  const comments = colab.use(
    (s) => s.comments[doc.key]?.filter((item) => item.cellId === id && !item.resolved).length ?? 0
  );
  if (!cell) return null;
  const code = cell.type === 'code';
  const level = code ? null : sectionLevel(cell);

  const press = (event: MouseEvent): void => {
    view.select(id, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'only');
  };
  return (
    <div
      data-cell={id}
      role='article'
      aria-label={code ? 'Code cell' : 'Text cell'}
      tabIndex={current ? 0 : -1}
      onMouseDown={press}
      onDoubleClick={() => !code && !editing && view.edit(id)}
      className={cn('group/cell relative scroll-mt-6 rounded-lg outline-none', code ? 'my-3' : 'my-1')}
    >
      {many && selected && (
        <span className='pointer-events-none absolute inset-0 rounded-lg bg-(--c-link)/8' />
      )}
      {level !== null && (
        <button
          type='button'
          aria-label={collapsed ? 'Expand section' : 'Collapse section'}
          aria-expanded={!collapsed}
          onClick={() => view.toggleSection(id)}
          className={cn(
            'absolute top-4 -left-8 hidden size-6 place-items-center rounded-full hover:bg-(--c-hover) @3xl:grid',
            FOCUS
          )}
        >
          <Icon name={collapsed ? 'right' : 'down'} size={20} />
        </button>
      )}
      {code ? (
        <CodeCell cell={cell} active={current && selected} />
      ) : (
        <TextCell cell={cell} active={current && selected} editing={editing} />
      )}
      {collapsed && level !== null && <Folded id={id} />}
      {comments > 0 && (
        <button
          type='button'
          aria-label={`${comments} comment${comments === 1 ? '' : 's'}`}
          onClick={() => view.set({ right: 'comments' })}
          className='absolute top-1 right-1 flex h-6 items-center gap-1 rounded-full bg-[#fff0c2] px-2 text-xs text-[#5c3b00]'
        >
          <Icon name='comment' size={14} /> {comments}
        </button>
      )}
      {current && selected && <CellToolbar cell={cell} />}
      <InsertHere at={at + 1} />
    </div>
  );
});

function Folded({ id }: { id: string }): React.JSX.Element {
  const { view } = useNotebook();
  const count = useDoc((s) => sectionCells(s.cells, id).length);
  return (
    <button
      type='button'
      onClick={() => view.toggleSection(id)}
      className={cn(
        'mx-2.5 mb-2 flex h-8 items-center gap-2 rounded text-sm text-(--c-quiet) hover:underline',
        FOCUS
      )}
    >
      <Icon name='right' size={18} /> {count} cell{count === 1 ? '' : 's'} hidden
    </button>
  );
}
