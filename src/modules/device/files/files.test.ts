import { beforeEach, describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import {
  categoryOf,
  duplicates,
  isText,
  measure,
  nameProblem,
  newFolder,
  rename,
  sortEntries,
  transfer,
  zipFiles
} from './ops';
import { files, followMove, isFavourite, noteOpened, toggleFavourite } from './state';
import { daysLeft, deleteForever, emptyExpired, expired, moveToTrash, restore, trash, TRASH } from './trash';
import type { VStat } from '@/kernel/vfs';

const at = (path: string, volume = 'phone') => ({ volume, path });
const names = async (dir: string, volume = 'phone') => (await vfs.list(volume, dir)).map(({ name }) => name);

beforeEach(async () => {
  await vfs.eraseAll();
  trash.set((s) => void (s.items = {}));
  files.set((s) => void Object.assign(s, { favourites: [], opened: [] }));
  await vfs.write('phone', '/Download/a.txt', 'one');
  await vfs.write('phone', '/Download/b.txt', 'two');
  await vfs.write('phone', '/Documents/deep/c.txt', 'three');
});

describe('copy and move', () => {
  it('copies next to itself under a free name', async () => {
    const [copy] = await transfer([at('/Download/a.txt')], { volume: 'phone', dir: '/Download' }, 'copy');
    expect(copy.path).toBe('/Download/a (1).txt');
    expect(await vfs.readText('phone', copy.path)).toBe('one');
  });
  it('moves whole folders to another disk', async () => {
    await transfer([at('/Documents/deep')], { volume: 'drive', dir: '/Backup' }, 'move');
    expect(await vfs.readText('drive', '/Backup/deep/c.txt')).toBe('three');
    expect(await vfs.exists('phone', '/Documents/deep')).toBe(false);
  });
  it('leaves a file alone that is already there', async () => {
    await transfer([at('/Download/a.txt')], { volume: 'phone', dir: '/Download' }, 'move');
    expect(await names('/Download')).toEqual(['a.txt', 'b.txt']);
  });
  it('refuses a folder into itself and snapshots of a website', async () => {
    await expect(
      transfer([at('/Documents')], { volume: 'phone', dir: '/Documents/deep' }, 'move')
    ).rejects.toThrow(/itself/);
    await expect(transfer([at('/Download/a.txt')], { volume: 'dep_1', dir: '/' }, 'copy')).rejects.toThrow(
      /read-only/
    );
    expect(await vfs.exists('phone', '/Documents/deep/c.txt')).toBe(true);
  });
});

describe('names', () => {
  it('says what is wrong with a name', () => {
    expect(nameProblem('ok.txt', ['other'])).toBeNull();
    expect(nameProblem('A.TXT', ['a.txt'])).toMatch(/in use/);
    expect(nameProblem('A.txt', ['a.txt'], 'a.txt')).toMatch(/in use/);
    expect(nameProblem('a/b', [])).toMatch(/characters/);
    expect(nameProblem('..', [])).toMatch(/characters/);
    expect(nameProblem('é'.repeat(200), [])).toMatch(/long/);
  });
  it('renames, creates folders and refuses taken names', async () => {
    expect(await rename(at('/Download/a.txt'), 'z.txt')).toBe('/Download/z.txt');
    await expect(rename(at('/Download/z.txt'), 'b.txt')).rejects.toThrow(/in use/);
    expect(await newFolder('phone', '/Download', ' New ')).toBe('/Download/New');
    await expect(newFolder('phone', '/Download', 'new')).rejects.toThrow(/in use/);
  });
});

describe('trash', () => {
  it('brings things back where they were, beside whatever took their place', async () => {
    const ids = await moveToTrash([at('/Download/a.txt'), at('/Documents/deep')]);
    expect(await vfs.exists('phone', '/Documents/deep')).toBe(false);
    expect(trash.get().items[ids[1]]).toMatchObject({ size: 5, type: 'dir' });
    await vfs.write('phone', '/Download/a.txt', 'newer');
    expect(await restore(ids)).toEqual([at('/Download/a (1).txt'), at('/Documents/deep')]);
    expect(await vfs.readText('phone', '/Documents/deep/c.txt')).toBe('three');
    expect(await names('/', TRASH)).toEqual([]);
  });
  it('forgets after thirty days and not earlier', async () => {
    const [id] = await moveToTrash([at('/Download/a.txt')]);
    const item = trash.get().items[id];
    expect(daysLeft(item, item.at)).toBe(30);
    expect(expired([item], item.at + 29 * DAY)).toHaveLength(0);
    await emptyExpired(item.at + 30 * DAY);
    expect(trash.get().items).toEqual({});
    expect(await vfs.exists(TRASH, `/${id}`)).toBe(false);
  });
  it('deletes for good', async () => {
    await deleteForever(await moveToTrash([at('/Download/a.txt')]));
    expect(await names('/', TRASH)).toEqual([]);
  });
});

describe('what files are', () => {
  it('sorts them into categories', () => {
    expect(
      ['a.JPG', 'b.webm', 'c.mp3', 'd.pdf', 'e.zip', 'f.py', 'g.ipynb', 'h.bin'].map(categoryOf)
    ).toEqual(['images', 'videos', 'audio', 'documents', 'archives', 'code', 'documents', 'other']);
    expect(isText('/x/Dockerfile')).toBe(true);
    expect(isText('/x/model.safetensors')).toBe(false);
  });
  it('finds copies by content, not by size alone', async () => {
    await vfs.write('phone', '/Download/copy.txt', 'one');
    const all = (await vfs.tree('phone')).filter(({ type }) => type === 'file');
    const groups = await duplicates('phone', all);
    expect(groups.map((group) => group.map(({ name }) => name).sort())).toEqual([['a.txt', 'copy.txt']]);
  });
  it('measures folders and zips them', async () => {
    expect(await measure(at('/Download'))).toEqual({ size: 6, files: 2 });
    const path = await zipFiles([at('/Documents/deep'), at('/Download/a.txt')], at('/Download/all.zip'));
    const { unzipSync, strFromU8 } = await import('fflate');
    const inside = unzipSync(await vfs.read('phone', path));
    expect(Object.keys(inside).sort()).toEqual(['a.txt', 'deep/c.txt']);
    expect(strFromU8(inside['deep/c.txt'])).toBe('three');
  });
  it('keeps folders on top in every order', () => {
    const entry = (name: string, type: VStat['type'], size: number): VStat => ({
      path: `/${name}`,
      name,
      type,
      size,
      mtime: size
    });
    const list = [entry('b2', 'file', 2), entry('b10', 'file', 1), entry('z', 'dir', 0)];
    expect(sortEntries(list, 'name').map(({ name }) => name)).toEqual(['z', 'b2', 'b10']);
    expect(sortEntries(list, 'smallest').map(({ name }) => name)).toEqual(['z', 'b10', 'b2']);
  });
});

describe('stars and recents', () => {
  it('follow a file that moves', () => {
    toggleFavourite(at('/Documents/deep/c.txt'));
    noteOpened(at('/Documents/deep/c.txt'));
    noteOpened(at('/Documents/deep/c.txt'));
    followMove(at('/Documents/deep'), at('/Archive/deep', 'drive'));
    expect(isFavourite(files.get().favourites, at('/Archive/deep/c.txt', 'drive'))).toBe(true);
    expect(files.get().opened).toMatchObject([at('/Archive/deep/c.txt', 'drive')]);
    expect(toggleFavourite(at('/Archive/deep/c.txt', 'drive'))).toBe(false);
    expect(files.get().favourites).toEqual([]);
  });
});
