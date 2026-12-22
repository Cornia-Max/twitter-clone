import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { notify } from '@/world/comms';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';

export interface CheckItem {
  id: Id;
  text: string;
  done: boolean;
  /** Below the item before it. */
  indent?: boolean;
}

export interface Note {
  id: Id;
  title: string;
  text: string;
  /** null for plain text. */
  items: CheckItem[] | null;
  color: ColorName;
  background?: BackgroundName;
  labels: string[];
  pinned: boolean;
  archived: boolean;
  deletedAt?: Ms;
  images: MediaItem[];
  remindAt?: Ms;
  remindDone?: boolean;
  createdAt: Ms;
  editedAt: Ms;
}

/** Google Keep's paper colours: [light, dark]. */
export const NOTE_COLORS = {
  Default: ['', ''],
  Coral: ['#FAAFA8', '#77172E'],
  Peach: ['#F39F76', '#692B17'],
  Sand: ['#FFF8B8', '#7C4A03'],
  Mint: ['#E2F6D3', '#264D3B'],
  Sage: ['#B4DDD3', '#0C625D'],
  Fog: ['#D4E4ED', '#256377'],
  Storm: ['#AECCDC', '#284255'],
  Dusk: ['#D3BFDB', '#472E5B'],
  Blossom: ['#F6E2DD', '#6C394F'],
  Clay: ['#E9E3D4', '#4B443A'],
  Chalk: ['#EFEFF1', '#232427']
} as const;
export type ColorName = keyof typeof NOTE_COLORS;
export const BACKGROUNDS = [
  'Groceries',
  'Food',
  'Music',
  'Recipes',
  'Notes',
  'Places',
  'Travel',
  'Video',
  'Celebration'
] as const;
export type BackgroundName = (typeof BACKGROUNDS)[number];

export const notes = createSlice('basics_notes', () => ({
  notes: {} as Record<Id, Note>,
  labels: [] as string[],
  grid: true,
  sort: 'edited' as 'edited' | 'created' | 'custom',
  /** Finished items go to the end of a list. */
  checkedLast: true,
  /** New items are added at the top. */
  addAtTop: false,
  /** Notes in the order they were dragged into, first to last. */
  order: [] as Id[]
}));

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'basics.note.remind': { id: Id };
  }
}

export const KEEP_DELETED = 7 * DAY;

export function createNote(input: Partial<Note> = {}): Id {
  const now = clock.now();
  const id = newId('note');
  notes.set((s) => {
    s.notes[id] = {
      title: '',
      text: '',
      items: null,
      color: 'Default',
      labels: [],
      pinned: false,
      archived: false,
      images: [],
      ...input,
      id,
      createdAt: now,
      editedAt: now
    };
    s.order.unshift(id);
  });
  return id;
}

/** `quietly` for what is no edit of the text: pinning, colours, labels. */
export function changeNote(id: Id, change: (note: Note) => void, quietly = false): void {
  notes.set((s) => {
    const note = s.notes[id];
    if (!note) return;
    change(note);
    if (!quietly) note.editedAt = clock.now();
  });
}

export const isEmpty = (note: Note): boolean =>
  !note.title.trim() &&
  !note.text.trim() &&
  !note.images.length &&
  !note.items?.some(({ text }) => text.trim());

export function trash(id: Id): void {
  cancelTask(`note:${id}`);
  changeNote(
    id,
    (n) => {
      n.deletedAt = clock.now();
      n.pinned = false;
      delete n.remindAt;
    },
    true
  );
}
export const restore = (id: Id): void => changeNote(id, (n) => void delete n.deletedAt, true);
export function erase(ids: Id[]): void {
  notes.set((s) => {
    for (const id of ids) delete s.notes[id];
    s.order = s.order.filter((id) => !ids.includes(id));
  });
}

/** An empty note is no note. True when it was thrown away. */
export function leave(id: Id): boolean {
  const note = notes.get().notes[id];
  if (!note || !isEmpty(note)) {
    if (note?.items)
      changeNote(id, (n) => void (n.items = n.items?.filter(({ text }) => text.trim()) ?? null), true);
    return false;
  }
  erase([id]);
  return true;
}

export function copyOf(id: Id): Id | undefined {
  const note = notes.get().notes[id];
  if (!note) return undefined;
  const { remindAt: _at, remindDone: _done, ...rest } = note;
  return createNote({ ...structuredClone(rest), pinned: false });
}

/* --------------------------------------------------- checklists -------------------------------------------------- */

export const newItem = (text = ''): CheckItem => ({ id: newId('item'), text, done: false });

export const toChecklist = (text: string): CheckItem[] =>
  text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const [, box, rest] = /^\s*(?:[-*•]\s*)?(\[[ x]\]|[☐☑])?\s*(.*)$/i.exec(line) ?? [];
      return { ...newItem(rest ?? line), done: /x|☑/i.test(box ?? '') };
    });

export const toText = (items: CheckItem[], marks = false): string =>
  items
    .map((item) => `${item.indent ? '    ' : ''}${marks ? (item.done ? '☑ ' : '☐ ') : ''}${item.text}`)
    .join('\n');

