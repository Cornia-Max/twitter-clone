import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { basename, vfs } from '@/kernel/vfs';
import { freePath } from '@/ui/phone-files';
import type { Id, Ms } from '@/contracts/common';
import type { FileRef } from './ops';

/** Deleted photos and files wait here; Photos, Files and Drive show the ones that came from them. */
export const TRASH = 'trash';
export const KEPT_FOR: Ms = 30 * DAY;

export interface Trashed {
  id: Id;
  /** Where it lay. */
  volume: string;
  from: string;
  at: Ms;
  size: number;
  type: 'file' | 'dir';
}

export const trash = createSlice('device_trash', () => ({ items: {} as Record<Id, Trashed> }));

export const pathInTrash = ({ id, from }: Trashed): string => `/${id}/${basename(from)}`;
export const daysLeft = (item: Trashed, now: Ms = clock.now()): number =>
  Math.max(0, Math.ceil((item.at + KEPT_FOR - now) / DAY));

/** The phone and Drive have a trash; everywhere else gone is gone. */
export const hasTrash = (volume: string): boolean => volume === 'phone' || volume === 'drive';

export async function moveToTrash(items: FileRef[]): Promise<Id[]> {
  const ids: Id[] = [];
  for (const { volume, path } of items) {
    const stat = await vfs.stat(volume, path);
    if (!stat) continue;
    const size =
      stat.type === 'file'
        ? stat.size
        : (await vfs.tree(volume, path)).reduce(
            (sum, entry) => sum + (entry.type === 'file' ? entry.size : 0),
            0
          );
    const item: Trashed = {
      id: newId('trash'),
      volume,
      from: stat.path,
      at: clock.now(),
      size,
      type: stat.type
    };
    await vfs.copy(volume, path, TRASH, pathInTrash(item));
    trash.set((s) => void (s.items[item.id] = item));
    await vfs.rm(volume, path);
    ids.push(item.id);
  }
  return ids;
}

export async function restore(ids: Id[]): Promise<FileRef[]> {
  const back: FileRef[] = [];
  for (const id of ids) {
    const item = trash.get().items[id];
    if (!item) continue;
    const path = await freePath(item.volume, item.from);
    await vfs.copy(TRASH, pathInTrash(item), item.volume, path);
    trash.set((s) => void delete s.items[id]);
    await vfs.rm(TRASH, `/${id}`);
    back.push({ volume: item.volume, path });
  }
  return back;
}

export async function deleteForever(ids: Id[]): Promise<void> {
  for (const id of ids) {
    trash.set((s) => void delete s.items[id]);
    if (await vfs.exists(TRASH, `/${id}`)) await vfs.rm(TRASH, `/${id}`);
  }
}

export const expired = (items: Trashed[], now: Ms): Trashed[] =>
  items.filter((item) => item.at + KEPT_FOR <= now);

export async function emptyExpired(now: Ms = clock.now()): Promise<void> {
  const due = expired(Object.values(trash.get().items), now);
  if (due.length) await deleteForever(due.map(({ id }) => id));
}
