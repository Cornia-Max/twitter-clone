import { sectionCells } from '../engine/cells';
import { newCell } from '../engine/nbformat';
import type { Unsubscribe } from '@/contracts/common';
import type { EditorView } from '@codemirror/view';
import type { NotebookDocument } from '../engine/document';
import type { Kernel } from '../engine/kernel';
import type { Cell } from '../engine/nbformat';

export type LeftPanel = 'toc' | 'find' | 'snippets' | 'variables' | 'secrets' | 'files';
export type RightPanel = 'resources' | 'gemini' | 'comments' | 'executed' | 'file';
export type DialogName =
  | 'runtime-type'
  | 'open'
  | 'settings'
  | 'shortcuts'
  | 'info'
  | 'palette'
  | 'share'
  | 'revisions'
  | 'sessions'
  | 'custom-vm'
  | 'delete-runtime'
  | 'factory-reset'
  | 'restart'
  | 'notebook-settings'
  | 'sign-in'
  | 'github';

export interface ViewState {
  selected: string[];
  /** The cell the keyboard is on. */
  current: string | null;
  /** The editor of this cell has the caret. */
  editing: string | null;
  left: LeftPanel | null;
  right: RightPanel | null;
  bottom: 'variables' | 'terminal' | null;
  /** On a phone the left panel covers the notebook. */
  dialog: DialogName | null;
  dialogTab: string;
  collapsed: string[];
  hiddenOutputs: string[];
  headerHidden: boolean;
  snack: { text: string; action?: { label: string; run: () => void } } | null;
  file: { volume: string; path: string } | null;
  find: { query: string; replace: string; regex: boolean; matchCase: boolean; at: number };
  /** A question for the assistant that the panel has to ask as soon as it is open. */
  ask: { cellId?: string; text: string } | null;
  commenting: string | null;
}

let clipboard: Cell[] = [];

/** What the window shows of a notebook. Kept with the notebook, so it is the same after visiting another app. */
export class NotebookView {
  private state: ViewState;
  private listeners = new Set<() => void>();
  private snackTimer?: ReturnType<typeof setTimeout>;
  readonly editors = new Map<string, EditorView>();
  scrollTop = 0;

  constructor(
    readonly doc: NotebookDocument,
    readonly kernel: Kernel
  ) {
    const first = doc.get().cells[0]?.id ?? null;
    this.state = {
      selected: first ? [first] : [],
      current: first,
      editing: null,
      left: null,
      right: null,
      bottom: null,
      dialog: null,
      dialogTab: '',
      collapsed: [],
      hiddenOutputs: [],
      headerHidden: false,
      snack: null,
      file: null,
      find: { query: '', replace: '', regex: false, matchCase: false, at: 0 },
      ask: null,
      commenting: null
    };
  }

