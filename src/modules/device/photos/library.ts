import { useEffect, useMemo } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { basename, dirname, vfs } from '@/kernel/vfs';
import { extensionOf } from '@/ui/mime';
import { categoryOf } from '../files/ops';
import { useTree } from '../files/volumes';
import { readExif } from './exif';
import type { Id, Ms } from '@/contracts/common';
import type { VStat } from '@/kernel/vfs';
import type { PhotoInfo } from './exif';

export interface Photo {
  path: string;
  name: string;
  size: number;
  mtime: Ms;
  /** When it was taken, as well as that is known. */
  at: Ms;
  kind: 'image' | 'video';
  favourite: boolean;
  place: string;
}

export const photos = createSlice('device_photos', () => ({
  favourites: [] as string[],
  albums: {} as Record<Id, { id: Id; name: string; paths: string[]; at: Ms }>,
  /** What the files say about themselves, by path. `stamp` is the mtime it was read at. */
  info: {} as Record<string, PhotoInfo & { stamp: Ms }>,
  /** Names of the places photos were taken at, by rounded coordinates. */
  places: {} as Record<string, string>,
  searches: [] as string[]
}));

/** 'PXL_20261222_093005123.jpg' → that moment. Cameras, screenshots and messengers name files like this. */
export function nameTime(name: string): Ms | undefined {
  const match = /(?:^|[^0-9])(20\d\d)(\d\d)(\d\d)(?:[_-]?(\d\d)(\d\d)(\d\d))?/.exec(name);
  if (!match) return undefined;
  const [y, mo, d, h = 0, mi = 0, s = 0] = match.slice(1).map((part) => (part ? Number(part) : 0));
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return undefined;
  return new Date(y, mo - 1, d, h, mi, s).getTime();
}

const placeKey = (lat: number, lon: number): string => `${lat.toFixed(2)},${lon.toFixed(2)}`;
const VISIBLE = /^\/(DCIM|Pictures|Movies|Download|Documents)\//;

export function toPhoto(file: VStat, s: ReturnType<typeof photos.get>): Photo {
  const info = s.info[file.path];
  const known = info?.stamp === file.mtime ? info : undefined;
  return {
    path: file.path,
    name: file.name,
    size: file.size,
    mtime: file.mtime,
    at: known?.takenAt ?? nameTime(file.name) ?? file.mtime,
    kind: categoryOf(file.path) === 'videos' ? 'video' : 'image',
    favourite: s.favourites.includes(file.path),
    place: known?.lat !== undefined ? (s.places[placeKey(known.lat, known.lon!)] ?? '') : ''
  };
}

export const isShown = (file: VStat): boolean =>
  file.type === 'file' &&
  VISIBLE.test(file.path) &&
  !file.path.split('/').some((part) => part.startsWith('.')) &&
  /^(images|videos)$/.test(categoryOf(file.path));

/** Reads the header of pictures that were not looked at yet, a few at a time. */
async function readNew(files: VStat[]): Promise<void> {
  const known = photos.get().info;
  const fresh = files.filter(
    (file) => /^(jpe?g)$/.test(extensionOf(file.path)) && known[file.path]?.stamp !== file.mtime
  );
  const found: Record<string, PhotoInfo & { stamp: Ms }> = {};
  for (const file of fresh.slice(0, 60)) {
    const info = await vfs
      .read('phone', file.path)
      .then(readExif)
      .catch((): PhotoInfo => ({}));
    found[file.path] = { ...info, stamp: file.mtime };
  }
  if (fresh.length) photos.set((s) => void Object.assign(s.info, found));
}

/** Every picture and film of the phone, newest first. Undefined until it is known. */
export function useLibrary(): Photo[] | undefined {
  const tree = useTree('phone');
  const files = useMemo(() => tree?.filter(isShown), [tree]);
  const state = photos.use((s) => s);
  useEffect(() => void (files && readNew(files)), [files, state.info]);
  return useMemo(
    () => files?.map((file) => toPhoto(file, state)).sort((a, b) => b.at - a.at),
    [files, state]
  );
}

export const folderName = (path: string): string => {
  const dir = dirname(path);
  if (dir === '/DCIM/Camera' || dir === '/DCIM') return 'Camera';
  return dir === '/' ? 'Internal storage' : basename(dir);
};

const MONTHS = 'january february march april may june july august september october november december'.split(
  ' '
);

/** By file name, folder, place, and dates as people type them: 'today', 'july 2024', '2026', 'videos'. */
export function searchPhotos<T extends Pick<Photo, 'path' | 'at' | 'place'>>(
  list: T[],
  query: string,
  now: Ms
): T[] {
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (!words.length) return [];
  const today = new Date(now).setHours(0, 0, 0, 0);
  const matches = (photo: T, word: string): boolean => {
    const day = new Date(photo.at);
    const age = Math.round((today - new Date(photo.at).setHours(0, 0, 0, 0)) / DAY);
    if (word === 'today') return age === 0;
    if (word === 'yesterday') return age === 1;
    if (/^(19|20)\d\d$/.test(word) && day.getFullYear() === Number(word)) return true;
    const month = word.length >= 3 ? MONTHS.findIndex((name) => name.startsWith(word)) : -1;
    if (month >= 0 && day.getMonth() === month) return true;
    if (/^\d{1,2}$/.test(word) && day.getDate() === Number(word)) return true;
    const kind = categoryOf(photo.path);
    if (/^videos?$/.test(word) && kind === 'videos') return true;
    if (/^(photos?|images?|pictures?)$/.test(word) && kind === 'images') return true;
    return photo.path.toLowerCase().includes(word) || photo.place.toLowerCase().includes(word);
  };
  return list.filter((photo) => words.every((word) => matches(photo, word)));
}

export const setFavourite = (paths: string[], on: boolean): void =>
  photos.set((s) => {
    s.favourites = on
      ? [...new Set([...paths, ...s.favourites])]
      : s.favourites.filter((path) => !paths.includes(path));
  });

export function createAlbum(name: string, paths: string[] = []): Id {
  const id = newId('album');
  photos.set((s) => void (s.albums[id] = { id, name: name.trim(), paths, at: clock.now() }));
  return id;
}
export const addToAlbum = (id: Id, paths: string[]): void =>
  photos.set((s) => {
    const album = s.albums[id];
    if (album) album.paths = [...new Set([...album.paths, ...paths])];
  });
export const removeFromAlbum = (id: Id, paths: string[]): void =>
  photos.set((s) => {
    const album = s.albums[id];
    if (album) album.paths = album.paths.filter((path) => !paths.includes(path));
  });

/** Camera knows where the player is; later the photo itself only carries coordinates. */
export const rememberPlace = (lat: number, lon: number, name: string): void =>
  photos.set((s) => void (s.places[placeKey(lat, lon)] = name));
