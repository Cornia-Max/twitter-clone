import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE } from './clock';
import {
  cancelTask,
  hurry,
  onTask,
  pendingTasks,
  runDueTasks,
  schedule,
  spareRunning,
  waitedFor
} from './scheduler';
import { slices } from './slice';
import type * as SchedulerModule from './scheduler';

declare module './scheduler' {
  interface TaskMap {
    'test.answer': { mailId: string };
  }
}

const saved = (): { id: string; type: string }[] =>
  Object.values(
    (slices.exportAll().scheduler as { tasks: Record<string, { id: string; type: string }> }).tasks
  );
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
/** What the next page finds: the saved tasks, and no handler still at work. */
async function reload(): Promise<typeof SchedulerModule> {
  const tasks = structuredClone(slices.exportAll().scheduler);
  vi.resetModules();
  const [scheduler, fresh] = await Promise.all([import('./scheduler'), import('./slice')]);
  fresh.slices.importAll({ scheduler: tasks });
  return scheduler;
}

beforeEach(() => {
  slices.importAll({ scheduler: { tasks: {} } });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('tasks', () => {
  it('stay saved while their handler works, and start again after a reload', async () => {
    let finish = (): void => undefined;
    onTask('test.answer', () => new Promise<void>((resolve) => (finish = resolve)));
    schedule('test.answer', { mailId: 'a' }, { in: 0 });
    expect(runDueTasks(clock.now())).toBe(1);
    expect(saved()).toHaveLength(1);
    expect(pendingTasks('test.answer')).toHaveLength(0);
    expect(runDueTasks(clock.now())).toBe(0);

    const next = await reload();
    const answered = vi.fn();
    next.onTask('test.answer', answered);
    expect(next.runDueTasks(clock.now())).toBe(1);
    expect(answered).toHaveBeenCalledWith({ mailId: 'a' }, expect.anything());

    finish();
    await settle();
    expect(saved()).toHaveLength(0);
  });

  it('do not replace the one that is running when it plans its successor', async () => {
    onTask('test.answer', async ({ mailId }) => {
      if (mailId !== 'first') return;
      schedule('test.answer', { mailId: 'second' }, { in: DAY, key: 'k' });
      expect(saved()).toHaveLength(2);
      return { retryIn: MINUTE };
    });
    schedule('test.answer', { mailId: 'first' }, { in: 0, key: 'k' });
    runDueTasks(clock.now());
    await settle();
    expect(pendingTasks('test.answer').map(({ payload }) => payload.mailId)).toEqual(['first', 'second']);
  });

  it('are not brought back by a handler when they were cancelled meanwhile', async () => {
    onTask('test.answer', async () => {
      await Promise.resolve();
      cancelTask('k');
      return { retryIn: MINUTE };
    });
    schedule('test.answer', { mailId: 'a' }, { in: 0, key: 'k' });
    runDueTasks(clock.now());
    await settle();
    expect(saved()).toHaveLength(0);
  });

  it('are tried again after an error, but not for ever', async () => {
    const handler = vi.fn().mockRejectedValue(new Error('network'));
    onTask('test.answer', handler);
    schedule('test.answer', { mailId: 'a' }, { in: 0 });
    for (let i = 0; i < 10; i++) {
      runDueTasks(clock.now());
      await settle();
      clock.advance(DAY);
    }
    expect(handler).toHaveBeenCalledTimes(4);
    expect(saved()).toHaveLength(0);
  });

  it('know how long they have been waiting, over all their tries', async () => {
    const due = clock.now();
    const waits: number[] = [];
    const stamps: number[] = [];
    onTask('test.answer', (_, task) => {
      waits.push(waitedFor(task));
      stamps.push(task.at);
      return waitedFor(task) < 2 * DAY ? { retryIn: DAY } : undefined;
    });
    schedule('test.answer', { mailId: 'a' }, { at: due });
    for (let i = 0; i < 5; i++) {
      runDueTasks(clock.now());
      await settle();
      clock.advance(DAY);
    }
    expect(waits.map((ms) => Math.round(ms / DAY))).toEqual([0, 1, 2]);
    // What they create carries the time of the try that made it.
    expect(stamps.map((at) => Math.round((at - due) / DAY))).toEqual([0, 1, 2]);
    expect(saved()).toHaveLength(0);
  });

  it('stop asking for another try after three weeks', async () => {
    let tries = 0;
    onTask('test.answer', () => {
      tries++;
      return { retryIn: DAY };
    });
    schedule('test.answer', { mailId: 'a' }, { in: -40 * DAY });
    vi.useFakeTimers({ toFake: ['Date'] });
    for (let i = 0; i < 30; i++) {
      runDueTasks(clock.now());
      await settle();
      vi.setSystemTime(Date.now() + DAY);
    }
    vi.useRealTimers();
    expect(tries).toBeGreaterThan(20);
    expect(tries).toBeLessThan(24);
    expect(saved()).toHaveLength(0);
  });

  it('are given up when they never come to an end, however often the page starts', async () => {
    onTask('test.answer', () => new Promise<void>(() => undefined));
    schedule('test.answer', { mailId: 'a' }, { in: 0 });
    runDueTasks(clock.now());
    const [task] = saved();
    slices.importAll({ scheduler: { tasks: { x: { ...task, id: 'x', starts: 4 } } } });
    const handler = vi.fn();
    onTask('test.answer', handler);
    runDueTasks(clock.now());
    expect(handler).not.toHaveBeenCalled();
    expect(saved()).toHaveLength(0);
  });

  it('are not given up because the player puts the phone away while somebody is still thinking', () => {
    const starts = (): number | undefined => (saved()[0] as { starts?: number }).starts;
    onTask('test.answer', () => new Promise<void>(() => undefined));
    schedule('test.answer', { mailId: 'a' }, { in: 0 });
    runDueTasks(clock.now());
    expect(starts()).toBe(1);
    // Into the background, and closed there: told twice, counted once.
    spareRunning(true);
    spareRunning(true);
    expect(starts()).toBe(0);
    // Back again and still at it: from here on a page that dies counts.
    spareRunning(false);
    expect(starts()).toBe(1);
  });

  it('come sooner in the same order when they are hurried, and those that are near stay where they are', () => {
    const now = clock.now();
    for (const [mailId, minutes] of [
      ['week', 7 * 24 * 60],
      ['soon', 1],
      ['day', 24 * 60]
    ] as const)
      schedule('test.answer', { mailId }, { in: minutes * MINUTE });
    hurry(['test.answer'], 2 * MINUTE);
    const planned = pendingTasks('test.answer').toSorted((a, b) => a.at - b.at);
    expect(planned.map(({ payload }) => payload.mailId)).toEqual(['soon', 'day', 'week']);
    expect(planned.map(({ at }) => Math.round((at - now) / 1000))).toEqual([60, 80, 120]);

    const before = pendingTasks('test.answer');
    hurry(['test.answer'], 2 * MINUTE);
    expect(pendingTasks('test.answer')).toEqual(before);
    hurry([], MINUTE);
    expect(pendingTasks('test.answer')).toEqual(before);
  });

  it('come one after the other when nobody wants to wait, but keep their distance after a failure', () => {
    const now = clock.now();
    for (const mailId of ['a', 'b', 'c']) schedule('test.answer', { mailId }, { in: DAY });
    hurry(['test.answer'], 0);
    expect(pendingTasks('test.answer').map(({ at }) => Math.round((at - now) / 1000))).toEqual([0, 1, 2]);

    slices.importAll({ scheduler: { tasks: {} } });
    schedule('test.answer', { mailId: 'failed' }, { in: DAY });
    const [task] = saved();
    slices.importAll({ scheduler: { tasks: { [task.id]: { ...task, since: now - MINUTE } } } });
    hurry(['test.answer'], 0);
    expect(Math.round((pendingTasks('test.answer')[0].at - now) / 1000)).toBe(60);
  });
});