  get = (): ViewState => this.state;
  subscribe = (listener: () => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  set(patch: Partial<ViewState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  snack(text: string, action?: { label: string; run: () => void }): void {
    clearTimeout(this.snackTimer);
    this.set({ snack: { text, action } });
    this.snackTimer = setTimeout(() => this.set({ snack: null }), action ? 9000 : 5000);
  }
  open(dialog: DialogName, dialogTab = ''): void {
    this.set({ dialog, dialogTab });
  }

  /* ------------------------------------------------- selection ------------------------------------------------ */

  /** Cells that are not inside a closed section. */
  visible(): Cell[] {
    const { cells } = this.doc.get();
    const hidden = new Set(
      this.state.collapsed.flatMap((id) => sectionCells(cells, id).map((cell) => cell.id))
    );
    return cells.filter((cell) => !hidden.has(cell.id));
  }

  select(id: string, how: 'only' | 'toggle' | 'range' = 'only'): void {
    if (how === 'only') {
      if (this.state.current !== id || this.state.selected.length !== 1)
        this.set({ current: id, selected: [id] });
      return;
    }
    if (how === 'toggle') {
      const { selected } = this.state;
      const next = selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
      this.set({ current: next.at(-1) ?? id, selected: next.length ? next : [id] });
      return;
    }
    const ids = this.visible().map((cell) => cell.id);
    const [a, b] = [ids.indexOf(this.state.current ?? id), ids.indexOf(id)].sort((x, y) => x - y);
    this.set({ selected: ids.slice(Math.max(0, a), b + 1) });
  }
  selectAll(): void {
    this.set({ selected: this.doc.get().cells.map(({ id }) => id) });
  }

  focusCell(id: string | null): void {
    const box = id && this.root?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(id)}"]`);
    if (!box) return;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  root: HTMLElement | null = null;
  private shown = false;
  attach(root: HTMLElement | null): void {
    if (root && !this.shown) {
      this.shown = true;
      // The guide greets with its contents, where there is room for them.
      if (this.doc.key === 'gallery:welcome' && root.clientWidth >= 1000) this.set({ left: 'toc' });
    }
    this.root = root;
    if (root) root.scrollTop = this.scrollTop;
  }
  scrolled = (top: number): void => void (this.scrollTop = top);

  go(by: -1 | 1): void {
    const cells = this.visible();
    const at = cells.findIndex(({ id }) => id === this.state.current);
    const next = cells[Math.max(0, Math.min(cells.length - 1, at + by))];
    if (!next) return;
    this.select(next.id);
    this.focusCell(next.id);
  }

  edit(id: string | null): void {
    this.set({ editing: id });
    if (id) {
      this.select(id);
      // The editor of a text cell appears with this change.
      setTimeout(() => this.editors.get(id)?.focus(), 30);
    }
  }
  /** Out of the editor, onto the cell. */
  leave(): void {
    const id = this.state.editing ?? this.state.current;
    this.set({ editing: null });
    if (id) this.focusCell(id);
  }
  isEditing(id: string): boolean {
    return this.state.editing === id;
  }

  /* --------------------------------------------------- actions ------------------------------------------------- */

  /** The chosen cells in the order of the notebook; closed sections take their content along. */
  chosen(): string[] {
    const { cells } = this.doc.get();
    const wanted = new Set(this.state.selected);
    for (const id of this.state.selected)
      if (this.state.collapsed.includes(id)) for (const cell of sectionCells(cells, id)) wanted.add(cell.id);
    return cells.filter(({ id }) => wanted.has(id)).map(({ id }) => id);
  }

  add(type: 'code' | 'markdown', where: 'below' | 'above' = 'below', source = '', edit = true): string {
    const { cells } = this.doc.get();
    const at = cells.findIndex(({ id }) => id === this.state.current);
    const id = this.insertAt(at < 0 ? cells.length : at + (where === 'above' ? 0 : 1), type, source);
    if (edit) this.edit(id);
    return id;
  }
  insertAt(at: number, type: 'code' | 'markdown', source = ''): string {
    const cell = newCell(type, source);
    this.doc.insert(at, [cell]);
    this.select(cell.id);
    setTimeout(() => this.focusCell(cell.id), 0);
    return cell.id;
  }

  remove(ids = this.chosen()): void {
    if (!ids.length) return;
    const { cells } = this.doc.get();
    const last = cells.findIndex(({ id }) => id === ids[ids.length - 1]);
    const next =
      cells.slice(last + 1).find(({ id }) => !ids.includes(id)) ??
      cells.findLast(({ id }) => !ids.includes(id));
    this.doc.remove(ids);
    this.set({ selected: next ? [next.id] : [], current: next?.id ?? null, editing: null });
    this.focusCell(next?.id ?? null);
    this.snack(ids.length > 1 ? `${ids.length} cells deleted` : 'Cell deleted', {
      label: 'Undo',
      run: () => this.doc.undo()
    });
  }

  copy(): void {
    const ids = this.chosen();
    clipboard = this.doc.get().cells.filter(({ id }) => ids.includes(id));
    void navigator.clipboard
      ?.writeText(clipboard.map((cell) => cell.source).join('\n\n'))
      .catch(() => undefined);
    this.snack(clipboard.length === 1 ? 'Cell copied' : `${clipboard.length} cells copied`);
  }
  cut(): void {
    this.copy();
    const ids = this.chosen();
    this.remove(ids);
  }
  paste(): void {
    if (!clipboard.length) {
      this.snack('There is no cell to paste. Copy one first.');
      return;
    }
    const ids = this.doc.paste(this.chosen().at(-1) ?? null, clipboard);
    this.set({ selected: ids, current: ids[0] ?? null });
    setTimeout(() => this.focusCell(ids[0] ?? null), 0);
  }

  toggleSection(id: string): void {
    const { collapsed } = this.state;
    this.set({
      collapsed: collapsed.includes(id) ? collapsed.filter((item) => item !== id) : [...collapsed, id]
    });
  }
  toggleOutput(id: string): void {
    const { hiddenOutputs } = this.state;
    this.set({
      hiddenOutputs: hiddenOutputs.includes(id)
        ? hiddenOutputs.filter((item) => item !== id)
        : [...hiddenOutputs, id]
    });
  }

  /** Opens whatever hides the cell and brings it into view. */
  reveal(id: string): void {
    const { cells } = this.doc.get();
    this.set({
      collapsed: this.state.collapsed.filter(
        (section) => !sectionCells(cells, section).some((cell) => cell.id === id)
      )
    });
    this.select(id);
    setTimeout(
      () =>
        this.root
          ?.querySelector(`[data-cell="${CSS.escape(id)}"]`)
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
      0
    );
  }
}

const views = new Map<NotebookDocument, NotebookView>();
export function viewOf(doc: NotebookDocument, kernel: Kernel): NotebookView {
  let view = views.get(doc);
  if (!view) {
    view = new NotebookView(doc, kernel);
    views.set(doc, view);
  }
  return view;
}
