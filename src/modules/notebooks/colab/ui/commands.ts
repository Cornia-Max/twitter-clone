import { currentAccount } from '@/world/accounts';
import { sectionCells, sectionLevel } from '../engine/cells';
import { copyToDrive } from '../engine/library';
import { saveDownload } from '../engine/helpers';
import { serializeNotebook, toPython } from '../engine/nbformat';
import { colab, drivePath, linkOf, routeOf, driveKey } from '../engine/store';
import type { NotebookDocument } from '../engine/document';
import type { Kernel } from '../engine/kernel';
import type { NotebookView } from './view';

export interface Command {
  label: string;
  /** 'Ctrl+M B' */
  keys?: string;
  run: () => void;
  disabled?: boolean;
  checked?: boolean;
  /** Left out of the command palette. */
  quiet?: boolean;
}

interface Tools {
  doc: NotebookDocument;
  kernel: Kernel;
  view: NotebookView;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const signedIn = (): boolean => currentAccount('google') !== null;

/** Runs cells after the checks a person would get: signed in, and warned about code from somebody else. */
export function runCells({ doc, kernel, view }: Omit<Tools, 'navigate'>, ids: string[]): void {
  if (!ids.length) return;
  if (!signedIn()) {
    view.open('sign-in');
    return;
  }
  kernel.run(ids);
  const hidden = view.get().hiddenOutputs.filter((id) => !ids.includes(id));
  if (hidden.length !== view.get().hiddenOutputs.length) view.set({ hiddenOutputs: hidden });
  if (doc.key.startsWith('github:') && !trusted.has(doc.key)) {
    trusted.add(doc.key);
    view.snack('This notebook was not written by Google. It runs on your runtime only.');
  }
}
const trusted = new Set<string>();

export const codeIds = (doc: NotebookDocument): string[] =>
  doc
    .get()
    .cells.filter((cell) => cell.type === 'code')
    .map(({ id }) => id);

export function buildCommands({ doc, kernel, view, navigate }: Tools) {
  const state = doc.get();
  const seen = view.get();
  const { phase, runtime } = kernel.get();
  const { current } = seen;
  const at = state.cells.findIndex(({ id }) => id === current);
  const inDrive = drivePath(doc.key) !== null;
  const run = (ids: string[]): void => runCells({ doc, kernel, view }, ids);
  const code = codeIds(doc);
  const chosen = (): string[] => view.chosen();
  const cell = state.cells[at];
  const needsSignIn = (action: () => void) => (): void => (signedIn() ? action() : view.open('sign-in'));
  const sections = state.cells.filter((item) => item.type === 'markdown' && sectionLevel(item) !== null);

  const copyDrive = needsSignIn(() => {
    void copyToDrive(state, state.title).then((path) => navigate(routeOf(driveKey(path))));
  });
  const editor = current ? view.editors.get(current) : undefined;

  return {
    /* file */
    newNotebook: { label: 'New notebook in Drive', run: needsSignIn(() => navigate('/new')) },
    openNotebook: {
      label: 'Open notebook',
      keys: 'Ctrl+O',
      run: () => view.open('open', signedIn() ? 'recent' : 'examples')
    },
    searchDrive: { label: 'Search notebooks in Drive', run: () => view.open('open', 'drive') },
    uploadNotebook: { label: 'Upload notebook', run: needsSignIn(() => view.open('open', 'upload')) },
    rename: {
      label: 'Rename',
      disabled: !inDrive,
      run: () => view.root?.querySelector<HTMLInputElement>('[data-notebook-name]')?.select()
    },
    copyToDrive: { label: 'Save a copy in Drive', run: copyDrive },
    copyToGitHub: { label: 'Save a copy in GitHub', run: () => view.open('github') },
    save: {
      label: 'Save',
      keys: 'Ctrl+S',
      run: () => {
        if (inDrive)
          void doc.save(true).then((ok) => {
            if (!ok) view.snack('The notebook could not be saved. Download it to be safe.');
          });
        else
          view.snack('Changes to this notebook are not saved.', {
            label: 'Save a copy in Drive',
            run: copyDrive
          });
      }
    },
    revisions: { label: 'Revision history', disabled: !inDrive, run: () => view.open('revisions') },
    info: { label: 'Notebook info', run: () => view.open('info') },
    downloadIpynb: {
      label: 'Download .ipynb',
      run: () => void saveDownload(ipynb(state.title), serializeNotebook(state))
    },
    downloadPy: {
      label: 'Download .py',
      run: () =>
        void saveDownload(
          `${ipynb(state.title)
            .replace(/\.ipynb$/, '')
            .replace(/\W+/g, '_')
            .toLowerCase()}.py`,
          toPython(state, ipynb(state.title), linkOf(doc.key))
        )
    },
    /* edit */
    undo: { label: 'Undo', keys: 'Ctrl+M Z', disabled: !state.canUndo, run: () => void doc.undo() },
    redo: { label: 'Redo', keys: 'Ctrl+Shift+Y', disabled: !state.canRedo, run: () => void doc.redo() },
    selectAll: { label: 'Select all cells', keys: 'Ctrl+Shift+A', run: () => view.selectAll() },
    cut: { label: 'Cut cell or selection', disabled: !current, run: () => view.cut() },
    copy: { label: 'Copy cell or selection', disabled: !current, run: () => view.copy() },
    paste: { label: 'Paste', run: () => view.paste() },
    deleteCells: {
      label: 'Delete selected cells',
      keys: 'Ctrl+M D',
      disabled: !current,
      run: () => view.remove()
    },
    find: { label: 'Find and replace', keys: 'Ctrl+H', run: () => view.set({ left: 'find' }) },
    notebookSettings: { label: 'Notebook settings', run: () => view.open('notebook-settings') },
    clearOutputs: {
      label: 'Clear all outputs',
      disabled: !state.cells.some((item) => item.outputs.length),
      run: () => doc.clearOutputs()
    },
    /* cells */
    moveUp: { label: 'Move cell up', keys: 'Ctrl+M K', disabled: at <= 0, run: () => doc.move(chosen(), -1) },
    moveDown: {
      label: 'Move cell down',
      keys: 'Ctrl+M J',
      disabled: at < 0 || at === state.cells.length - 1,
      run: () => doc.move(chosen(), 1)
    },
    toCode: { label: 'Convert to code cell', keys: 'Ctrl+M Y', run: () => doc.convert(chosen(), 'code') },
    toText: { label: 'Convert to text cell', keys: 'Ctrl+M M', run: () => doc.convert(chosen(), 'markdown') },
    merge: {
      label: 'Merge selected cells',
      keys: 'Ctrl+M /',
      disabled: seen.selected.length < 2,
      run: () => {
        const ids = chosen();
        doc.merge(ids);
        view.select(ids[0]);
      }
    },
    split: {
      label: 'Split cell at cursor',
      keys: 'Ctrl+M -',
      disabled: !editor,
      run: () => {
        if (current && editor) doc.split(current, editor.state.selection.main.head);
      }
    },
    comment: {
      label: 'Add a comment',
      keys: 'Ctrl+Alt+M',
      disabled: !current,
      run: () => view.set({ right: 'comments', commenting: current })
    },
    /* view */
    toc: {
      label: 'Table of contents',
      checked: seen.left === 'toc',
      run: () => view.set({ left: seen.left === 'toc' ? null : 'toc' })
    },
    executed: {
      label: 'Executed code history',
      checked: seen.right === 'executed',
      run: () => view.set({ right: seen.right === 'executed' ? null : 'executed' })
    },
    comments: {
      label: 'Comments',
      checked: seen.right === 'comments',
      run: () => view.set({ right: seen.right === 'comments' ? null : 'comments' })
    },
    collapseAll: {
      label: 'Collapse sections',
      keys: 'Ctrl+]',
      disabled: !sections.length,
      run: () => view.set({ collapsed: sections.map(({ id }) => id) })
    },
    expandAll: {
      label: 'Expand sections',
      keys: 'Ctrl+[',
      disabled: !seen.collapsed.length,
      run: () => view.set({ collapsed: [] })
    },
    toggleOutput: {
      label: 'Show/hide output',
      keys: 'Ctrl+M O',
      disabled: !cell?.outputs.length,
      run: () => current && view.toggleOutput(current)
    },
    toggleAllOutputs: {
      label: 'Show/hide all outputs',
      run: () => view.set({ hiddenOutputs: seen.hiddenOutputs.length ? [] : code })
    },
    lineNumbers: {
      label: 'Toggle line numbers',
      keys: 'Ctrl+M L',
      checked: colab.get().settings.lineNumbers,
      run: () => colab.set((s) => void (s.settings.lineNumbers = !s.settings.lineNumbers))
    },
    variables: {
      label: 'Variables',
      checked: seen.bottom === 'variables',
      run: () => view.set({ bottom: seen.bottom === 'variables' ? null : 'variables' })
    },
    terminal: {
      label: 'Terminal',
      checked: seen.bottom === 'terminal',
      run: () => view.set({ bottom: seen.bottom === 'terminal' ? null : 'terminal' })
    },
    files: {
      label: 'Files',
      checked: seen.left === 'files',
      run: () => view.set({ left: seen.left === 'files' ? null : 'files' })
    },
    secrets: {
      label: 'Secrets',
      checked: seen.left === 'secrets',
      run: () => view.set({ left: seen.left === 'secrets' ? null : 'secrets' })
    },
    header: {
      label: seen.headerHidden ? 'Show header' : 'Hide header',
      quiet: true,
      run: () => view.set({ headerHidden: !seen.headerHidden })
    },
    /* insert */
    addCode: { label: 'Code cell', keys: 'Ctrl+M B', run: () => void view.add('code') },
    addCodeAbove: { label: 'Code cell above', keys: 'Ctrl+M A', run: () => void view.add('code', 'above') },
    addText: { label: 'Text cell', run: () => void view.add('markdown') },
    addSection: {
      label: 'Section header cell',
      run: () => void view.add('markdown', 'below', '# New Section')
    },
    snippets: { label: 'Code snippets', keys: 'Ctrl+Alt+P', run: () => view.set({ left: 'snippets' }) },
    /* runtime */
    runAll: { label: 'Run all', keys: 'Ctrl+F9', disabled: !code.length, run: () => run(code) },
    runBefore: {
      label: 'Run before',
      keys: 'Ctrl+F8',
      disabled: at <= 0,
      run: () =>
        run(
          state.cells
            .slice(0, at)
            .filter((item) => item.type === 'code')
            .map(({ id }) => id)
        )
    },
    runFocused: {
      label: 'Run the focused cell',
      keys: 'Ctrl+Enter',
      disabled: cell?.type !== 'code',
      run: () => current && run([current])
    },
    runSelection: {
      label: 'Run selection',
      keys: 'Ctrl+Shift+Enter',
      disabled: !current,
      run: () => run(chosen().filter((id) => code.includes(id)))
    },
    runAfter: {
      label: 'Run cell and below',
      keys: 'Ctrl+F10',
      disabled: at < 0,
      run: () =>
        run(
          state.cells
            .slice(at)
            .filter((item) => item.type === 'code')
            .map(({ id }) => id)
        )
    },
    runSection: {
      label: 'Run cells in section',
      disabled: !cell || sectionLevel(cell) === null,
      run: () =>
        current &&
        run(
          sectionCells(state.cells, current)
            .filter((item) => item.type === 'code')
            .map(({ id }) => id)
        )
    },
    interrupt: {
      label: 'Interrupt execution',
      keys: 'Ctrl+M I',
      disabled: phase !== 'on',
      run: () => kernel.interrupt()
    },
    restart: {
      label: 'Restart session',
      keys: 'Ctrl+M .',
      disabled: phase !== 'on',
      run: () => view.open('restart')
    },
    restartRun: {
      label: 'Restart session and run all',
      disabled: phase !== 'on',
      run: () => void kernel.restart().then(() => run(code))
    },
    disconnect: {
      label: runtime?.custom ? 'Disconnect' : 'Disconnect and delete runtime',
      disabled: !runtime,
      run: () => view.open('delete-runtime')
    },
    factoryReset: {
      label: 'Factory reset runtime',
      disabled: !runtime || !!runtime.custom,
      run: () => view.open('factory-reset')
    },
    connect: {
      label: 'Connect to a hosted runtime',
      disabled: phase !== 'off',
      run: needsSignIn(() => void kernel.connect())
    },
    customVm: { label: 'Connect to a custom GPU VM', run: needsSignIn(() => view.open('custom-vm')) },
    runtimeType: { label: 'Change runtime type', run: needsSignIn(() => view.open('runtime-type')) },
    sessions: { label: 'Manage sessions', run: needsSignIn(() => view.open('sessions')) },
    resources: {
      label: 'View resources',
      checked: seen.right === 'resources',
      run: () => view.set({ right: seen.right === 'resources' ? null : 'resources' })
    },
    /* tools and help */
    palette: { label: 'Command palette', keys: 'Ctrl+Shift+P', quiet: true, run: () => view.open('palette') },
    settings: { label: 'Settings', run: () => view.open('settings', 'site') },
    shortcuts: { label: 'Keyboard shortcuts', keys: 'Ctrl+M H', run: () => view.open('shortcuts') },
    share: { label: 'Share', run: () => view.open('share') },
    gemini: { label: 'Ask Gemini', run: () => view.set({ right: 'gemini' }) },
    plans: { label: 'Buy compute units', run: () => navigate('/signup') }
  } satisfies Record<string, Command>;
}
export type CommandId = keyof ReturnType<typeof buildCommands>;

const ipynb = (title: string): string => (title.endsWith('.ipynb') ? title : `${title}.ipynb`);

/* ------------------------------------------------------- keys ------------------------------------------------------ */

const AFTER_CTRL_M: Record<string, CommandId> = {
  a: 'addCodeAbove',
  b: 'addCode',
  d: 'deleteCells',
  z: 'undo',
  i: 'interrupt',
  '.': 'restart',
  h: 'shortcuts',
  o: 'toggleOutput',
  l: 'lineNumbers',
  m: 'toText',
  y: 'toCode',
  k: 'moveUp',
  j: 'moveDown',
  '/': 'merge',
  '-': 'split',
  s: 'save'
};

/** Keys that work anywhere in the notebook. */
function commandFor(event: KeyboardEvent): CommandId | null {
  const mod = event.ctrlKey || event.metaKey;
  const key = event.key.toLowerCase();
  if (!mod) return null;
  if (event.altKey) return key === 'p' ? 'snippets' : key === 'm' ? 'comment' : null;
  if (event.shiftKey)
    return (
      ({ p: 'palette', a: 'selectAll', y: 'redo', enter: 'runSelection' } as Record<string, CommandId>)[
        key
      ] ?? null
    );
  return (
    (
      {
        s: 'save',
        o: 'openNotebook',
        h: 'find',
        f9: 'runAll',
        f8: 'runBefore',
        f10: 'runAfter',
        ']': 'collapseAll',
        '[': 'expandAll'
      } as Record<string, CommandId>
    )[key] ?? null
  );
}

/** Returns a listener for the capture phase, because the editors keep most keys to themselves. */
export function keyListener(
  view: NotebookView,
  commands: () => Record<CommandId, Command>
): (event: KeyboardEvent) => void {
  let armed = 0;
  const fire = (id: CommandId, event: KeyboardEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    const command = commands()[id];
    if (!command.disabled) command.run();
  };
  return (event) => {
    if (view.get().dialog) return;
    const mod = event.ctrlKey || event.metaKey;
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(event.key)) return;
    if (armed && event.timeStamp - armed < 2500) {
      armed = 0;
      const id = AFTER_CTRL_M[event.key.toLowerCase()];
      if (id) fire(id, event);
      else if (event.key.toLowerCase() === 'n' || event.key.toLowerCase() === 'p') {
        event.preventDefault();
        event.stopPropagation();
        view.go(event.key.toLowerCase() === 'n' ? 1 : -1);
      }
      return;
    }
    if (mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'm') {
      armed = event.timeStamp;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const target = event.target as HTMLElement;
    const inCell = target.closest('[data-cell]');
    const typing = target.closest('input, textarea, [contenteditable=true]');
    const id = commandFor(event);
    if (id && !((event.key === ']' || event.key === '[') && typing)) {
      fire(id, event);
      return;
    }
    if (
      event.key === 'Enter' &&
      inCell &&
      (!typing || (inCell.contains(typing) && typing.closest('.cm-editor')))
    ) {
      const { current, editing } = view.get();
      const cell = current ? view.doc.cell(current) : undefined;
      if (!cell) return;
      if (event.shiftKey || mod || event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        if (cell.type === 'code') commands().runFocused.run();
        if (event.altKey) view.add('code');
        else if (event.shiftKey) {
          const cells = view.visible();
          if (cells.at(-1)?.id === cell.id) view.add('code');
          else {
            view.set({ editing: null });
            view.go(1);
          }
        } else view.leave();
        return;
      }
      if (!typing && !editing && target === inCell) {
        event.preventDefault();
        event.stopPropagation();
        view.edit(cell.id);
      }
      return;
    }
    if (typing || mod || !inCell || target !== inCell) {
      if (
        event.key === 'Escape' &&
        typing?.closest('.cm-editor') &&
        !target.closest('.cm-editor')?.querySelector('.cm-tooltip-autocomplete, .cm-search')
      ) {
        event.preventDefault();
        view.leave();
      }
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (event.shiftKey) {
        const cells = view.visible();
        const from = cells.findIndex(
          (item) =>
            item.id === (event.key === 'ArrowDown' ? view.get().selected.at(-1) : view.get().selected[0])
        );
        const next = cells[from + (event.key === 'ArrowDown' ? 1 : -1)];
        if (next)
          view.set({
            selected:
              event.key === 'ArrowDown'
                ? [...view.get().selected, next.id]
                : [next.id, ...view.get().selected]
          });
      } else view.go(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      view.remove();
    }
  };
}
