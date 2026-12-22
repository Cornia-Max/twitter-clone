import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { MINUTE, SECOND } from '@/kernel/clock';
import { holdTime, watchPrograms } from '@/kernel/time';
import { runtimeState } from '@/kernel/world';
import { notifications } from '@/world/comms';
import { player } from '@/world/player';
import { os, osUi } from '../api';
import { settings } from '@/world/settings';
import { fileMade } from './save-file';
import { followUpdates } from './update-watch';
import { installUpdate, isOutdated, reload, update, versions } from './updates';
import { latest, newSince, WHATS_NEW } from './whats-new';
import type { Player } from '@/contracts/identity';

const order: string[] = [];
vi.mock('@/kernel/keep', async (original) => ({
  ...(await original<object>()),
  keepNow: () => Promise.resolve(void order.push('copy'))
}));
vi.mock('./save-file', async (original) => ({
  ...(await original<object>()),
  saveFile: () => {
    order.push('file');
    return Promise.resolve({ name: 'world.zip', size: 1 });
  }
}));

/** The version a manifest is asked for, and the one the page itself has. */
let online = 'abc';
let connected = true;
const restarted = vi.fn(() => void order.push('restart'));
const visible = (on: boolean): void => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: !on });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
};
const site = vi.fn((url: string) => {
  if (!connected) return Promise.reject(new TypeError('offline'));
  if (url.startsWith('/_next')) {
    const status = url.includes(`/${online}/`) ? 200 : 404;
    return Promise.resolve({ status, ok: status === 200 });
  }
  return Promise.resolve({ ok: true, text: () => Promise.resolve(`{"buildId":"${online}"}`) });
});

