import { describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { addressOf, arrange, drive, ensureLink, matches, moveLinks, setOpen, typeOf, upload } from './drive';
import type { VStat } from '@/kernel/vfs';

const NOW = new Date(2026, 5, 15, 12).getTime();
const entry = (name: string, extra: Partial<VStat> = {}): VStat => ({
  path: `/${name}`,
  name,
  type: 'file',
  size: 1,
  mtime: NOW,
  ...extra
});

describe('drive', () => {
  it('sorts with the folders first', () => {
    const list = [entry('b10.txt', { size: 5 }), entry('b2.txt', { size: 9 }), entry('z', { type: 'dir' })];
    expect(arrange(list, 'name', false).map(({ name }) => name)).toEqual(['z', 'b2.txt', 'b10.txt']);
    expect(arrange(list, 'size', true).map(({ name }) => name)).toEqual(['z', 'b2.txt', 'b10.txt']);
    expect(arrange(list, 'name', true)[0].name).toBe('z');
  });
  it('filters by type and age', () => {
    expect(typeOf(entry('a.ipynb'))).toBe('notebooks');
    expect(matches(entry('a.png'), { type: 'images', modified: 'today' }, NOW)).toBe(true);
    expect(matches(entry('a.png', { mtime: NOW - DAY }), { modified: 'today' }, NOW)).toBe(false);
    expect(matches(entry('a.png', { mtime: NOW - 6 * DAY }), { modified: 'week' }, NOW)).toBe(true);
    expect(matches(entry('a.png', { mtime: NOW - 200 * DAY }), { modified: 'year' }, NOW)).toBe(false);
  });
  it('keeps the link of a file that moves', () => {
    const id = ensureLink('/a/b.txt');
    setOpen('/a/b.txt', true);
    expect(id).toHaveLength(33);
    moveLinks({ volume: 'drive', path: '/a' }, { volume: 'drive', path: '/c' });
    expect(drive.get().links[id]).toMatchObject({ path: '/c/b.txt', open: true });
    expect(ensureLink('/c/b.txt')).toBe(id);
    expect(addressOf(id)).toContain(`/file/d/${id}/view`);
  });
  it('takes files and folders until it is full', async () => {
    const source = (name: string, path = name): { file: File; relativePath: string } => ({
      file: new File(['hey'], name),
      relativePath: path
    });
    expect(await upload([source('x.txt')], '/up', 2)).toMatchObject({
      paths: [],
      problem: expect.stringMatching(/storage/) as string
    });
    expect((await upload([source('x.txt'), source('x.txt')], '/up', 99)).paths).toEqual([
      '/up/x.txt',
      '/up/x (1).txt'
    ]);
    const folder = [source('a.js', 'site/a.js'), source('b.js', 'site/lib/b.js')];
    expect((await upload(folder, '/up', 99)).paths).toEqual(['/up/site']);
    expect((await upload(folder, '/up', 99)).paths).toEqual(['/up/site (1)']);
    expect(await vfs.readText('drive', '/up/site (1)/lib/b.js')).toBe('hey');
  });
});
