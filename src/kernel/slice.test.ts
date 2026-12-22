import { IDBFactory } from 'fake-indexeddb';
import { clear as stateClear, createStore, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as SliceModule from './slice';

const quota = (): never => {
  throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
};
/** What a browser has on disk, seen from outside the kernel. */
const disk = () => createStore('mirrorworld', 'slices');
const onDisk = async (name: string): Promise<unknown> => (await get<{ state: unknown }>(name, disk()))?.state;

/** A page load: the modules start from nothing, the disk stays. */
async function load(): Promise<typeof SliceModule> {
  vi.resetModules();
  return import('./slice');
}

/** Lets time pass in small steps, so that the disk can answer in between. */
async function pass(seconds: number): Promise<void> {
  for (let i = 0; i < seconds * 10; i++) {
    await vi.advanceTimersByTimeAsync(100);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('reading the saved world', () => {
  it('tries again when a read fails', async () => {
    await set('t_money', { version: 1, state: { cash: 1000 } }, disk());
    const { createSlice, slices } = await load();
    const money = createSlice('t_money', () => ({ cash: 0 }));
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementationOnce(() => {
      throw new DOMException('Internal error.', 'UnknownError');
    });
    const boot = slices.hydrateAll();
    await pass(6);
    await boot;
    expect(money.get()).toEqual({ cash: 1000 });
  });

  it('refuses to start and writes nothing when the world stays unreadable', async () => {
    await set('t_money', { version: 1, state: { cash: 1000 } }, disk());
    const { createSlice, slices } = await load();
    const money = createSlice('t_money', () => ({ cash: 0 }));
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new DOMException('Internal error.', 'UnknownError');
    });
    const boot = expect(slices.hydrateAll()).rejects.toThrow('Internal error');
    await pass(6);
    await boot;
    money.set((s) => void (s.cash += 1));
    await pass(6);
    await slices.flushAll();
    expect(await onDisk('t_money')).toEqual({ cash: 1000 });
  });

  it('gives slices of screens loaded after the start what was saved', async () => {
    await set('t_setup', { version: 1, state: { step: 'capital' } }, disk());
    const { createSlice, slices } = await load();
    await slices.hydrateAll();
    expect(slices.exportAll().t_setup).toEqual({ step: 'capital' });
    const setup = createSlice('t_setup', () => ({ step: 'welcome', later: 1 }));
    expect(setup.get()).toEqual({ step: 'capital', later: 1 });
    setup.set((s) => void (s.step = 'sim'));
    await slices.flushAll();
    expect(await onDisk('t_setup')).toEqual({ step: 'sim', later: 1 });
  });
});

describe('saving the world', () => {
  it('keeps trying after a failed save and says so until it worked', async () => {
    const { createSlice, saving, slices } = await load();
    await slices.hydrateAll();
    const money = createSlice('t_money', () => ({ cash: 0 }));
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(quota);
    money.set((s) => void (s.cash = 5));
    await slices.flushAll();
    expect(saving.get().problem).toMatchObject({ full: true });
    put.mockRestore();
    await pass(6);
    await slices.flushAll();
    expect(await onDisk('t_money')).toEqual({ cash: 5 });
    expect(saving.get().problem).toBeNull();
  });

  it('replaces everything but secrets, or nothing', async () => {
    const { createSlice, slices } = await load();
    await set('t_lazy', { version: 1, state: { old: true } }, disk());
    await slices.hydrateAll();
    const open = createSlice('t_open', () => ({ a: 1 }));
    const key = createSlice('t_key', () => ({ key: '' }), { secret: true });
    open.set((s) => void (s.a = 2));
    key.set((s) => void (s.key = 'mine'));
    await slices.flushAll();

    const put = IDBObjectStore.prototype.put;
    let writes = 0;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      return ++writes > 1 ? quota() : put.apply(this, args);
    });
    const next = { t_open: { a: 3 }, t_key: { key: 'theirs' }, t_new: { b: 1 } };
    await expect(slices.replaceAll(next, 'disks_1')).rejects.toThrow();
    spy.mockRestore();
    expect(open.get()).toEqual({ a: 2 });
    expect(await onDisk('t_open')).toEqual({ a: 2 });
    expect(await onDisk('t_lazy')).toEqual({ old: true });

    await slices.replaceAll(next, 'disks_1');
    expect(open.get()).toEqual({ a: 3 });
    expect(key.get()).toEqual({ key: 'mine' });
    expect(await onDisk('t_open')).toEqual({ a: 3 });
    expect(await onDisk('t_key')).toEqual({ key: 'mine' });
    expect(await onDisk('t_new')).toEqual({ b: 1 });
    expect(await onDisk('t_lazy')).toBeUndefined();
  });
});

