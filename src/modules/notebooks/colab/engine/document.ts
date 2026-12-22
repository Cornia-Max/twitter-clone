import { clock, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { basename, dirname, normalizePath, vfs } from '@/kernel/vfs';
import { convertCell, copyCells, insertAt, mergeCells, moveCells, splitCell } from './cells';
import { newCell, parseNotebook, serializeNotebook } from './nbformat';
import { DRIVE, driveKey, drivePath, moveKey, touchRecent } from './store';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Cell, CellOutput, NotebookFile } from './nbformat';

/** What a cell is doing. Not part of the file. */
export interface CellRun {
  state: 'queued' | 'running' | 'done' | 'failed';
  startedAt?: Ms;
  endedAt?: Ms;
  /** `input()` waits for an answer. */
  asking?: { prompt: string; secret: boolean; answer: (text: string) => void };
}

export interface NotebookState {
  title: string;
  cells: Cell[];
  metadata: Record<string, unknown>;
  runs: Record<string, CellRun>;
  /** `unsaved`: nothing keeps it (examples, GitHub, or a disk that refuses). */
  saving: 'saved' | 'dirty' | 'saving' | 'unsaved' | 'failed';
  savedAt: Ms | null;
  canUndo: boolean;
  canRedo: boolean;
}

interface Step {
  cells: Cell[];
  /** Cells that go back to exactly what they were. Of the others only the place is restored, so typing is not lost. */
  exact: string[];
}

export const REVISIONS = 'colab_revisions';
const revisionDir = (path: string): string => `/${hash(path).toString(36)}`;
const AUTOSAVE = 1500;
const REVISION_EVERY = 10 * MINUTE;
const KEPT = 40;

