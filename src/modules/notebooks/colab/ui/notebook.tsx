import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { onBack } from '@/os/api';
import { onView } from '../engine/helpers';
import { kernelOf } from '../engine/kernel';
import { colab, touchRecent } from '../engine/store';
import { clock } from '@/kernel/clock';
import { sectionCells } from '../engine/cells';
import { BottomPanel } from './bottom';
import { CellBox, InsertHere } from './cell';
import { buildCommands, keyListener } from './commands';
import { NotebookContext, useDoc, useKernel, useNotebook, useView } from './context';
import { Dialogs } from './dialogs';
import { Header } from './header';
import { Icon } from './icons';
import { CommentsPanel } from './panels/comments';
import { ExecutedPanel } from './panels/executed';
import { FilePanel } from './panels/file';
import { FilesPanel } from './panels/files';
import { FindPanel } from './panels/find';
import { GeminiPanel } from './panels/gemini';
import { ResourcesPanel } from './panels/resources';
import { SecretsPanel } from './panels/secrets';
import { SnippetsPanel } from './panels/snippets';
import { TocPanel } from './panels/toc';
import { DataPanel } from './panels/variables';
import { FOCUS, IconButton, Pill } from './parts';
import { Rail } from './rail';
import { StatusBar } from './status-bar';
import { Toolbar } from './toolbar';
import { viewOf } from './view';
import { Walkers } from './walkers';
import type { NotebookDocument } from '../engine/document';
import type { NotebookContextValue } from './context';

const LEFT = {
  toc: TocPanel,
  find: FindPanel,
  snippets: SnippetsPanel,
  variables: DataPanel,
  secrets: SecretsPanel,
  files: FilesPanel
};
const RIGHT = {
  resources: ResourcesPanel,
  gemini: GeminiPanel,
  comments: CommentsPanel,
  executed: ExecutedPanel
};

function Snackbar(): React.JSX.Element {
  const { view } = useNotebook();
  const snack = useView((s) => s.snack);
  return (
    <div
      role='status'
      className='pointer-events-none absolute inset-x-3 bottom-26 z-40 flex @3xl:bottom-12 @3xl:left-6'
    >
      {snack && (
        <div className='pointer-events-auto flex min-h-12 max-w-full items-center gap-2 rounded bg-[#303030] pr-2 pl-4 text-sm text-[#f2f2f2] shadow-lg'>
          <span className='min-w-0 py-2'>{snack.text}</span>
          {snack.action && (
            <button
              type='button'
              className={cn('h-9 shrink-0 rounded px-2 font-medium text-[#a8c7fa]', FOCUS)}
              onClick={() => {
                snack.action?.run();
                view.set({ snack: null });
              }}
            >
              {snack.action.label}
            </button>
          )}
          <IconButton
            icon='close'
            label='Dismiss'
            className='text-inherit'
            onClick={() => view.set({ snack: null })}
          />
        </div>
      )}
    </div>
  );
}

const NOTICES = {
  reloaded:
    'The page was loaded again. The runtime and its files are still there, but Python started fresh: run your cells again.',
  crashed: 'Your session crashed. Python was started again; files are kept, variables are gone.',
  restarted: 'Session restarted. Variables are gone, files are kept.'
};
function Notice(): React.JSX.Element | null {
  const { kernel } = useNotebook();
  const notice = useKernel((s) => s.notice);
  if (!notice) return null;
  return (
    <div
      role='status'
      className='mx-2 mb-2 flex shrink-0 items-center gap-3 rounded-xl bg-(--c-tonal) py-1.5 pr-1.5 pl-4 text-sm text-(--c-on-tonal) @3xl:mx-3'
    >
      <Icon name='info' size={20} className='shrink-0' />
      <span className='min-w-0 flex-1'>{NOTICES[notice]}</span>
      <IconButton icon='close' label='Dismiss' className='text-inherit' onClick={kernel.dismissNotice} />
    </div>
  );
}

function Cells(): React.JSX.Element {
  const { doc, view, kernel, commands } = useNotebook();
  const cells = useDoc((s) => s.cells);
  const collapsed = useView((s) => s.collapsed);
  const scroller = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => {
    const hidden = new Set(collapsed.flatMap((id) => sectionCells(cells, id).map((cell) => cell.id)));
    return cells.map((cell, at) => ({ id: cell.id, at })).filter(({ id }) => !hidden.has(id));
  }, [cells, collapsed]);

  useLayoutEffect(() => {
    view.attach(scroller.current);
    return () => view.attach(null);
  }, [view]);
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    const listener = keyListener(view, commands);
    const surface = box.closest('[data-colab]') ?? box;
    surface.addEventListener('keydown', listener as EventListener, true);
    // Shortcuts work right away, unless the player is typing somewhere else.
    const first = box.querySelector<HTMLElement>('[data-cell]');
    if (document.activeElement === document.body) first?.focus({ preventScroll: true });
    return () => surface.removeEventListener('keydown', listener as EventListener, true);
  }, [view, commands]);
  useEffect(() => kernel.resume(), [kernel]);

  return (
    <div
      ref={scroller}
      data-notebook-scroller
      onScroll={(event) => view.scrolled(event.currentTarget.scrollTop)}
      className='h-full overflow-y-auto overscroll-contain px-2 pt-6 pb-40 @3xl:pr-3 @3xl:pl-[52px]'
    >
      <div className='relative'>
        <div className='relative h-0'>
          <InsertHere at={0} />
        </div>
        {shown.map(({ id, at }) => (
          <CellBox key={id} id={id} at={at} />
        ))}
        {cells.length === 0 && (
          <p className='py-8 text-center text-sm text-(--c-quiet)'>
            This notebook has no cells. Add one with + Code or + Text.
          </p>
        )}
      </div>
      <button
        type='button'
        tabIndex={-1}
        aria-label='Add a code cell at the end'
        className='block h-24 w-full cursor-default'
        onDoubleClick={() => view.edit(view.insertAt(doc.get().cells.length, 'code'))}
      />
    </div>
  );
}

