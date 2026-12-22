import { useEffect, useState } from 'react';
import { whileSeen } from './rest';
import type { Ms } from '@/contracts/common';

/**
 * From the real moment `real` on, the world's clock showed `world` and ran `speed` times as fast as the real one.
 * 0: it stands still, because somebody is moving it by hand (kernel/skip.ts).
 */
export interface Stretch {
  real: Ms;
  world: Ms;
  speed: number;
  /**
   * How long a fast stretch is good for without a sign of life. A computer that falls asleep with the page open stops
   * giving signs: from here on time passes as it really does.
   */
  until?: Ms;
}

/**
 * World time is real time until the player skips ahead or lets it run faster. Every such change starts a new stretch, so
 * it stays known which moment of the world a real moment fell on. Empty: always was real time.
 */
let stretches: Stretch[] = [];
/** Old changes are forgotten in the end; real dates from before then count as they are. */
const MOST = 400;
/** What is a second apart is one change: a skip moves the clock in many small steps. */
const ONE_CHANGE: Ms = 1000;
/** Longer than a busy page is ever silent. */
const SIGN_OF_LIFE: Ms = 5000;
/** Computers correct their clock by a moment all the time. */
const TWITCH: Ms = 2000;

const listeners = new Set<() => void>();
/** Set while a world runs: from then on the clock never goes back, whatever the clock of the device does. */
let latest: Ms | undefined;

function at({ real, world, speed, until }: Stretch, moment: Ms): Ms {
  const fast = until === undefined ? moment : Math.min(moment, until);
  return world + (fast - real) * speed + (moment - fast);
}
const last = (): Stretch | undefined => stretches.at(-1);

function begin(next: Stretch): void {
  // The clock of the device was put back: what comes after the new moment has not happened by it.
  const before = stretches.filter(({ real }) => real < next.real);
  const previous = before.at(-1);
  if (previous && next.real - previous.real < ONE_CHANGE && at(previous, next.real) <= next.world)
    before.pop();
  const { real, world, speed } = next;
  stretches = [
    ...before,
    speed > 1 ? { real, world, speed, until: real + SIGN_OF_LIFE } : { real, world, speed }
  ].slice(-MOST);
  if (latest !== undefined) latest = Math.max(latest, next.world);
  for (const listener of [...listeners]) listener();
}

function now(): Ms {
  const real = Date.now();
  const current = last();
  const world = current ? at(current, real) : real;
  if (latest === undefined || world >= latest) {
    if (latest !== undefined) latest = world;
    return world;
  }
  if (latest - world > TWITCH * Math.max(1, current?.speed ?? 1))
    begin({ real, world: latest, speed: current?.speed ?? 1 });
  return latest;
}

export const clock = {
  now,
  date: (): Date => new Date(now()),
  /** How many seconds pass in this world while one really passes. 0 while time is being skipped. */
  speed: (): number => last()?.speed ?? 1,
  setSpeed(speed: number): void {
    if (speed !== clock.speed()) begin({ real: Date.now(), world: now(), speed });
  },
  /** The page is alive: fast time goes on. */
  touch(): void {
    const open = last();
    const real = Date.now();
    if (open?.until === undefined) return;
    if (real > open.until) return begin({ real, world: now(), speed: open.speed });
    stretches = [...stretches.slice(0, -1), { ...open, until: real + SIGN_OF_LIFE }];
  },
  /** Jumps ahead. Nothing that lies in between happens by this alone: see `skipTo` in kernel/skip.ts. */
  advance(ms: Ms): void {
    begin({ real: Date.now(), world: now() + ms, speed: clock.speed() });
  },
  /**
   * The moment of this world at which something really happened, for the dates of real posts, news and releases. What
   * happened before a skip keeps its date; what happened since is as old as it really is. `mirror` does this already for
   * everything it returns.
   */
  fromReal(moment: Ms): Ms {
    if (!stretches.length || !Number.isFinite(moment)) return moment;
    const real = Date.now();
    // What is still to come in reality (a poll that ends, a forecast) is as far away as it really is.
    if (moment > real) return now() + (moment - real);
    let world = moment;
    for (const [i, stretch] of stretches.entries()) {
      if (stretch.real > moment) break;
      world = Math.min(at(stretch, moment), stretches[i + 1]?.world ?? Infinity);
    }
    return Math.min(world, now());
  },
  /**
   * As long ago in this world as it really is, whatever was skipped in between. For what shows the real world as it is
   * this minute: a front page is not a week old because the player skipped a week.
   */
  sameAge: (moment: Ms): Ms => moment + clock.ahead(),
  /** By how much the world is ahead of the real date. */
  ahead: (): Ms => now() - Date.now(),
  history: (): Stretch[] => stretches,
  /** Continues where a saved world was. `atLeast`: the last moment it is known to have reached. */
  restore(saved: Stretch[], atLeast: Ms = 0): void {
    const real = Date.now();
    stretches = saved.filter((s) => [s?.real, s?.world, s?.speed].every(Number.isFinite)).slice(-MOST);
    latest = 0;
    // Fast time and a skip hold only while the page is open: since then as much has passed as really has.
    const open = last();
    if (open?.speed === 0) begin({ ...open, speed: 1 });
    else if (open && open.speed !== 1) begin({ real, world: now(), speed: 1 });
    if (now() < atLeast) begin({ real, world: atLeast, speed: 1 });
    for (const listener of [...listeners]) listener();
  },
  /** Something about the course of time has changed: the speed, or the time of day itself. */
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Tests only. */
  resetOffset(): void {
    stretches = [];
    latest = undefined;
    for (const listener of [...listeners]) listener();
  }
};

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

/** However fast the clock runs, nobody reads more than this from a screen. */
const BLINK: Ms = SECOND / 2;

/** Re-renders on an interval, aligned to it, for live counters and relative timestamps. */
export function useNow(everyMs: Ms = SECOND): Ms {
  const [shown, setShown] = useState(clock.now);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const plan = (): void => {
      clearTimeout(timer);
      const speed = clock.speed();
      // Whoever skips time says so with every step.
      if (!speed) return;
      const left = everyMs - (clock.now() % everyMs) || everyMs;
      timer = setTimeout(tick, speed === 1 ? left : Math.max(BLINK, left / speed));
    };
    const tick = (): void => {
      setShown(clock.now());
      plan();
    };
    plan();
    const stop = whileSeen('clock', clock.subscribe, tick);
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [everyMs]);

  return shown;
}

/** The player's own calendar, for what is really billed: Claude's budget and spending go by real days. */
export function useRealNow(everyMs: Ms): Ms {
  const [shown, setShown] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setShown(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return shown;
}
