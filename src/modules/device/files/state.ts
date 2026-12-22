import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { moveLinks } from '../drive/drive';
import type { Ms } from '@/contracts/common';
import type { FileRef, SortBy } from './ops';

const keyOf = ({ volume, path }: FileRef): string => `${volume}:${path}`;

export const files = createSlice(
  'device_files',
  () => ({
    favourites: [] as FileRef[],
    /** Newest first. Drive's "You opened" and the Recents of Files come from here. */
    opened: [] as (FileRef & { at: Ms })[],
    sort: 'name' as SortBy,
    grid: false,
    showHidden: false
  }),
  { compact: (s) => ({ ...s, opened: s.opened.slice(0, 80) }) }
);

export const isFavourite = (list: FileRef[], ref: FileRef): boolean =>
  list.some((other) => keyOf(other) === keyOf(ref));

export function toggleFavourite(ref: FileRef): boolean {
  const on = !isFavourite(files.get().favourites, ref);
  files.set((s) => {
    s.favourites = on
      ? [{ volume: ref.volume, path: ref.path }, ...s.favourites]
      : s.favourites.filter((other) => keyOf(other) !== keyOf(ref));
  });
  return on;
}

export function noteOpened({ volume, path }: FileRef): void {
  files.set((s) => {
    s.opened = [
      { volume, path, at: clock.now() },
      ...s.opened.filter((other) => keyOf(other) !== `${volume}:${path}`)
    ].slice(0, 80);
  });
}

/** Stars follow a file (or everything in a folder) to its new place. */
export function followMove(from: FileRef, to: FileRef): void {
  moveLinks(from, to);
  const move = <T extends FileRef>(ref: T): T =>
    ref.volume === from.volume && (ref.path === from.path || ref.path.startsWith(`${from.path}/`))
      ? { ...ref, volume: to.volume, path: to.path + ref.path.slice(from.path.length) }
      : ref;
  files.set((s) => {
    s.favourites = s.favourites.map(move);
    s.opened = s.opened.map(move);
  });
}
