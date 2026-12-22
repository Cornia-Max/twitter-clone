import { strToU8, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { world } from '@/kernel/world';
import { player } from '@/world/player';
import { secrets, settings } from '@/world/settings';
import { exportWorld, readBackup, restoreWorld } from './backup';
import { quietHours } from './state';

const blob = (files: Record<string, string>): Blob =>
  new Blob([
    new Uint8Array(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
  ]);

describe('backup', () => {
  beforeEach(async () => {
    await vfs.eraseAll();
    settings.reset();
    secrets.set((s) => void (s.anthropicKey = 'sk-ant-api03-private'));
    world.set((s) => void (s.bornAt = 1000));
  });

  it('brings a world back as it was, without the key', async () => {
    settings.set((s) => void (s.dailyBudgetUsd = 7));
    await vfs.write('phone', '/Download/träin 1.py', 'print("hi")');
    await vfs.write('pod_1', '/data/x.png', new Uint8Array([1, 2, 255]));
    await vfs.mkdir('phone', '/Empty');
    const file = await exportWorld('Alex Rivera');
    expect(new TextDecoder().decode(await file.arrayBuffer())).not.toContain('sk-ant-api03-private');

    settings.set((s) => void (s.dailyBudgetUsd = 1));
    await vfs.write('phone', '/later.txt', 'x');
    const backup = await readBackup(file);
    expect(backup.manifest).toMatchObject({ player: 'Alex Rivera', files: 2 });
    expect(backup.state.secrets).toBeUndefined();
    await restoreWorld(backup);

    expect(settings.get().dailyBudgetUsd).toBe(7);
    expect(secrets.get().anthropicKey).toBe('sk-ant-api03-private');
    expect(await vfs.readText('phone', '/Download/träin 1.py')).toBe('print("hi")');
    expect([...(await vfs.read('pod_1', '/data/x.png'))]).toEqual([1, 2, 255]);
    expect((await vfs.stat('phone', '/Empty'))?.type).toBe('dir');
    expect(await vfs.exists('phone', '/later.txt')).toBe(false);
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