/** An open notebook. Lives outside React, so that it goes on while another app is in front. */
export class NotebookDocument {
  private state: NotebookState;
  private listeners = new Set<() => void>();
  private undoSteps: Step[] = [];
  private redoSteps: Step[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private frame?: ReturnType<typeof setTimeout>;
  private lastText = '';
  private revisionAt = 0;
  private writing = false;
  private unwatch?: Unsubscribe;

  constructor(
    public key: string,
    title: string,
    file: NotebookFile,
    text: string,
    savedAt: Ms | null
  ) {
    this.state = {
      title,
      cells: file.cells,
      metadata: file.metadata,
      runs: {},
      saving: drivePath(key) ? 'saved' : 'unsaved',
      savedAt,
      canUndo: false,
      canRedo: false
    };
    this.lastText = text;
    this.watch();
  }

  get = (): NotebookState => this.state;
  subscribe = (listener: () => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private emit(patch: Partial<NotebookState>, soon = false): void {
    this.state = { ...this.state, ...patch };
    if (!soon) {
      clearTimeout(this.frame);
      this.frame = undefined;
      for (const listener of [...this.listeners]) listener();
      return;
    }
    // A loop that prints ten thousand lines must not draw ten thousand times.
    this.frame ??= setTimeout(() => {
      this.frame = undefined;
      for (const listener of [...this.listeners]) listener();
    }, 60);
  }

  cell = (id: string): Cell | undefined => this.state.cells.find((cell) => cell.id === id);

  /* -------------------------------------------------- changes ------------------------------------------------- */

  private change(cells: Cell[], exact: string[] = []): void {
    if (cells === this.state.cells) return;
    this.undoSteps = [...this.undoSteps.slice(-99), { cells: this.state.cells, exact }];
    this.redoSteps = [];
    this.emit({ cells, canUndo: true, canRedo: false });
    this.touch();
  }

  private back(from: Step[], to: Step[]): boolean {
    const step = from.pop();
    if (!step) return false;
    to.push({ cells: this.state.cells, exact: step.exact });
    const now = new Map(this.state.cells.map((cell) => [cell.id, cell]));
    const cells = step.cells.map((cell) =>
      step.exact.includes(cell.id) ? cell : (now.get(cell.id) ?? cell)
    );
    this.emit({ cells, canUndo: this.undoSteps.length > 0, canRedo: this.redoSteps.length > 0 });
    this.touch();
    return true;
  }
  undo = (): boolean => this.back(this.undoSteps, this.redoSteps);
  redo = (): boolean => this.back(this.redoSteps, this.undoSteps);

  setSource(id: string, source: string): void {
    if (this.cell(id)?.source === source) return;
    this.emit({ cells: this.state.cells.map((cell) => (cell.id === id ? { ...cell, source } : cell)) });
    this.touch();
  }

  insert(at: number, added: Cell[]): void {
    this.change(insertAt(this.state.cells, at, added));
  }
  /** Returns the id of the new cell. */
  add(type: 'code' | 'markdown', after: string | null, source = ''): string {
    const cell = newCell(type, source);
    const at = after ? this.state.cells.findIndex(({ id }) => id === after) + 1 : this.state.cells.length;
    this.insert(at, [cell]);
    return cell.id;
  }
  remove(ids: string[]): void {
    this.change(this.state.cells.filter((cell) => !ids.includes(cell.id)));
  }
  move(ids: string[], by: -1 | 1): void {
    this.change(moveCells(this.state.cells, ids, by));
  }
  merge(ids: string[]): void {
    this.change(mergeCells(this.state.cells, ids), ids);
  }
  split(id: string, at: number): void {
    this.change(splitCell(this.state.cells, id, at), [id]);
  }
  convert(ids: string[], type: 'code' | 'markdown'): void {
    this.change(
      this.state.cells.map((cell) => (ids.includes(cell.id) ? convertCell(cell, type) : cell)),
      ids
    );
  }
  paste(after: string | null, cells: Cell[]): string[] {
    const copies = copyCells(cells);
    const at = after ? this.state.cells.findIndex(({ id }) => id === after) + 1 : this.state.cells.length;
    this.insert(at, copies);
    return copies.map(({ id }) => id);
  }
  clearOutputs(ids?: string[]): void {
    const wanted = this.state.cells.filter(
      (cell) => (!ids || ids.includes(cell.id)) && (cell.outputs.length || cell.count !== null)
    );
    if (!wanted.length) return;
    const all = wanted.map(({ id }) => id);
    this.change(
      this.state.cells.map((cell) => (all.includes(cell.id) ? { ...cell, outputs: [], count: null } : cell)),
      all
    );
    const runs = { ...this.state.runs };
    for (const id of all) if (runs[id]?.state === 'done' || runs[id]?.state === 'failed') delete runs[id];
    this.emit({ runs });
  }
  replaceSources(sources: Map<string, string>): void {
    this.change(
      this.state.cells.map((cell) =>
        sources.has(cell.id) ? { ...cell, source: sources.get(cell.id) ?? '' } : cell
      ),
      [...sources.keys()]
    );
  }
  setCellMetadata(id: string, patch: Record<string, unknown>): void {
    this.emit({
      cells: this.state.cells.map((cell) =>
        cell.id === id
          ? {
              ...cell,
              metadata: Object.fromEntries(
                Object.entries({ ...cell.metadata, ...patch }).filter(([, value]) => value !== undefined)
              )
            }
          : cell
      )
    });
    this.touch();
  }
  setMetadata(metadata: Record<string, unknown>): void {
    this.emit({ metadata });
    this.touch();
  }

  /* ------------------------------------------------- execution ------------------------------------------------ */

  setRun(id: string, run: CellRun | undefined): void {
    const runs = { ...this.state.runs };
    if (run) runs[id] = run;
    else delete runs[id];
    this.emit({ runs });
  }
  setOutputs(id: string, outputs: CellOutput[], count?: number | null): void {
    this.emit(
      {
        cells: this.state.cells.map((cell) =>
          cell.id === id ? { ...cell, outputs, count: count === undefined ? cell.count : count } : cell
        )
      },
      count === undefined
    );
    this.touch();
  }

  /* -------------------------------------------------- saving -------------------------------------------------- */

  private touch(): void {
    if (this.state.saving === 'unsaved') return;
    if (this.state.saving !== 'dirty') this.emit({ saving: 'dirty' }, true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), AUTOSAVE);
  }

  get dirty(): boolean {
    return this.state.saving === 'dirty' || this.state.saving === 'saving';
  }

  /** `named`: the player asked for it, so it becomes a revision. */
  async save(named = false): Promise<boolean> {
    const path = drivePath(this.key);
    if (!path) return false;
    clearTimeout(this.timer);
    const text = serializeNotebook(this.state);
    const now = clock.now();
    try {
      this.emit({ saving: 'saving' }, true);
      if (text !== this.lastText) {
        this.writing = true;
        this.lastText = text;
        await vfs.write(DRIVE, path, text);
        this.writing = false;
      }
      if (named || now - this.revisionAt > REVISION_EVERY) {
        this.revisionAt = now;
        await keepRevision(path, text, now);
      }
      // Typing went on while the disk was busy: the next save is already on its way.
      if (this.state.saving === 'saving') this.emit({ saving: 'saved', savedAt: now });
      return true;
    } catch (error) {
      this.writing = false;
      this.lastText = '';
      console.warn('[colab] could not save', error);
      this.emit({ saving: 'failed' });
      return false;
    }
  }

  private watch(): void {
    this.unwatch?.();
    const path = drivePath(this.key);
    if (!path) return;
    this.unwatch = vfs.watch(DRIVE, (paths) => {
      if (this.writing || this.dirty || !paths.some((p) => p === path || path.startsWith(`${p}/`))) return;
      void this.reload(path);
    });
  }
  /** Somebody else wrote the file: the code editor, a terminal, or this notebook's own `drive.mount`. */
  private async reload(path: string): Promise<void> {
    const text = await vfs.readText(DRIVE, path).catch(() => null);
    if (text === null || text === this.lastText || this.dirty) return;
    try {
      const file = parseNotebook(text);
      this.lastText = text;
      this.emit({ ...file, saving: 'saved', savedAt: clock.now() });
    } catch {
      // Half written or no notebook any more: what is open here stays, and saves over it.
    }
  }

  /** Puts the text of an old version back. */
  restore(text: string): void {
    const file = parseNotebook(text);
    this.change(
      file.cells,
      [...this.state.cells, ...file.cells].map(({ id }) => id)
    );
    this.setMetadata(file.metadata);
  }

  /** Returns the new key, or a message. */
  async rename(name: string): Promise<{ key: string } | { error: string }> {
    const wanted = cleanName(name);
    const path = drivePath(this.key);
    if (!wanted) return { error: 'Enter a name.' };
    if (!path) {
      this.emit({ title: wanted });
      return { key: this.key };
    }
    if (wanted === this.state.title) return { key: this.key };
    const to = normalizePath(`${dirname(path)}/${wanted}`);
    if (await vfs.exists(DRIVE, to)) return { error: `"${wanted}" already exists in this folder.` };
    await this.save();
    this.unwatch?.();
    await vfs.move(DRIVE, path, to);
    await vfs.move(REVISIONS, revisionDir(path), revisionDir(to)).catch(() => undefined);
    this.follow(to);
    return { key: this.key };
  }
  /** The file has another place now. */
  follow(path: string): void {
    const from = this.key;
    this.key = driveKey(path);
    openDocuments.delete(from);
    openDocuments.set(this.key, this);
    moveKey(from, this.key);
    this.watch();
    this.emit({ title: basename(path) });
  }

  close(): void {
    clearTimeout(this.timer);
    this.unwatch?.();
  }
}

const cleanName = (name: string): string => {
  const plain = name.replace(/[/\\]/g, '_').trim();
  return !plain ? '' : /\.ipynb$/i.test(plain) ? plain : `${plain}.ipynb`;
};

/* ----------------------------------------------------- revisions --------------------------------------------------- */

async function keepRevision(path: string, text: string, at: Ms): Promise<void> {
  const dir = revisionDir(path);
  const known = await revisionsOf(path);
  if (known[0] && (await vfs.readText(REVISIONS, known[0].path).catch(() => '')) === text) return;
  await vfs.write(REVISIONS, `${dir}/${at}.ipynb`, text);
  for (const old of known.slice(KEPT - 1)) await vfs.rm(REVISIONS, old.path);
}
/** Newest first. */
export async function revisionsOf(path: string): Promise<{ path: string; at: Ms; size: number }[]> {
  const files = (await vfs.list(REVISIONS, revisionDir(path)).catch(() => null)) ?? [];
  return files
    .map((file) => ({ path: file.path, at: Number.parseInt(file.name, 10), size: file.size }))
    .sort((a, b) => b.at - a.at);
}

/* -------------------------------------------------- open notebooks ------------------------------------------------- */

const openDocuments = new Map<string, NotebookDocument>();
export const openDocument = (key: string): NotebookDocument | undefined => openDocuments.get(key);
export const allDocuments = (): NotebookDocument[] => [...openDocuments.values()];

export function keepDocument(doc: NotebookDocument): NotebookDocument {
  openDocuments.set(doc.key, doc);
  return doc;
}
export function forgetDocument(key: string): void {
  openDocuments.get(key)?.close();
  openDocuments.delete(key);
}

export async function loadDrive(path: string): Promise<NotebookDocument> {
  const key = driveKey(path);
  const ready = openDocuments.get(key);
  if (ready) return ready;
  const [text, stat] = await Promise.all([vfs.readText(DRIVE, path), vfs.stat(DRIVE, path)]);
  const file = parseNotebook(text);
  // Two windows asked at the same time.
  const doc =
    openDocuments.get(key) ?? new NotebookDocument(key, basename(path), file, text, stat?.mtime ?? null);
  touchRecent(key, doc.get().title, clock.now());
  return keepDocument(doc);
}

/** 'Untitled0.ipynb', 'Untitled1.ipynb' … or 'name.ipynb', 'name (1).ipynb'. */
export async function freeName(dir: string, wanted?: string): Promise<string> {
  const taken = new Set(((await vfs.list(DRIVE, dir).catch(() => null)) ?? []).map(({ name }) => name));
  if (!wanted)
    for (let n = 0; ; n++) if (!taken.has(`Untitled${n}.ipynb`)) return `${dir}/Untitled${n}.ipynb`;
  const name = cleanName(wanted) || 'Untitled.ipynb';
  const stem = name.replace(/\.ipynb$/i, '');
  for (let n = 0; ; n++) {
    const candidate = n ? `${stem} (${n}).ipynb` : name;
    if (!taken.has(candidate)) return `${dir}/${candidate}`;
  }
}

/** Writes a notebook to Drive and returns its path. */
export async function storeNotebook(file: NotebookFile, dir: string, wanted?: string): Promise<string> {
  const path = await freeName(dir, wanted);
  await vfs.write(DRIVE, path, serializeNotebook(file));
  return path;
}

/** The page goes away: whatever was typed in the last second still has to reach the disk. */
export function startSaving(): Unsubscribe {
  const flush = (): void => {
    for (const doc of openDocuments.values()) if (doc.dirty) void doc.save();
  };
  const hidden = (): void => void (document.visibilityState === 'hidden' && flush());
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    removeEventListener('pagehide', flush);
    document.removeEventListener('visibilitychange', hidden);
    flush();
  };
}
