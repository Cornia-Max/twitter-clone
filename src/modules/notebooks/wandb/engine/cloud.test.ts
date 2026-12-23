import { beforeEach, describe, expect, it } from 'vitest';
import { service } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { answerCall } from '@/modules/runtime/python/hosts';
import { recorded, startCloud } from './cloud';
import { createKey, enter, wandb } from './state';
import type { PythonCaller } from '@/modules/runtime/python';

const ends: (() => void)[] = [];
const caller = {
  host: { volume: 'w' },
  onEnd: (_kind: string, cleanup: () => void) => (ends.push(cleanup), () => undefined)
} as unknown as PythonCaller;
const call = async (verb: string, payload: object): Promise<{ value?: never; error?: string }> =>
  JSON.parse(await answerCall(`wandb.${verb}`, JSON.stringify(payload), caller)) as never;

let key = '';
beforeEach(async () => {
  recorded.reset();
  startCloud();
  await recorded.ready;
  await enter({ name: 'Ann Lee', email: 'ann@gmail.com', via: 'google' });
  ({ key } = createKey('laptop'));
});
const start = (id: string, more: object = {}): ReturnType<typeof call> =>
  call('start', { key, project: 'demo', id, config: { lr: 0.1, model: { dim: 8 } }, ...more });
const rows = (from: number, to: number): object[] =>
  Array.from({ length: to - from }, (_, i) => ({
    _step: from + i,
    _runtime: from + i,
    loss: 1 / (from + i + 1)
  }));

describe('runs a script sends', () => {
  it('knows whose key it is and refuses any other', async () => {
    expect((await call('viewer', { key })).value).toEqual({ username: 'ann-lee', name: 'Ann Lee' });
    expect((await call('viewer', { key: 'x'.repeat(40) })).value).toBeNull();
    expect((await start('a', { key: 'nope' })).error).toBe('user is not logged in');
    expect((await start('a', { entity: 'somebody' })).error).toContain('entity somebody not found');
  });

  it('keeps settings, charts, log and pictures, and how it ended', async () => {
    await start('a');
    await call('log', {
      key,
      id: 'a',
      rows: [
        {
          _step: 0,
          _runtime: 1,
          loss: 2,
          note: 'x',
          pic: { _type: 'images-file', path: 'media/images/p.png' }
        }
      ],
      output: 'hello\n',
      files: [{ path: 'media/images/p.png', data: btoa('png') }]
    });
    await call('finish', { key, id: 'a', rows: [], summary: { best: 1, _step: 0 }, exitCode: 0 });
    const run = recorded.get().items.a;
    expect(run).toMatchObject({
      state: 'finished',
      config: { lr: 0.1, 'model.dim': 8 },
      summary: { best: 1 },
      media: [{ key: 'pic', step: 0, kind: 'images' }]
    });
    expect(run.history.map(({ values }) => values)).toEqual([{ loss: 2 }]);
    expect(await vfs.readText('wandb_a', '/output.log')).toBe('hello\n');
    expect(await vfs.readText('wandb_a', '/media/images/p.png')).toBe('png');
    expect(wandb.get().projects.map(({ name }) => name)).toContain('demo');
  });

  it('keeps long runs small without losing what is logged rarely', async () => {
    await start('a');
    for (let from = 0; from < 6000; from += 500)
      await call('log', {
        key,
        id: 'a',
        rows: [...rows(from, from + 500), { _step: from, _runtime: from, val: from }]
      });
    const { history } = recorded.get().items.a;
    const count = (name: string): number => history.filter(({ values }) => name in values).length;
    expect(count('val')).toBe(12);
    expect(count('loss')).toBeGreaterThan(200);
    expect(count('loss')).toBeLessThanOrEqual(501);
  });

  it('goes on with a run that is resumed, and crashes with its program', async () => {
    await start('a');
    await call('log', { key, id: 'a', rows: rows(0, 5) });
    ends.splice(0).forEach((end) => end());
    expect(recorded.get().items.a.state).toBe('crashed');
    expect((await start('a', { resume: 'allow' })).value).toMatchObject({ step: 5 });
    expect(recorded.get().items.a).toMatchObject({ state: 'running' });
    expect((await start('a', { resume: 'never' })).error).toContain('already exists');
  });

  it('takes what was recorded without a connection', async () => {
    const dir = '/wandb/offline-run-1-b';
    await expect(service('wandb').sync(key, { volume: 'w', dir })).rejects.toThrow();
    await vfs.write(
      'w',
      `${dir}/run-b.wandb`,
      JSON.stringify({ id: 'b', project: 'demo', config: { lr: 1 }, startedAt: 1000, exitCode: 1 })
    );
    await vfs.write(
      'w',
      `${dir}/files/wandb-history.jsonl`,
      rows(0, 3)
        .map((row) => JSON.stringify(row))
        .join('\n')
    );
    await vfs.write('w', `${dir}/files/wandb-summary.json`, '{"_runtime": 2, "loss": 0.3}');
    const run = await service('wandb').sync(key, { volume: 'w', dir });
    expect(run).toMatchObject({ state: 'failed', startedAt: 1000, finishedAt: 3000, summary: { loss: 0.3 } });
    expect(run.history).toHaveLength(3);
  });
});
