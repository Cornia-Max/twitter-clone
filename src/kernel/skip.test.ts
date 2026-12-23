import { clear, createStore } from 'idb-keyval';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleDef } from '@/contracts/module';
import type { Ms } from '@/contracts/common';

declare module './scheduler' {
  interface TaskMap {
    't.bill': { name: string };
    't.slow': { name: string };
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 22, 12);

async function start(module: Partial<ModuleDef> = {}): Promise<{
  clock: typeof import('./clock').clock;
  kernel: typeof import('./world');
  time: typeof import('./time');
  skips: typeof import('./skip');
  tasks: typeof import('./scheduler');
  go: (work: Promise<unknown>, ms?: Ms) => Promise<void>;
}> {
  const kernel = await import('./world');
  const { clock } = await import('./clock');
  const time = await import('./time');
  const skips = await import('./skip');
  const tasks = await import('./scheduler');
  const go = async (work: Promise<unknown>, ms = 120_000): Promise<void> => {
    let done = false;
    void work.finally(() => (done = true));
    for (let i = 0; i < ms / 50 && !done; i++) await vi.advanceTimersByTimeAsync(50);
    await work;
  };
  await go(kernel.bootWorld([{ id: 't', ...module } as ModuleDef]));
  return { clock, kernel, time, skips, tasks, go };
}

const disk = createStore('mirrorworld', 'slices');

beforeEach(async () => {
  await clear(disk);
  vi.resetModules();
  vi.useFakeTimers({
    now: START,
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance']
  });
});
afterEach(async () => {
  const { stopWorld } = await import('./world');
  void stopWorld();
  vi.useRealTimers();
});

describe('skipping time', () => {
  it('lets everything that is due happen at its moment, in order and once', async () => {
    const settled: [Ms, Ms][] = [];
    const { clock, tasks, skips, go } = await start({
      catchUp: (from, to) => void settled.push([from, to])
    });
    const seen: { name: string; late: Ms }[] = [];
    tasks.onTask('t.bill', ({ name }, task) => {
      seen.push({ name, late: clock.now() - task.at });
      // What follows from it lies inside the skipped time too.
      if (name === 'b') tasks.schedule('t.bill', { name: 'after b' }, { in: 5 * HOUR });
    });
    const from = clock.now();
    tasks.schedule('t.bill', { name: 'c' }, { in: 6.5 * DAY });
    tasks.schedule('t.bill', { name: 'a' }, { in: 10 * MINUTE });
    tasks.schedule('t.bill', { name: 'b' }, { in: 2 * DAY });
    tasks.schedule('t.bill', { name: 'later' }, { in: 8 * DAY });
    await go(skips.skipTo(from + 7 * DAY));
    expect(seen.map(({ name }) => name)).toEqual(['a', 'b', 'after b', 'c']);
    for (const { late } of seen) {
      expect(late).toBeGreaterThanOrEqual(0);
      expect(late).toBeLessThanOrEqual(7 * MINUTE);
    }
    // The time in between was settled without a gap and without an overlap.
    for (const [i, [begins]] of settled.entries()) if (i) expect(begins).toBe(settled[i - 1][1]);
    expect(settled.at(-1)?.[1]).toBe(from + 7 * DAY);
    expect(clock.speed()).toBe(1);
    expect(clock.now() - from).toBeLessThan(7 * DAY + 2 * MINUTE);
  });

  it('waits for people who are thinking, and starts only once', async () => {
    const { clock, tasks, skips, go } = await start();
    const from = clock.now();
    const at: Record<string, Ms> = {};
    tasks.onTask('t.slow', async ({ name }) => {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      at[name] = clock.now();
    });
    tasks.schedule('t.slow', { name: 'first' }, { in: DAY });
    tasks.schedule('t.slow', { name: 'second' }, { in: 2 * DAY });
    const running = skips.skipTo(from + 3 * DAY);
    expect(await skips.skipTo(from + 9 * DAY)).toBe(false);
    await go(running);
    expect(at.first - from).toBeLessThan(DAY + HOUR);
    expect(at.second - from).toBeLessThan(2 * DAY + HOUR);
    expect(clock.now()).toBeLessThan(from + 4 * DAY);
  });

  it('waits longer for a deputy whose answer the next days depend on, and not for ever', async () => {
    const { clock, tasks, skips, time, go } = await start();
    const answered: [string, Ms][] = [];
    tasks.onTask('t.slow', async ({ name }) => {
      await time.clockWaits(new Promise((resolve) => setTimeout(resolve, name === 'dead' ? 600_000 : 9000)));
      answered.push([name, clock.now()]);
    });
    const from = clock.now();
    for (const day of [1, 2, 3, 4]) tasks.schedule('t.slow', { name: `day ${day}` }, { in: day * DAY });
    await go(skips.skipTo(from + 5 * DAY));
    // Four times nine seconds are more than everybody else is given, and still each answer came on its day.
    expect(answered.map(([name]) => name)).toEqual(['day 1', 'day 2', 'day 3', 'day 4']);
    answered.forEach(([, at], i) => expect(Math.abs(at - from - (i + 1) * DAY)).toBeLessThan(HOUR / 2));
    tasks.schedule('t.slow', { name: 'dead' }, { in: HOUR });
    const before = performance.now();
    await go(skips.skipTo(clock.now() + DAY));
    expect(performance.now() - before).toBeLessThan(45_000);
  });

  it('stops where it is, and what has not come yet still comes', async () => {
    const { clock, tasks, skips, go } = await start();
    const from = clock.now();
    const seen: string[] = [];
    tasks.onTask('t.bill', ({ name }) => {
      seen.push(name);
      if (name === 'early') skips.stopSkip();
    });
    tasks.schedule('t.bill', { name: 'early' }, { in: 3 * DAY });
    tasks.schedule('t.bill', { name: 'late' }, { in: 20 * DAY });
    await go(skips.skipTo(from + 30 * DAY));
    expect(seen).toEqual(['early']);
    expect(clock.now() - from).toBeLessThan(4 * DAY);
    expect(skips.skip.get().now).toMatchObject({ stage: 'over' });
    expect(tasks.pendingTasks('t.bill')).toHaveLength(1);
    await go(skips.skipTo(from + 30 * DAY));
    expect(seen).toEqual(['early', 'late']);
  });

  it('does not start during a call, and goes no further than one that begins', async () => {
    const { clock, time, tasks, skips, go } = await start();
    let call: { why: string } | null = { why: 'You are on the phone' };
    time.holdTime('call', () => call);
    const from = clock.now();
    expect(await skips.skipTo(from + DAY)).toBe(false);
    call = null;
    tasks.onTask('t.bill', () => void (call = { why: 'You are on the phone' }));
    tasks.schedule('t.bill', { name: 'x' }, { in: 5 * HOUR });
    await go(skips.skipTo(from + DAY));
    expect(clock.now() - from).toBeLessThan(6 * HOUR);
  });

  it('stops at a knock on the door, says why, and can be told to sit it out', async () => {
    const { clock, time, tasks, skips, go } = await start();
    const from = clock.now();
    let door: { why: string; until: Ms } | null = null;
    time.holdTime('door', () => (door && door.until > clock.now() ? door : null));
    tasks.onTask(
      't.bill',
      () => void (door = { why: 'The police are here', until: clock.now() + 25 * MINUTE })
    );
    tasks.schedule('t.bill', { name: 'knock' }, { in: 20 * MINUTE });
    await go(skips.skipTo(from + 5 * HOUR));
    expect(clock.now() - from).toBeLessThan(22 * MINUTE);
    expect(skips.skip.get().now).toMatchObject({ stage: 'over', heldBy: { why: 'The police are here' } });
    skips.closeSkip();
    const { until } = door as unknown as { until: Ms };
    // Sitting this one out does not mean sitting out what comes next.
    let call: { why: string } | null = null;
    time.holdTime('call', () => call);
    tasks.onTask('t.slow', () => void (call = { why: 'You are on the phone' }));
    tasks.schedule('t.slow', { name: 'call' }, { in: 10 * MINUTE });
    await go(skips.skipTo(until, { evenIfHeld: true }));
    expect(until - clock.now()).toBeGreaterThan(10 * MINUTE);
    expect(skips.skip.get().now?.heldBy?.why).toBe('You are on the phone');
    call = null;
    await go(skips.skipTo(until, { evenIfHeld: true }));
    expect(clock.now()).toBeGreaterThanOrEqual(until);
    expect(skips.skip.get().now?.heldBy).toBeUndefined();
  });

  it('does not let those who wait for Claude ask a thousand times, and lets them ask again soon after', async () => {
    const { clock, tasks, skips, go } = await start();
    const from = clock.now();
    let tries = 0;
    tasks.onTask('t.bill', () => (tries++, { retryIn: 10 * MINUTE }));
    tasks.schedule('t.bill', { name: 'x' }, { in: HOUR });
    await go(skips.skipTo(from + 30 * DAY));
    expect(tries).toBeGreaterThan(100);
    expect(tries).toBeLessThanOrEqual(200);
    expect(tasks.pendingTasks('t.bill')[0].at - clock.now()).toBeLessThanOrEqual(10 * MINUTE);
  });

  it('is saved: the next start goes on from the moment it had reached', async () => {
    const first = await start();
    const from = first.clock.now();
    first.tasks.onTask('t.slow', () => new Promise(() => undefined));
    first.tasks.schedule('t.slow', { name: 'never' }, { in: 2 * DAY });
    void first.skips.skipTo(from + 9 * DAY);
    await vi.advanceTimersByTimeAsync(5000);
    const reached = first.clock.now();
    expect(reached - from).toBeGreaterThanOrEqual(2 * DAY);
    await first.go(first.kernel.stopWorld());
    vi.resetModules();
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    const second = await start();
    expect(second.clock.now()).toBeGreaterThanOrEqual(reached + 60 * MINUTE);
    expect(second.clock.now()).toBeLessThan(reached + 62 * MINUTE);
  });
});

describe('a faster clock', () => {
  it('runs what is due and settles nothing twice', async () => {
    const catchUp = vi.fn();
    const { clock, time, tasks } = await start({ catchUp });
    const from = clock.now();
    const seen: Ms[] = [];
    tasks.onTask('t.bill', () => void seen.push(clock.now() - from));
    tasks.schedule('t.bill', { name: 'x' }, { in: 5 * HOUR });
    time.chooseSpeed(600);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(clock.now() - from).toBe(10 * HOUR);
    expect(seen).toHaveLength(1);
    expect(seen[0] - 5 * HOUR).toBeLessThanOrEqual(10 * MINUTE);
    expect(catchUp).not.toHaveBeenCalled();
  });

  it('runs in real time while something needs it, and only then', async () => {
    const { clock, time } = await start();
    let call: { why: string } | null = null;
    time.holdTime('call', () => call);
    time.chooseSpeed(60);
    await vi.advanceTimersByTimeAsync(2000);
    expect(clock.speed()).toBe(60);
    call = { why: 'You are on the phone' };
    await vi.advanceTimersByTimeAsync(1000);
    expect(clock.speed()).toBe(1);
    call = null;
    await vi.advanceTimersByTimeAsync(1000);
    expect(clock.speed()).toBe(60);
  });

  it('lets the player read what a skip brought in real time', async () => {
    const { clock, time, skips, go } = await start();
    time.chooseSpeed(600);
    expect(clock.speed()).toBe(600);
    await go(skips.skipTo(clock.now() + DAY));
    await vi.advanceTimersByTimeAsync(3000);
    expect([clock.speed(), time.heldBy()]).toEqual([1, null]);
    skips.closeSkip();
    expect(clock.speed()).toBe(600);
  });

  it('does not run fast behind the player’s back', async () => {
    const { clock, time } = await start();
    time.chooseSpeed(60);
    await vi.advanceTimersByTimeAsync(1000);
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    const left = clock.now();
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(clock.now() - left).toBe(HOUR);
    hidden.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(clock.speed()).toBe(60);
    hidden.mockRestore();
  });
});
