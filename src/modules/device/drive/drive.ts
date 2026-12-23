import { clock, DAY } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { basename, dirname, vfs } from '@/kernel/vfs';
import { freePath, LIMITS, safeRelative } from '@/ui/phone-files';
import { categoryOf } from '../files/ops';
import { trash } from '../files/trash';
import type { Id, Ms } from '@/contracts/common';
import type { VStat } from '@/kernel/vfs';
import type { FileRef } from '../files/ops';
import type { SourceFile } from '@/ui/phone-files';

export const VOLUME = 'drive';

export interface DriveLink extends FileRef {
  /** 'Anyone with the link' instead of 'Restricted'. */
  open: boolean;
  /** Addresses it was shared with. */
  people?: { email: string; at: Ms }[];
}

export const drive = createSlice('device_drive', () => ({
  /** The ids in addresses such as drive.google.com/file/d/<id>/view. They stay with a file when it moves. */
  links: {} as Record<Id, DriveLink>,
  grid: false,
  sort: 'name' as DriveSort,
  down: false
}));

export type DriveSort = 'name' | 'modified' | 'size';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
export const newLinkId = (): string =>
  `1${Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => LETTERS[n % 64]).join('')}`;

export const linkOf = (path: string, links = drive.get().links): [Id, DriveLink] | undefined =>
  Object.entries(links).find(([, link]) => link.volume === VOLUME && link.path === path);

export function ensureLink(path: string): Id {
  const known = linkOf(path);
  if (known) return known[0];
  const id = newLinkId();
  drive.set((s) => void (s.links[id] = { volume: VOLUME, path, open: false }));
  return id;
}
export const setOpen = (path: string, open: boolean): void => {
  const id = ensureLink(path);
  drive.set((s) => void (s.links[id].open = open));
};

/** Lets one person in, or takes it back. */
export function letIn(path: string, email: string, on = true): void {
  const id = ensureLink(path);
  drive.set((s) => {
    const others = (s.links[id].people ?? []).filter((one) => one.email !== email);
    s.links[id].people = on ? [...others, { email, at: clock.now() }] : others;
  });
}

/** Links follow a file, or everything in a folder, to its new place in Drive. */
export function moveLinks(from: FileRef, to: FileRef): void {
  if (from.volume !== VOLUME || to.volume !== VOLUME) return;
  drive.set((s) => {
    for (const link of Object.values(s.links))
      if (link.volume === VOLUME && (link.path === from.path || link.path.startsWith(`${from.path}/`)))
        link.path = to.path + link.path.slice(from.path.length);
  });
}

export const addressOf = (id: Id): string => `https://drive.google.com/file/d/${id}/view?usp=sharing`;

/** For Gmail: files too large to attach go out as links, and both share one allowance. */
export const provideDrive = (): void =>
  provide('googleDrive', {
    trashBytes: () =>
      Object.values(trash.get().items).reduce(
        (sum, item) => sum + (item.volume === VOLUME ? item.size : 0),
        0
      ),
    share: (path) => {
      setOpen(path, true);
      return addressOf(ensureLink(path));
    },
    addressOf: (path) => addressOf(ensureLink(path)),
    restrict: (path) => setOpen(path, false),
    // Whoever is sent the link of a file is one of the people it was opened for.
    fileAt: (url) => {
      const link = drive.get().links[/\/(?:d|drive)\/([\w-]+)/.exec(url)?.[1] ?? ''];
      return link && { ...link, open: link.open || !!link.people?.length };
    }
  });

export type DriveType = 'folders' | 'documents' | 'images' | 'videos' | 'audio' | 'notebooks' | 'archives';
export const TYPES: [DriveType, string][] = [
  ['folders', 'Folders'],
  ['documents', 'Documents'],
  ['images', 'Photos & images'],
  ['videos', 'Videos'],
  ['audio', 'Audio'],
  ['notebooks', 'Notebooks & code'],
  ['archives', 'Archives (zip)']
];
export function typeOf(entry: Pick<VStat, 'path' | 'type'>): DriveType | undefined {
  if (entry.type === 'dir') return 'folders';
  if (entry.path.endsWith('.ipynb')) return 'notebooks';
  const kind = categoryOf(entry.path);
  return kind === 'code' ? 'notebooks' : kind === 'other' ? undefined : kind;
}

export type Modified = 'today' | 'week' | 'month' | 'year';
export const MODIFIED: [Modified, string][] = [
  ['today', 'Today'],
  ['week', 'Last 7 days'],
  ['month', 'Last 30 days'],
  ['year', 'This year']
];
export interface Filter {
  type?: DriveType;
  modified?: Modified;
}
export function matches(entry: VStat, { type, modified }: Filter, now: Ms = clock.now()): boolean {
  if (type && typeOf(entry) !== type) return false;
  if (!modified) return true;
  const day = new Date(now);
  const since =
    modified === 'week'
      ? now - 7 * DAY
      : modified === 'month'
        ? now - 30 * DAY
        : modified === 'today'
          ? day.setHours(0, 0, 0, 0)
          : new Date(day.getFullYear(), 0).getTime();
  return entry.mtime >= since;
}

/** Folders first, as Drive has it. */
export function arrange(entries: VStat[], by: DriveSort, down: boolean): VStat[] {
  const turn = down ? -1 : 1;
  const byName = (a: VStat, b: VStat): number =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  return [...entries].sort(
    (a, b) =>
      Number(b.type === 'dir') - Number(a.type === 'dir') ||
      turn * (by === 'name' ? byName(a, b) : by === 'modified' ? a.mtime - b.mtime : a.size - b.size) ||
      byName(a, b)
  );
}

/** Copies files of the player's real device into a folder of Drive; whole folders stay together. `room` is in bytes. */
export async function upload(
  sources: SourceFile[],
  dir: string,
  room: number,
  onProgress?: (done: number) => void
): Promise<{ paths: string[]; problem?: string }> {
  const total = sources.reduce((sum, { file }) => sum + file.size, 0);
  if (total > room) return { paths: [], problem: 'Not enough storage in your Google Drive' };
  const big = sources.find(({ file }) => file.size > LIMITS.file);
  if (big) return { paths: [], problem: `${big.file.name} is larger than this Drive can take in one piece` };
  const roots = new Map<string, string>();
  const paths: string[] = [];
  for (const { file, relativePath } of sources) {
    const [root, ...rest] = safeRelative(relativePath || file.name).split('/');
    let target: string;
    if (rest.length) {
      if (!roots.has(root)) roots.set(root, await freePath(VOLUME, `${dir}/${root}`));
      target = `${roots.get(root)}/${rest.join('/')}`;
    } else target = await freePath(VOLUME, `${dir}/${root}`);
    await vfs.write(VOLUME, target, new Uint8Array(await file.arrayBuffer()));
    paths.push(target);
    onProgress?.(paths.length);
  }
  return { paths: roots.size ? [...roots.values()] : paths };
}

export const placeName = (path: string): string => basename(dirname(path)) || 'My Drive';
