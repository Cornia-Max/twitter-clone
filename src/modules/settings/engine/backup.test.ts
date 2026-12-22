import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spentToday, usage } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { slices } from '@/kernel/slice';
import { chooseSpeed, time } from '@/kernel/time';
import { vfs } from '@/kernel/vfs';
import { world } from '@/kernel/world';
import { notifications } from '@/world/comms';
import { player } from '@/world/player';
import { secrets, settings } from '@/world/settings';
import { exportWorld, readBackup, restoreWorld } from './backup';
import { quietHours } from './state';

const blob = (files: Record<string, string>): Blob =>
  new Blob([
    new Uint8Array(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
  ]);

afterEach(() => vi.restoreAllMocks());

describe('backup', () => {
  beforeEach(async () => {
    await vfs.eraseAll();
    settings.reset();
    secrets.set((s) => void (s.anthropicKey = 'sk-ant-api03-private'));
    world.set((s) => void (s.bornAt = 1000));
  });

  it('takes the date and the speed of the world along', async () => {
    clock.advance(9 * DAY);
    chooseSpeed(60);
    time.set((s) => void (s.stretches = [...clock.history()]));
    const saved = structuredClone(time.get());
    const backup = await readBackup(await exportWorld('Alex Rivera'));
    clock.resetOffset();
    chooseSpeed(1);
    time.reset();
    slices.importAll(backup.state);
    expect(time.get()).toEqual(saved);
    expect(time.get().speed).toBe(60);
    expect(saved.stretches.length).toBeGreaterThan(0);
    clock.resetOffset();
    time.reset();
  });

  it('brings a world back as it was, without the key', async () => {
    settings.set((s) => void (s.activity = 'busy'));
    await vfs.write('phone', '/Download/träin 1.py', 'print("hi")');
    await vfs.write('pod_1', '/data/x.png', new Uint8Array([1, 2, 255]));
    await vfs.mkdir('phone', '/Empty');
    const file = await exportWorld('Alex Rivera');
    expect(new TextDecoder().decode(await file.arrayBuffer())).not.toContain('sk-ant-api03-private');

    settings.set((s) => void (s.activity = 'calm'));
    await vfs.write('phone', '/later.txt', 'x');
    const backup = await readBackup(file);
    expect(backup.manifest).toMatchObject({ player: 'Alex Rivera', files: 2 });
    expect(backup.state.secrets).toBeUndefined();
    await restoreWorld(backup);

    expect(settings.get().activity).toBe('busy');
    expect(secrets.get().anthropicKey).toBe('sk-ant-api03-private');
    expect(await vfs.readText('phone', '/Download/träin 1.py')).toBe('print("hi")');
    expect([...(await vfs.read('pod_1', '/data/x.png'))]).toEqual([1, 2, 255]);
    expect((await vfs.stat('phone', '/Empty'))?.type).toBe('dir');
    expect(await vfs.exists('phone', '/later.txt')).toBe(false);
  });

  it('leaves the current world alone when the import fails halfway, and says so', async () => {
    await vfs.write('phone', '/theirs-1.txt', '1');
    await vfs.write('phone', '/theirs-2.txt', '2');
    settings.set((s) => void (s.activity = 'busy'));
    const backup = await readBackup(await exportWorld('Alex'));
    await vfs.eraseAll();
    await vfs.write('phone', '/mine.txt', 'mine');
    settings.set((s) => void (s.activity = 'calm'));

    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (String(key).endsWith('/theirs-2.txt')) throw new DOMException('Full.', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    await expect(restoreWorld(backup)).rejects.toThrow(/enough space/);
    expect((await vfs.tree('phone')).map(({ path }) => path)).toEqual(['/mine.txt']);
    expect(await vfs.readText('phone', '/mine.txt')).toBe('mine');
    expect(settings.get().activity).toBe('calm');
    expect(notifications.get().items[0]).toMatchObject({ appId: 'settings', path: '/data' });
  });

  it.each([
    ['Connection is closing', 'Connection is closing.'],
    ['', 'The browser could not save it.']
  ])('gives the reason of a failure as a sentence: "%s"', async (message, sentence) => {
    await vfs.write('phone', '/notes.txt', 'theirs');
    const backup = await readBackup(await exportWorld('Alex'));
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (String(key).endsWith('/notes.txt')) throw new DOMException(message, 'UnknownError');
      return put.call(this, value, key);
    });
    await expect(restoreWorld(backup)).rejects.toHaveProperty('message', sentence);
  });

  it('never touches what the key has really spent, nor its limit', async () => {
    settings.set((s) => void (s.dailyBudgetUsd = 50));
    usage.reset();
    const backup = await readBackup(await exportWorld('Alex'));
    settings.set((s) => void (s.dailyBudgetUsd = 2));
    usage.set((s) => {
      s.days[new Date().toLocaleDateString('en-CA')] = {
        usd: 1.99,
        calls: 1,
        tokensIn: 1,
        tokensOut: 1,
        byTask: {}
      };
    });
    await restoreWorld(backup);
    expect(spentToday()).toBe(1.99);
    expect(settings.get().dailyBudgetUsd).toBe(2);
  });

  it('ignores the bill that older backups still contain', async () => {
    const file = blob({
      'manifest.json': JSON.stringify({ app: 'mirrorworld', format: 1 }),
      'state/player.json': '{}',
      'state/world.json': '{}',
      'state/usage.json': JSON.stringify({ days: {}, totalUsd: 0 })
    });
    usage.set((s) => void (s.totalUsd = 4.2));
    const backup = await readBackup(file);
    expect(backup.state.usage).toBeUndefined();
    await restoreWorld(backup);
    expect(usage.get().totalUsd).toBe(4.2);
  });

  it('packs what is left when files disappear meanwhile', async () => {
    await vfs.write('phone', '/a.txt', 'a');
    await vfs.write('phone', '/b.txt', 'b');
    const read = vfs.read;
    vi.spyOn(vfs, 'read').mockImplementation(async (volume, path) => {
      const data = await read(volume, path);
      if (path === '/a.txt') await vfs.rm('phone', '/b.txt');
      return data;
    });
    const backup = await readBackup(await exportWorld('Alex'));
    expect(backup.manifest.files).toBe(1);
    expect(backup.files.map(({ path }) => path)).toEqual(['/a.txt']);
  });

  it('refuses keys under a disguised name', async () => {
    const file = blob({
      'manifest.json': JSON.stringify({ app: 'mirrorworld', format: 1 }),
      'state/player.json': '{}',
      'state/world.json': '{}',
      'state/%73ecrets.json': JSON.stringify({ anthropicKey: 'sk-ant-theirs' })
    });
    const backup = await readBackup(file);
    expect(backup.state.secrets).toBeUndefined();
    await restoreWorld({ ...backup, state: { ...backup.state, secrets: { anthropicKey: 'sk-ant-theirs' } } });
    expect(secrets.get().anthropicKey).toBe('sk-ant-api03-private');
  });

  it('resets state the backup does not know', async () => {
    const file = blob({
      'manifest.json': JSON.stringify({ app: 'mirrorworld', format: 1 }),
      'state/player.json': JSON.stringify(player.get()),
      'state/world.json': JSON.stringify({ bornAt: 5 }),
      'state/secrets.json': JSON.stringify({ anthropicKey: 'sk-ant-evil' })
    });
    quietHours.set((s) => void (s.from = 5));
    await restoreWorld(await readBackup(file));
    expect(quietHours.get().from).toBe(22 * 60);
    expect(world.get().bornAt).toBe(5);
    expect(secrets.get().anthropicKey).toBe('sk-ant-api03-private');
    await slices.flushAll();
  });

  it('refuses anything that is not a whole backup', async () => {
    await expect(readBackup(new Blob(['hello']))).rejects.toThrow(/not a zip/);
    await expect(readBackup(blob({ 'a.txt': 'x' }))).rejects.toThrow(/not a Mirrorworld backup/);
    await expect(
      readBackup(blob({ 'manifest.json': JSON.stringify({ app: 'mirrorworld', format: 99 }) }))
    ).rejects.toThrow(/newer version/);
    await expect(
      readBackup(
        blob({ 'manifest.json': JSON.stringify({ app: 'mirrorworld', format: 1 }), 'state/a.json': '{' })
      )
    ).rejects.toThrow(/damaged/);
  });
});
