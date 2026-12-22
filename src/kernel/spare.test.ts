import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isSpared,
  keepFiles,
  keepSpare,
  readFiles,
  readSpare,
  spareInfo,
  SPARE_FILE_LIMIT,
  toBytes,
  toText
} from './spare';
import type { SavedPart } from './spare';

const world = (cash: number, over: Record<string, unknown> = {}): Map<string, SavedPart> =>
  new Map(
    Object.entries({
      player: { me: { setupComplete: true, firstName: 'Ada', lastName: 'Byron' } },
      bank: { cash },
      ...over
    }).map(([name, state]) => [name, { version: 1, state }])
  );
/** Text no compression makes much smaller. */
const noise = (length: number): string => {
  let seed = 7;
  return Array.from({ length }, () => {
    seed = (seed * 48271) % 2147483647;
    return String.fromCharCode(33 + (seed % 90));
  }).join('');
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('packing', () => {
  it('gives back every byte, whatever the length', () => {
    for (const length of [0, 1, 2, 7, 14, 15, 16, 29, 30, 31, 1000, 20_001]) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 131 + (i >> 3)) & 0xff);
      const text = toText(bytes);
      expect([...toBytes(text)]).toEqual([...bytes]);
      // Nothing a store for text might change: no control characters, no halves of a pair.
      expect(/[\u0000-\u001f\ud800-\udfff]/.test(text)).toBe(false);
    }
  });

  it('notices when a part of the text is missing', () => {
    const text = toText(new Uint8Array(3000).fill(9));
    expect(() => toBytes(text.slice(0, 500))).toThrow('not complete');
  });
});

describe('the copy of the world', () => {
  it('comes back as it was, keys included, without what can be fetched again', async () => {
    const parts = world(140e6, {
      note: { text: 'Grüße 🏝️ \ud83d' },
      mirrorCache: { pages: 'x'.repeat(5000) }
    });
    parts.set('secrets', { version: 1, state: { anthropicKey: 'mine' }, secret: true });
    expect(await keepSpare('now', { parts, disks: 'disks_1' }, 'abc')).toBe(true);
    const copy = await readSpare('now');
    expect(copy?.disks).toBe('disks_1');
    expect(copy?.parts.get('bank')).toEqual({ version: 1, state: { cash: 140e6 } });
    expect(copy?.parts.get('note')).toEqual(parts.get('note'));
    expect(copy?.parts.get('secrets')?.secret).toBe(true);
    expect(copy?.parts.has('mirrorCache')).toBe(false);
    expect(spareInfo('now')).toMatchObject({ player: 'Ada Byron', build: 'abc' });
  });

  it('is not made of a phone nobody has set up, and never in place of a good one', async () => {
    await keepSpare('now', { parts: world(5), disks: '' }, 'abc');
    const empty = world(0, { player: { me: null } });
    expect(await keepSpare('now', { parts: empty, disks: '' }, 'abc')).toBe(false);
    expect((await readSpare('now'))?.parts.get('bank')?.state).toEqual({ cash: 5 });
  });

  it('is dropped when the world was given up while it was being packed', async () => {
    expect(await keepSpare('now', { parts: world(5), disks: '' }, 'abc', () => false)).toBe(false);
    expect(spareInfo('now')).toBeNull();
  });

  it('makes room for itself: first the older copy goes, then the files', async () => {
    await keepSpare('before', { parts: world(1), disks: '' }, 'old');
    await keepFiles([{ volume: 'phone', path: '/a.txt', data: 'hello' }]);
    const put = Storage.prototype.setItem;
    let refuse = 1;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (refuse-- > 0) throw new DOMException('Full', 'QuotaExceededError');
      put.call(this, key, value);
    });
    expect(await keepSpare('now', { parts: world(2), disks: '' }, 'abc')).toBe(true);
    expect(spareInfo('before')).toBeNull();
    expect(await readFiles()).toHaveLength(1);
    refuse = 2;
    expect(await keepSpare('now', { parts: world(3), disks: '' }, 'abc')).toBe(true);
    expect(await readFiles()).toHaveLength(0);
    refuse = 99;
    expect(await keepSpare('now', { parts: world(4), disks: '' }, 'abc')).toBe(false);
    refuse = 0;
    expect((await readSpare('now'))?.parts.get('bank')?.state).toEqual({ cash: 3 });
  });

  it('says nothing instead of breaking when it was damaged', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await keepSpare('now', { parts: world(5), disks: '' }, 'abc');
    localStorage.setItem(
      'mirrorworld:spare:now',
      localStorage.getItem('mirrorworld:spare:now')!.slice(0, 40)
    );
    expect(await readSpare('now')).toBeNull();
    localStorage.setItem('mirrorworld:spare:now:info', '{');
    expect(spareInfo('now')).toBeNull();
  });
});

describe('the files', () => {
  it('come back as text or bytes, whichever they were', async () => {
    const bytes = Uint8Array.from([0, 255, 10, 13, 128]);
    await keepFiles([
      { volume: 'phone', path: '/Documents/Plan für 2027.txt', data: 'line\nnächste Zeile' },
      { volume: 'vm_1', path: '/root/w.bin', data: bytes },
      { volume: 'vm_1', path: '/root/empty', data: '' }
    ]);
    const files = await readFiles();
    expect(files.map(({ volume, path }) => `${volume}${path}`)).toEqual([
      'phone/Documents/Plan für 2027.txt',
      'vm_1/root/w.bin',
      'vm_1/root/empty'
    ]);
    expect(files[0].data).toBe('line\nnächste Zeile');
    expect([...(files[1].data as Uint8Array)]).toEqual([...bytes]);
    expect(files[2].data).toBe('');
  });

  it('leaves out the last ones when there is no room for all', async () => {
    const files = Array.from({ length: 6 }, (_, i) => ({
      volume: 'phone',
      path: `/${i}.txt`,
      data: noise(1_100_000) + i
    }));
    const kept = await keepFiles(files);
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(6);
    expect((await readFiles()).map(({ path }) => path)).toEqual(files.slice(0, kept).map(({ path }) => path));
  });

  it('knows what comes back by itself', () => {
    expect(isSpared('/root/site/app/page.tsx', 900)).toBe(true);
    expect(isSpared('/root/site/node_modules/next/index.js', 900)).toBe(false);
    expect(isSpared('/root/.cache/x', 900)).toBe(false);
    expect(isSpared('/root/model.bin', SPARE_FILE_LIMIT + 1)).toBe(false);
  });
});
