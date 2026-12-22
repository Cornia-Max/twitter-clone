import { bus } from './bus';
import { clock, DAY, MINUTE, SECOND } from './clock';
import { runDueTasks } from './scheduler';
import { createSlice, slices } from './slice';
import { vfs } from './vfs';
import type { ModuleDef } from '@/contracts/module';
import type { Ms, Unsubscribe } from '@/contracts/common';

declare module './bus' {
  interface WorldEvents {
    'world.booted': { firstTime: boolean };
    /** The world was closed (or asleep) for `ms` and has just caught up. */
    'world.caughtUp': { from: Ms; to: Ms };
  }
}

export const world = createSlice('world', () => ({
  bornAt: 0 as Ms,
  lastTickAt: 0 as Ms,
  /** Set by bankruptcy/dissolution flows; the world keeps running, the player just has to live with it. */
  chapters: [] as { at: Ms; title: string }[]
}));

type Phase = 'cold' | 'booting' | 'running' | 'elsewhere';
export const runtimeState = createSlice('runtimeState', () => ({ phase: 'cold' as Phase }), {
  persist: false
});

let modules: ModuleDef[] = [];
let stops: Unsubscribe[] = [];
let loop: ReturnType<typeof setInterval> | undefined;
let settling = false;
const lastRun = new Map<string, Ms>();

/** Exactly one browser tab may run the world: two engines would double every bill and every Claude call. */
async function takeLeadership(steal: boolean): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return true;
  return new Promise((resolve) => {
    void navigator.locks
      .request('mirrorworld', steal ? { steal: true } : { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        return lock ? new Promise<void>(() => undefined) : undefined;
      })
      .catch(() => {
        // Another tab stole the lock: stop here so the two never run together.
        stopWorld();
        runtimeState.set((s) => void (s.phase = 'elsewhere'));
      });
  });
}

async function settle(from: Ms, to: Ms): Promise<void> {
  if (settling || from <= 0 || to <= from) return;
  settling = true;
  try {
    for (const module of modules)
      try {
        await module.catchUp?.(from, to);
      } catch (error) {
        console.error(`[world] ${module.id} could not catch up`, error);
      }
  } finally {
    settling = false;
  }
  bus.emit('world.caughtUp', { from, to });
}

function beat(): void {
  if (settling) return;
  const now = clock.now();
  const { lastTickAt } = world.get();
  const gap = now - lastTickAt;
  if (gap > SECOND * 5) world.set((s) => void (s.lastTickAt = now));

  // Laptop lid closed, tab frozen, or test clock moved: settle continuous systems before anything else runs.
  if (lastTickAt && gap > 2 * MINUTE) {
    void settle(lastTickAt, now);
    return;
  }

  runDueTasks(now);
  for (const module of modules)
    for (const [i, tick] of (module.ticks ?? []).entries()) {
      const key = `${module.id}:${i}`;
      if (now - (lastRun.get(key) ?? 0) < tick.everyMs) continue;
      lastRun.set(key, now);
      try {
        tick.run(now);
      } catch (error) {
        console.error(`[world] ${module.id} tick failed`, error);
      }
    }
}

const flush = (): void => {
  void slices.flushAll();
  void vfs.flush();
};
const onVisibility = (): void => {
  if (document.visibilityState === 'hidden') flush();
  else beat();
};

export async function bootWorld(defs: ModuleDef[], { steal = false } = {}): Promise<void> {
  if (runtimeState.get().phase === 'running' || runtimeState.get().phase === 'booting') return;
  runtimeState.set((s) => void (s.phase = 'booting'));
  if (!(await takeLeadership(steal))) {
    runtimeState.set((s) => void (s.phase = 'elsewhere'));
    return;
  }

  modules = defs;
  await slices.hydrateAll();
  for (const module of modules)
    try {
      const stop = module.start?.();
      if (stop) stops.push(...(Array.isArray(stop) ? stop : [stop]));
    } catch (error) {
      console.error(`[world] ${module.id} failed to start`, error);
    }

  const now = clock.now();
  const { bornAt, lastTickAt } = world.get();
  world.set((s) => {
    s.bornAt ||= now;
    s.lastTickAt = now;
  });
  if (lastTickAt && now - lastTickAt > 2 * MINUTE) await settle(lastTickAt, now);

  runtimeState.set((s) => void (s.phase = 'running'));
  bus.emit('world.booted', { firstTime: !bornAt });
  loop = setInterval(beat, SECOND);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', flush);
}

export function stopWorld(): void {
  clearInterval(loop);
  loop = undefined;
  for (const stop of stops) stop();
  stops = [];
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('pagehide', flush);
  flush();
  runtimeState.set((s) => void (s.phase = 'cold'));
}

/** Tests: jump forward and let everything due happen. */
export async function fastForward(ms: Ms): Promise<void> {
  const step = Math.min(ms, DAY);
  for (let left = ms; left > 0; left -= step) {
    const from = clock.now();
    clock.advance(Math.min(step, left));
    world.set((s) => void (s.lastTickAt = clock.now()));
    await settle(from, clock.now());
    while (runDueTasks(clock.now())) await new Promise((r) => setTimeout(r, 0));
  }
}

export async function eraseWorld(): Promise<void> {
  clearInterval(loop);
  await Promise.all([slices.eraseAll(), vfs.eraseAll()]);
  localStorage.clear();
  location.assign(location.pathname);
}