/** What is shared, copied and searched. */
export const plainText = (note: Note): string =>
  [note.title, note.text, note.items && toText(note.items, true)].filter(Boolean).join('\n');

/** Ticking an item ticks what is below it. */
export function toggleItem(items: CheckItem[], id: Id): CheckItem[] {
  const at = items.findIndex((item) => item.id === id);
  if (at < 0) return items;
  const done = !items[at].done;
  let end = at + 1;
  if (!items[at].indent) while (items[end]?.indent) end++;
  return items.map((item, i) => (i >= at && i < end ? { ...item, done } : item));
}

/* ----------------------------------------------------- finding ---------------------------------------------------- */

export type Shelf = { kind: 'notes' | 'reminders' | 'archive' | 'trash' } | { kind: 'label'; label: string };

export function onShelf(shelf: Shelf): Note[] {
  const { notes: all, sort, order } = notes.get();
  const found = Object.values(all).filter((n) => {
    if (n.deletedAt !== undefined) return shelf.kind === 'trash';
    switch (shelf.kind) {
      case 'trash':
        return false;
      case 'notes':
        return !n.archived;
      case 'archive':
        return n.archived;
      case 'reminders':
        return n.remindAt !== undefined;
      case 'label':
        return n.labels.includes(shelf.label);
    }
  });
  const place = new Map(order.map((id, i) => [id, i]));
  return found.sort((a, b) =>
    shelf.kind === 'reminders'
      ? (a.remindAt ?? 0) - (b.remindAt ?? 0)
      : shelf.kind === 'trash'
        ? (b.deletedAt ?? 0) - (a.deletedAt ?? 0)
        : sort === 'custom'
          ? (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0)
          : sort === 'created'
            ? b.createdAt - a.createdAt
            : b.editedAt - a.editedAt
  );
}

export interface Filter {
  type?: 'lists' | 'images' | 'urls' | 'reminders';
  label?: string;
  color?: ColorName;
}
const URL = /\bhttps?:\/\/\S+|\bwww\.\S+\.\w+/i;

export function searchNotes(query: string, { type, label, color }: Filter = {}): Note[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return Object.values(notes.get().notes)
    .filter((n) => {
      if (n.deletedAt !== undefined) return false;
      if (label && !n.labels.includes(label)) return false;
      if (color && n.color !== color) return false;
      if (type === 'lists' && !n.items) return false;
      if (type === 'images' && !n.images.length) return false;
      if (type === 'reminders' && n.remindAt === undefined) return false;
      const text = `${plainText(n)} ${n.labels.join(' ')}`;
      if (type === 'urls' && !URL.test(text)) return false;
      const plain = text.toLowerCase();
      return words.every((word) => plain.includes(word));
    })
    .sort((a, b) => Number(a.archived) - Number(b.archived) || b.editedAt - a.editedAt);
}

/* ------------------------------------------------------ labels --------------------------------------------------- */

export function addLabel(name: string): boolean {
  const label = name.trim();
  if (!label || notes.get().labels.some((l) => l.toLowerCase() === label.toLowerCase())) return false;
  notes.set((s) => void (s.labels = [...s.labels, label].sort((a, b) => a.localeCompare(b))));
  return true;
}
export function renameLabel(from: string, to: string): void {
  const label = to.trim();
  notes.set((s) => {
    s.labels = [...new Set(s.labels.flatMap((l) => (l === from ? (label ? [label] : []) : [l])))].sort(
      (a, b) => a.localeCompare(b)
    );
    for (const note of Object.values(s.notes))
      if (note.labels.includes(from))
        note.labels = [...new Set(note.labels.flatMap((l) => (l === from ? (label ? [label] : []) : [l])))];
  });
}

/* ---------------------------------------------------- reminders --------------------------------------------------- */

export function remindAt(id: Id, at: Ms | null): void {
  cancelTask(`note:${id}`);
  changeNote(
    id,
    (n) => {
      delete n.remindDone;
      if (at === null) delete n.remindAt;
      else n.remindAt = at;
    },
    true
  );
  if (at !== null && at > clock.now()) schedule('basics.note.remind', { id }, { at, key: `note:${id}` });
}

export function startNotes(): Unsubscribe[] {
  const { notes: all } = notes.get();
  const old = Object.values(all).filter(
    (n) => n.deletedAt !== undefined && clock.now() - n.deletedAt > KEEP_DELETED
  );
  if (old.length) erase(old.map(({ id }) => id));
  return [
    onTask('basics.note.remind', ({ id }, task) => {
      const note = notes.get().notes[id];
      if (!note || note.deletedAt !== undefined) return;
      changeNote(id, (n) => void (n.remindDone = true), true);
      const [first = '', ...rest] = plainText(note).split('\n');
      notify({
        appId: 'notes',
        title: first || 'Reminder',
        body: rest.join(' ').slice(0, 200) || 'Reminder',
        path: `/note/${id}`,
        at: Math.max(task.at, clock.now() - 2 * DAY + MINUTE)
      });
    })
  ];
}