describe('a world the browser has deleted', () => {
  const mine = { me: { setupComplete: true, firstName: 'Ada', lastName: 'Byron' } };
  /** What compresses the copy works outside the clock of these tests. */
  const settled = async <T>(work: Promise<T>): Promise<T> => {
    let over = false;
    void work.finally(() => (over = true)).catch(() => undefined);
    while (!over) await pass(0.5);
    return work;
  };
  /** A phone that is lived with, and its copy. */
  async function lived(): Promise<void> {
    const { createSlice, slices } = await load();
    const { keepSpare } = await import('./spare');
    await slices.hydrateAll();
    const player = createSlice('player', () => ({ me: null as object | null }));
    const money = createSlice('t_money', () => ({ cash: 0 }));
    const key = createSlice('t_key', () => ({ key: '' }), { secret: true });
    player.set((s) => void Object.assign(s, mine));
    money.set((s) => void (s.cash = 140e6));
    key.set((s) => void (s.key = 'mine'));
    await slices.flushAll();
    const copy = { parts: slices.snapshot(), disks: 'disks_7' };
    expect(await settled(keepSpare('now', copy, 'abc'))).toBe(true);
  }
  beforeEach(() => localStorage.clear());

  it('comes back from the copy, keys and disks included, and is on disk again', async () => {
    await lived();
    vi.stubGlobal('indexedDB', new IDBFactory());
    const { createSlice, slices } = await load();
    const money = createSlice('t_money', () => ({ cash: 0 }));
    const key = createSlice('t_key', () => ({ key: '' }), { secret: true });
    await settled(slices.hydrateAll());
    expect(slices.wasRescued()).toBe(true);
    expect(money.get()).toEqual({ cash: 140e6 });
    expect(key.get()).toEqual({ key: 'mine' });
    expect(await onDisk('t_money')).toEqual({ cash: 140e6 });
    expect(await get('#disks', disk())).toBe('disks_7');
  });

  it('is left alone while it is there, however old the copy', async () => {
    await lived();
    await set('t_money', { version: 1, state: { cash: 3 } }, disk());
    const { createSlice, slices } = await load();
    const money = createSlice('t_money', () => ({ cash: 0 }));
    await settled(slices.hydrateAll());
    expect(slices.wasRescued()).toBe(false);
    expect(money.get()).toEqual({ cash: 3 });
  });

  it('goes back to an older copy in one step, or not at all', async () => {
    await lived();
    const { createSlice, slices } = await load();
    const { readSpare } = await import('./spare');
    const money = createSlice('t_money', () => ({ cash: 0 }));
    await settled(slices.hydrateAll());
    const copy = (await settled(readSpare('now')))!;
    money.set((s) => void (s.cash = 1));
    await set('t_newer', { version: 1, state: {} }, disk());
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(quota);
    await expect(slices.goBackTo(copy)).rejects.toThrow();
    put.mockRestore();
    expect(slices.mayWrite()).toBe(true);
    expect(await onDisk('t_newer')).toEqual({});

    await slices.goBackTo(copy);
    money.set((s) => void (s.cash = 2));
    await slices.flushAll();
    expect(await onDisk('t_money')).toEqual({ cash: 140e6 });
    expect(await onDisk('t_newer')).toBeUndefined();
  });

  it('is written once more when the database goes while the page is open', async () => {
    await lived();
    const { createSlice, slices } = await load();
    const money = createSlice('t_money', () => ({ cash: 0 }));
    createSlice('player', () => ({ me: null as object | null }));
    await settled(slices.hydrateAll());
    expect(await settled(slices.heal())).toBe(false);
    await stateClear(disk());
    money.set((s) => void (s.cash = 9));
    expect(await settled(slices.heal())).toBe(true);
    expect(await onDisk('t_money')).toEqual({ cash: 9 });
    expect(await onDisk('player')).toEqual(mine);
  });
});
