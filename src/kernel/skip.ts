import { bus } from './bus';
import { clock, DAY, HOUR, SECOND } from './clock';
import { nextTaskAt, runDueTasks, spaceTries, unfinishedTasks } from './scheduler';
import { createSlice } from './slice';
import { clockIsAwaited, followSpeed, heldBy, holdTime, moveByHand, skipping } from './time';
import { flush, runtimeState, settle, world } from './world';
import type { Hold } from './time';
import type { Ms } from '@/contracts/common';

declare module './bus' {
  interface WorldEvents {
    /** The player skips ahead. The world lives through all of it now, in a few seconds. */
    'world.skipping': { from: Ms; to: Ms };
    /** The skip is over; `at` is where the world is now, earlier than planned when the player stopped it. */
    'world.skipped': { from: Ms; to: Ms; at: Ms };
  }
}

export interface Skip {
  from: Ms;
  to: Ms;
  /** Where the world is. */
  at: Ms;
  stage: 'running' | 'stopping' | 'over';
  /** Somebody is thinking about what they do; the clock waits for them. */
  waiting: boolean;
  /** Why it went no further: somebody is at the door. */
  heldBy?: Hold;
}
export const skip = createSlice('skip', () => ({ now: null as Skip | null }), { persist: false });

/** Asks the skip to stop at the moment the world has reached. */
export const stopSkip = (): void =>
  skip.set((s) => void (s.now?.stage === 'running' && (s.now.stage = 'stopping')));
export function closeSkip(): void {
  if (skip.get().now?.stage !== 'over') return;
  skip.set((s) => void (s.now = null));
  followSpeed();
}
holdTime('recap', () =>
  skip.get().now ? { why: 'You are reading what has happened', maySkip: true } : null
);

export const LONGEST_SKIP: Ms = 366 * DAY;

/** Continuous things (rent, power, sales) are settled this often on the way. */
const strideOf = (span: Ms): Ms =>
  span <= 2 * DAY ? HOUR : span <= 15 * DAY ? 6 * HOUR : span <= 100 * DAY ? DAY / 2 : DAY;
/** Everything due within this much time happens in one step, in its order. */
const grainOf = (span: Ms): Ms => Math.max(SECOND, span / 1500);

/** Long enough to see the clock run, however little happens. */
const SHOW_FOR: Ms = 1800;
const SMOOTH = 60;
/** How long the clock stands still for people who are thinking: per moment, altogether, and at the end. */
const PATIENCE = { moment: 5 * SECOND, all: 12 * SECOND, end: 5 * SECOND };
/** The same for whoever the days ahead depend on (`clockWaits`), altogether: one question a day needs a few seconds each. */
const DEPENDS_ALL = 180 * SECOND;
let depends = DEPENDS_ALL;
/** Nobody reads a clock that changes more often. Drawing every step would take longer than living it. */
const REDRAW_EVERY: Ms = 80;
const SAVE_EVERY: Ms = 2 * SECOND;

