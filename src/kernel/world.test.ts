import { createStore, get, set } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from './clock';
import type { ModuleDef } from '@/contracts/module';

const START = Date.UTC(2026, 11, 22, 12);

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({
    now: START,
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const disk = createStore('mirrorworld', 'slices');

describe('the world', () => {
  it('goes on when the clock of the computer is put back', async () => {
    const { clock: itsClock } = await import('./clock');
    const { bootWorld, stopWorld, world } = await import('./world');
    const run = vi.fn();
    const slow = vi.fn();
    const module = {
      id: 't',
      ticks: [
        { everyMs: 10_000, run },
        { everyMs: HOUR, run: slow }
      ]
    } as ModuleDef;
    const boot = bootWorld([module]);
    await vi.advanceTimersByTimeAsync(100);
    await boot;
    await vi.advanceTimersByTimeAsync(MINUTE);
    const usual = run.mock.calls.length;
    expect(usual).toBeGreaterThanOrEqual(6);

    const before = itsClock.now();
    vi.setSystemTime(clock.now() - 6 * HOUR);
    expect(itsClock.now()).toBeGreaterThanOrEqual(before);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(run.mock.calls.length - usual).toBeGreaterThanOrEqual(5);
    expect(slow).toHaveBeenCalledTimes(1);
    expect(world.get().lastTickAt).toBeLessThanOrEqual(itsClock.now());
    // One minute later, not six hours earlier.
    expect(itsClock.now() - before).toBeGreaterThanOrEqual(MINUTE);
    expect(itsClock.now() - before).toBeLessThan(2 * MINUTE);
    await stopWorld();
  });

  it('does not start on top of a world it cannot read', async () => {
    await set('t_mail', { version: 1, state: { items: ['letter'] } }, disk);
    const { bootWorld, runtimeState } = await import('./world');
    const { createSlice, slices } = await import('./slice');
    const mail = createSlice('t_mail', () => ({ items: [] as string[] }));
    const start = vi.fn();
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new DOMException('Internal error.', 'UnknownError');
    });
    const boot = bootWorld([{ id: 't', start } as unknown as ModuleDef]);
    for (let i = 0; i < 60; i++) {
      await vi.advanceTimersByTimeAsync(100);
      await new Promise((resolve) => setImmediate(resolve));
    }
    await boot;
    expect(runtimeState.get().phase).toBe('unreadable');
    expect(start).not.toHaveBeenCalled();
    mail.set((s) => void s.items.push('spam'));
    await slices.flushAll();
    expect(await get('t_mail', disk)).toMatchObject({ state: { items: ['letter'] } });
  });

  const until = async (done: () => boolean): Promise<void> => {
    for (let i = 0; i < 60 && !done(); i++) {
      await vi.advanceTimersByTimeAsync(50);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  it('shows what was saved while the modules are still on their way, and starts nothing before', async () => {
    await set('t_look', { version: 1, state: { theme: 'dark' } }, disk);
    const { bootWorld, runtimeState, stopWorld } = await import('./world');
    const { createSlice } = await import('./slice');
    const look = createSlice('t_look', () => ({ theme: 'light' }));
    const start = vi.fn();
    let arrive = (_: ModuleDef[]): void => undefined;
    const boot = bootWorld(() => new Promise((resolve) => (arrive = resolve)));
    await until(() => runtimeState.get().phase === 'waking');
    expect(runtimeState.get().phase).toBe('waking');
    expect(look.get().theme).toBe('dark');
    arrive([{ id: 't', start } as unknown as ModuleDef]);
    await until(() => runtimeState.get().phase === 'running');
    await boot;
    expect(start).toHaveBeenCalledTimes(1);
    await stopWorld();
  });

  it('says so when the modules cannot be had, and loses nothing', async () => {
    await set('t_mail', { version: 1, state: { items: ['letter'] } }, disk);
    const { bootWorld, runtimeState } = await import('./world');
    const boot = bootWorld(() => Promise.reject(new Error('Failed to load chunk')));
    await until(() => runtimeState.get().phase === 'unreachable');
    await boot;
    expect(runtimeState.get().phase).toBe('unreachable');
    expect(await get('t_mail', disk)).toMatchObject({ state: { items: ['letter'] } });
  });
});