beforeEach(() => {
  online = 'abc';
  connected = true;
  Object.assign(window, { __NEXT_DATA__: { buildId: 'abc' } });
  vi.stubGlobal('fetch', site);
  vi.stubGlobal('location', { pathname: '/', reload: restarted });
  sessionStorage.clear();
  restarted.mockClear();
  order.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

it('knows that the site has moved on when its files are gone, and only then', async () => {
  expect(await isOutdated()).toBe(false);
  online = 'def';
  expect(await isOutdated()).toBe(true);
  connected = false;
  expect(await isOutdated()).toBe(false);
  vi.stubGlobal('fetch', () => Promise.resolve({ status: 503, ok: false }));
  expect(await isOutdated()).toBe(false);
  expect(reload).toBeTypeOf('function');
});

describe('a phone that is open', () => {
  let stop = (): void => undefined;
  const wait = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
  const told = () => notifications.get().items.find(({ group }) => group === 'system-update');

  beforeEach(() => {
    vi.useFakeTimers();
    for (const slice of [notifications, update, versions, os, osUi]) slice.reset();
    versions.set((s) => void Object.assign(s, { build: 'abc', seen: latest() }));
    player.set((s) => void (s.me = { setupComplete: true } as Player));
    runtimeState.set((s) => void (s.phase = 'running'));
    os.set((s) => void (s.front = 'x'));
    osUi.set((s) => void (s.locked = false));
    visible(true);
    stop = followUpdates();
  });
  afterEach(() => {
    stop();
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('tells somebody who is using it, and leaves them alone for an hour when they say later', async () => {
    await wait(10 * SECOND);
    online = 'def';
    await wait(5 * MINUTE);
    expect(told()?.ongoing).toBe(true);
    expect(restarted).not.toHaveBeenCalled();
    bus.emit('notification.action', { item: told()!, action: 'later' });
    await wait(50 * MINUTE);
    expect(told()).toBeUndefined();
    await wait(15 * MINUTE);
    expect(told()).toBeDefined();
  });

  it('installs when the player comes back after a while', async () => {
    await wait(10 * SECOND);
    online = 'def';
    visible(false);
    await wait(2 * MINUTE);
    visible(true);
    await wait(3 * SECOND);
    expect(order).toEqual(['copy', 'restart']);
    expect(versions.get().tried).toBe('abc');
  });

  it('installs on a home screen nobody touches', async () => {
    os.set((s) => void (s.front = null));
    online = 'def';
    await wait(40 * SECOND);
    window.dispatchEvent(new Event('pointerdown'));
    await wait(40 * SECOND);
    expect(restarted).not.toHaveBeenCalled();
    await wait(30 * SECOND);
    expect(restarted).toHaveBeenCalledTimes(1);
  });

  it('does not restart twice for the same version', async () => {
    versions.set((s) => void (s.tried = 'abc'));
    os.set((s) => void (s.front = null));
    online = 'def';
    await wait(20 * MINUTE);
    expect(restarted).not.toHaveBeenCalled();
    expect(told()).toBeDefined();
  });

  it('stops no program, no call and no text by itself', async () => {
    os.set((s) => void (s.front = null));
    const off = watchPrograms(() => [{ name: 'train.py', where: 'vast-7f21', stop: () => undefined }]);
    online = 'def';
    await wait(6 * MINUTE);
    expect(told()?.body).toContain('train.py on vast-7f21');
    off();
    const end = holdTime('call', () => ({ why: 'You are on the phone with Maria' }));
    await wait(2 * MINUTE);
    expect(told()?.body).toContain('You are on the phone with Maria');
    end();
    const field = document.body.appendChild(document.createElement('textarea'));
    field.value = 'Dear Maria';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(2 * MINUTE);
    expect(told()?.body).toContain('typed');
    expect(restarted).not.toHaveBeenCalled();
    field.value = '';
    await wait(10 * SECOND);
    expect(restarted).toHaveBeenCalledTimes(1);
  });

  it('puts the world into a file first when the player restarts it, unless there is a fresh one', async () => {
    online = 'def';
    settings.reset();
    void installUpdate();
    await wait(4 * SECOND);
    expect(order).toEqual(['copy', 'file', 'restart']);
    order.length = 0;
    fileMade();
    update.set((s) => void (s.installing = false));
    void installUpdate();
    await wait(4 * SECOND);
    expect(order).toEqual(['copy', 'restart']);
    settings.reset();
    settings.set((s) => void (s.fileBeforeUpdate = false));
    order.length = 0;
    update.set((s) => void (s.installing = false));
    void installUpdate();
    await wait(4 * SECOND);
    expect(order).toEqual(['copy', 'restart']);
  });

  it('never restarts into nothing', async () => {
    online = 'def';
    await wait(6 * MINUTE);
    connected = false;
    const done = installUpdate();
    await wait(2 * SECOND);
    expect(await done).toBe(false);
    expect(update.get()).toMatchObject({ installing: false, problem: 'offline', ready: true });
    expect(restarted).not.toHaveBeenCalled();
  });
});

describe('what is new', () => {
  const start = (): string[] => {
    followUpdates()();
    return notifications
      .get()
      .items.filter(({ group }) => group === 'system-updated')
      .map(({ body }) => body);
  };
  beforeEach(() => {
    notifications.reset();
    versions.reset();
    player.set((s) => void (s.me = { setupComplete: true } as Player));
  });

  it('is told once to a world that is older than this, with everything', () => {
    expect(start()).toHaveLength(1);
    expect(versions.get()).toMatchObject({ unread: true, since: null, seen: latest() });
    notifications.reset();
    expect(start()).toHaveLength(0);
  });
  it('is not told to a new world', () => {
    player.set((s) => void (s.me = null));
    expect(start()).toHaveLength(0);
    player.set((s) => void (s.me = { setupComplete: true } as Player));
    expect(start()).toHaveLength(0);
    expect(newSince(versions.get().since)).toHaveLength(0);
  });
  it('starts after the last entry the player had, and goes on from what they have not read', () => {
    const { id, at } = WHATS_NEW[2];
    versions.set((s) => void Object.assign(s, { build: 'old', seen: { id, at }, since: { id, at } }));
    expect(start()[0]).toBe(`${WHATS_NEW[0].title} and ${WHATS_NEW[1].title}`);
    expect(newSince(versions.get().since)).toHaveLength(2);
  });
  it('has entries that can be told apart, newest first', () => {
    expect(new Set(WHATS_NEW.map(({ id }) => id)).size).toBe(WHATS_NEW.length);
    const times = WHATS_NEW.map(({ at }) => Date.parse(at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    for (const { app, icon, title, text } of WHATS_NEW) {
      expect(app ?? icon).toBeTruthy();
      expect(title + text).not.toContain('!');
    }
  });
});