const pause = (ms: Ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const goesOn = (): boolean => skip.get().now?.stage === 'running' && runtimeState.get().phase === 'running';

/** Waits until nobody is busy with what has just happened, or patience runs out. Returns how long it took. */
async function letThemThink(patience: Ms): Promise<Ms> {
  const began = performance.now();
  const spent = (): Ms => performance.now() - began;
  // Most of it needs no thinking and is done at once.
  for (let i = 0; i < 3 && unfinishedTasks(); i++) await pause(0);
  let own = 0;
  while (goesOn()) {
    const needed = clockIsAwaited() && depends > 0;
    if (!needed && !(unfinishedTasks() && spent() - own < patience)) break;
    if (spent() > 300 && !skip.get().now?.waiting) skip.set((s) => void (s.now && (s.now.waiting = true)));
    const at = performance.now();
    await pause(60);
    if (needed) {
      own += performance.now() - at;
      depends -= performance.now() - at;
    }
  }
  if (skip.get().now?.waiting) skip.set((s) => void (s.now && (s.now.waiting = false)));
  // What others thought about meanwhile cost nobody's patience.
  return spent() - own;
}

/** Everything that is due now, and what follows from it at once. */
async function live(patience: Ms): Promise<Ms> {
  let waited = 0;
  // What puts itself off to this very moment again and again is left for the next one.
  for (let round = 0; round < 50 && runDueTasks(clock.now()) && goesOn(); round++)
    waited += await letThemThink(Math.max(0, patience - waited));
  return waited;
}

/**
 * Skips to a moment. The world really lives through the time in between: everything that is due happens at its moment,
 * in its order and once, on a clock that shows that moment. Whenever the page is closed on the way, the world is where the
 * clock was and goes on from there. Returns false when it cannot start now. `evenIfHeld`: to the end of what holds it up.
 */
export async function skipTo(target: Ms, { evenIfHeld = false } = {}): Promise<boolean> {
  const from = clock.now();
  const to = Math.min(target, from + LONGEST_SKIP);
  // Sitting through one thing does not mean sitting through the next.
  const accepted = evenIfHeld ? heldBy()?.why : undefined;
  if (skipping() || to <= from || runtimeState.get().phase !== 'running' || heldBy(accepted)) return false;

  skip.set((s) => void (s.now = { from, to, at: from, stage: 'running', waiting: false }));
  moveByHand(true);
  const span = to - from;
  const stride = strideOf(span);
  const grain = grainOf(span);
  const began = performance.now();
  let settledAt = Math.min(world.get().lastTickAt || from, from);
  let patience = PATIENCE.all;
  depends = DEPENDS_ALL;
  let savedAt = began;
  let drawnAt = 0;
  let stoppedBy: Hold | null = null;
  try {
    spaceTries(span / 200);
    bus.emit('world.skipping', { from, to });
    patience -= await live(PATIENCE.moment);
    while (goesOn() && clock.now() < to) {
      const now = clock.now();
      const next = Math.min(to, settledAt + stride, now + span / SMOOTH, Math.max(nextTaskAt(), now + grain));
      clock.advance(Math.max(1, Math.round(next - now)));
      const at = clock.now();
      world.set((s) => void (s.lastTickAt = at));
      if (performance.now() - drawnAt >= REDRAW_EVERY) {
        skip.set((s) => void (s.now && (s.now.at = at)));
        drawnAt = performance.now();
      }
      if (at >= settledAt + stride || at >= to) {
        await settle(settledAt, at, { quietly: true });
        settledAt = at;
      }
      patience -= await live(Math.max(0, Math.min(PATIENCE.moment, patience)));
      const shown = performance.now() - began;
      await pause(Math.max(0, ((at - from) / span) * SHOW_FOR - shown));
      if (performance.now() - savedAt > SAVE_EVERY) {
        // Not waited for: time goes on while the disk writes. The next one starts when this one is done.
        savedAt = Infinity;
        void flush().finally(() => (savedAt = performance.now()));
      }
      // Something on the way needs the player: somebody is at the door, a journey began.
      stoppedBy = heldBy(accepted);
      if (stoppedBy) break;
    }
    // Stopped between two rounds: rent and power up to here.
    if (runtimeState.get().phase === 'running' && settledAt < clock.now())
      await settle(settledAt, clock.now(), { quietly: true });
    const waited = await live(PATIENCE.end);
    if (goesOn() && !stoppedBy) await letThemThink(PATIENCE.end - waited);
  } finally {
    spaceTries(0);
    const at = clock.now();
    if (runtimeState.get().phase === 'running') {
      moveByHand(false);
      world.set((s) => void (s.lastTickAt = at));
      bus.emit('world.skipped', { from, to, at });
      bus.emit('world.caughtUp', { from, to: at });
      void flush();
    }
    stoppedBy ??= at < to ? heldBy(accepted) : null;
    skip.set(
      (s) =>
        void (s.now = {
          from,
          to,
          at,
          stage: 'over',
          waiting: false,
          ...(stoppedBy && { heldBy: stoppedBy })
        })
    );
  }
  return true;
}
