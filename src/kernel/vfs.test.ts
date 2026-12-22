import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { slices } from './slice';
import { vfs } from './vfs';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

beforeEach(async () => {
  await vfs.eraseAll();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a second set of disks', () => {
  it('stays out of sight until it is adopted, and then replaces the first', async () => {
    await vfs.write('phone', '/old.txt', 'old');
    const id = await vfs.prepare({
      folders: { phone: ['/Empty'] },
      files: [{ volume: 'phone', path: '/a/new.txt', data: bytes('new') }]
    });
    await vfs.flush();
    expect(await vfs.volumes()).toEqual(['phone']);
    expect(await vfs.readText('phone', '/old.txt')).toBe('old');
    expect(await vfs.exists('phone', '/a/new.txt')).toBe(false);

    await slices.replaceAll({}, id);
    vfs.adopt(id);
    await vfs.sweep();
    expect(await vfs.volumes()).toEqual(['phone']);
    expect(await vfs.readText('phone', '/a/new.txt')).toBe('new');
    expect(await vfs.exists('phone', '/old.txt')).toBe(false);

    vi.resetModules();
    const { vfs: reloaded } = await import('./vfs');
    expect((await reloaded.list('phone')).map(({ name }) => name)).toEqual(['a', 'Empty']);
    expect(await reloaded.readText('phone', '/a/new.txt')).toBe('new');
  });
});

it('writes the list of files again after a failed save', async () => {
  await vfs.write('phone', '/a.txt', 'a');
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('Full.', 'QuotaExceededError');
  });
  await vfs.flush();
  put.mockRestore();
  await vfs.flush();
  vi.resetModules();
  const { vfs: reloaded } = await import('./vfs');
  expect(await reloaded.readText('phone', '/a.txt')).toBe('a');
});