function Layout(): React.JSX.Element {
  const { view, doc, kernel } = useNotebook();
  const { left, right, file } = useView((s) => ({ left: s.left, right: s.right, file: s.file }));
  const Left = left && LEFT[left];
  const Right = right && right !== 'file' ? RIGHT[right] : null;
  useEffect(
    () =>
      onBack(() => {
        const state = view.get();
        // Only what covers the notebook wants to be closed first.
        const covered = view.root ? view.root.clientWidth < 700 : false;
        if (!covered || (!state.left && !state.right)) return false;
        view.set({ left: null, right: null });
        return true;
      }),
    [view]
  );
  // files.view(path) in a cell opens the file next to the notebook.
  useEffect(
    () =>
      onView((path, key) => {
        const volume = kernel.get().runtime?.volume;
        if (volume && key === doc.key)
          view.set({
            right: 'file',
            file: { volume, path: path.replace(/^\/(content|workspace)(?=\/)/, '') }
          });
      }),
    [doc, kernel, view]
  );
  const cover = 'absolute inset-0 z-20 flex min-w-0 flex-col overflow-hidden';
  return (
    <div className='relative flex h-full flex-col bg-(--c-page) text-(--c-text)'>
      <Header />
      <Notice />
      <Toolbar />
      <div className='relative flex min-h-0 flex-1 gap-2 @3xl:mt-2 @3xl:px-3'>
        <div className='hidden @3xl:block'>
          <Rail />
        </div>
        {Left && (
          <aside
            className={cn(
              cover,
              'bg-(--c-bar) @3xl:static @3xl:mb-2 @3xl:w-[315px] @3xl:shrink-0 @3xl:rounded-3xl'
            )}
          >
            <Left />
          </aside>
        )}
        <main className='relative min-w-0 flex-1 bg-(--c-card) @3xl:rounded-t-[28px]'>
          <Walkers />
          <Cells />
        </main>
        {right && (
          <aside
            className={cn(
              cover,
              'bg-(--c-card) @3xl:left-auto @3xl:mb-2 @3xl:w-[340px] @3xl:rounded-3xl @3xl:shadow-xl @5xl:static @5xl:shrink-0 @5xl:shadow-none',
              right === 'file' && '@5xl:w-[42%]'
            )}
          >
            {Right && <Right />}
            {right === 'file' && file && (
              <FilePanel key={`${file.volume}:${file.path}`} volume={file.volume} path={file.path} />
            )}
          </aside>
        )}
      </div>
      <BottomPanel />
      <StatusBar />
      <Snackbar />
      <Dialogs />
    </div>
  );
}

export function NotebookScreen({
  doc,
  theme,
  navigate,
  greet
}: {
  doc: NotebookDocument;
  theme: 'light' | 'dark';
  navigate: NotebookContextValue['navigate'];
  greet: boolean;
}): React.JSX.Element {
  const kernel = kernelOf(doc);
  const view = viewOf(doc, kernel);
  // Built when asked, from what is true at that moment.
  const commands = useCallback(
    () => buildCommands({ doc, kernel, view, navigate }),
    [doc, kernel, view, navigate]
  );
  const value = useMemo(
    () => ({ doc, kernel, view, theme, navigate, commands }),
    [doc, kernel, view, theme, navigate, commands]
  );
  useEffect(() => {
    if (!doc.key.startsWith('gallery:')) touchRecent(doc.key, doc.get().title, clock.now());
  }, [doc]);
  useEffect(() => {
    if (greet && colab.get().recents.length) view.open('open', 'recent');
  }, [greet, view]);
  return (
    <NotebookContext value={value}>
      <Layout />
    </NotebookContext>
  );
}

export function Trouble({
  title,
  text,
  action
}: {
  title: string;
  text: string;
  action?: { label: string; run: () => void };
}): React.JSX.Element {
  return (
    <div className='grid h-full place-content-center justify-items-center gap-3 bg-(--c-page) p-8 text-center text-(--c-text)'>
      <h1 className='text-2xl'>{title}</h1>
      <p className='max-w-md text-sm leading-6 text-(--c-quiet)'>{text}</p>
      {action && (
        <Pill className='mt-2' onClick={action.run}>
          {action.label}
        </Pill>
      )}
    </div>
  );
}
