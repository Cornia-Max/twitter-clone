import { beforeAll, describe, expect, it } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { addressOf, provideDrive } from '@/modules/device/drive/drive';
import { shareWithPlayer } from '@/modules/device/drive/shared';
import { describeDriveLink } from '@/modules/google/engine/files';
import { createAccount } from '@/world/accounts';
import { openByKey, placeOf } from './library';
import { drivePath, routeOf } from './store';
import type { SharedFile } from '@/modules/device/drive/shared';

const NOTEBOOK = JSON.stringify({
  nbformat: 4,
  nbformat_minor: 0,
  metadata: {},
  cells: [{ cell_type: 'code', metadata: {}, source: ['print("hello")'], outputs: [], execution_count: null }]
});

describe('a file somebody else opened for the player', () => {
  let item: SharedFile;
  beforeAll(async () => {
    await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
    provideDrive();
    const done = await shareWithPlayer(
      { id: 'dana', name: 'Dana Whitlock', handles: { email: 'dana@example.com' } } as never,
      { name: 'demo.ipynb', data: NOTEBOOK }
    );
    if (typeof done === 'string') throw new Error(done);
    item = done;
  });

  it('is found by its link', async () => {
    expect(await describeDriveLink(addressOf(item.id))).toContain('demo.ipynb');
  });

  it('opens in Colab as a notebook that is not the player’s own', async () => {
    const id =
      /\/d\/([\w-]+)/.exec(addressOf(item.id))?.[1] ?? /\/drive\/([\w-]+)/.exec(addressOf(item.id))?.[1];
    const place = placeOf(`/drive/${id}`);
    expect(place).toEqual({ kind: 'notebook', key: `shared:drive_shared${item.path}` });
    const { key } = place as { key: string };
    expect(placeOf(routeOf(key))).toEqual(place);
    expect(drivePath(key)).toBeNull();
    const doc = await openByKey(key);
    expect(doc.get().cells[0].source).toContain('hello');
    expect(await vfs.exists('drive_shared', item.path)).toBe(true);
  });
});
