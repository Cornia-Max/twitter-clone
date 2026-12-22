import { bus } from './bus';
import { clock, DAY, MINUTE, SECOND } from './clock';
import { bringFilesBack, clearBroken, startKeeping } from './keep';
import { runDueTasks, spareRunning } from './scheduler';
import { createSlice, slices } from './slice';
import { followSpeed, runTime, skipping, startTime, stopTime } from './time';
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

/**
 * - `waking`      the saved state is there and can be shown, the modules are still being fetched
 * - `elsewhere`   another tab runs the world
 * - `unreadable`  the browser did not hand over the saved world. It was left untouched; reloading tries again.
 * - `unreachable` the modules could not be fetched: no network, or the site has been updated in the meantime
 */
type Phase = 'cold' | 'booting' | 'waking' | 'running' | 'elsewhere' | 'unreadable' | 'unreachable';
export const runtimeState = createSlice('runtimeState', () => ({ phase: 'cold' as Phase }), {
  persist: false
});

let modules: ModuleDef[] = [];
let stops: Unsubscribe[] = [];
let loop: ReturnType<typeof setInterval> | undefined;
let settling = false;
/** Really: tells a clock that runs fast from a page that was asleep. */
let beatAt: Ms = 0;
const AWAKE: Ms = 5 * SECOND;
const lastRun = new Map<string, Ms>();

/** How the tabs talk about who runs the world. */
const LINE = 'mirrorworld';
const HANDOVER_MS = 3000;
let line: BroadcastChannel | undefined;

/** Asks the running tab to save and stop first. A frozen one never answers, so this does not wait for ever. */
function askForHandover(): Promise<void> {
  if (typeof BroadcastChannel === 'undefined') return Promise.resolve();
  return new Promise((resolve) => {
    const call = new BroadcastChannel(LINE);
    const done = (): void => {
      clearTimeout(timer);
      call.close();
      resolve();
    };
    const timer = setTimeout(done, HANDOVER_MS);
    call.onmessage = ({ data }) => {
      if (data === 'handed over') done();
    };
    call.postMessage('hand over');
  });
}

/** Stops for good: this copy of the world is outdated from here on and must never be written again. */
async function giveAway({ save }: { save: boolean }): Promise<void> {
  const release = (): void => {
    slices.release();
    vfs.release();
  };
  if (!save) release();
  const saved = stopWorld();
  runtimeState.set((s) => void (s.phase = 'elsewhere'));
  await saved;
  release();
}

function listenForHandover(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  line = new BroadcastChannel(LINE);
  line.onmessage = async ({ data }) => {
    if (data !== 'hand over') return;
    const caller = line;
    line = undefined;
    await giveAway({ save: true });
    caller?.postMessage('handed over');
    caller?.close();
  };
}

/** Exactly one browser tab may run the world: two engines would double every bill and every Claude call. */
async function takeLeadership(steal: boolean): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('locks' in navigator)) return true;
  if (steal) {
    const { held = [] } = await navigator.locks.query();
    if (held.some(({ name }) => name === 'mirrorworld')) await askForHandover();
  }
  return new Promise((resolve) => {
    void navigator.locks
      .request('mirrorworld', steal ? { steal: true } : { ifAvailable: true }, (lock) => {
        resolve(!!lock);
        return lock ? new Promise<void>(() => undefined) : undefined;
      })
      .catch(() => {
        // Taken without an answer from here, so this tab was frozen: the other one has been living on since.
        if (runtimeState.get().phase !== 'elsewhere') void giveAway({ save: false });
      });
  });
}

/** Lets everything continuous catch up with the clock. `quietly`: one of many steps, whoever takes them tells the rest. */
export async function settle(from: Ms, to: Ms, { quietly = false } = {}): Promise<void> {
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
  if (!quietly) bus.emit('world.caughtUp', { from, to });
}

/** The computer's clock was put back: what counts as done "later than now" would hold everything up until then. */
function rewind(now: Ms): void {
  world.set((s) => void (s.lastTickAt = now));
  for (const [key, at] of lastRun) if (at > now) lastRun.set(key, now);
}

function beat(): void {
  if (settling || !loop || skipping()) return;
  const awake = Date.now() - beatAt < AWAKE;
  beatAt = Date.now();
  followSpeed();
  const now = clock.now();
  const { lastTickAt } = world.get();
  const gap = now - lastTickAt;
  if (gap < 0) rewind(now);
  if (gap > SECOND * 5) world.set((s) => void (s.lastTickAt = now));

  // Laptop lid closed, tab frozen, or test clock moved: settle continuous systems before anything else runs.
  if (lastTickAt && gap > 2 * MINUTE && !(awake && clock.speed() > 1)) {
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

export const flush = async (): Promise<void> => void (await Promise.all([slices.flushAll(), vfs.flush()]));
const onVisibility = (): void => {
  // Whoever looks away has not waited: the clock runs fast only for who watches it.
  followSpeed();
  if (document.visibilityState === 'hidden') onLeave();
  else {
    spareRunning(false);
    beat();
  }
};
const onLeave = (): void => {
  spareRunning(true);
  void flush();
};

/**
 * `source`: the modules, or how to get them once the saved state is there. Nothing that is due happens before that.
 * `build`: the version of the site.
 */
export async function bootWorld(
  source: ModuleDef[] | (() => Promise<ModuleDef[]>),
  { steal = false, build = '' } = {}
): Promise<void> {
  if (['booting', 'waking', 'running'].includes(runtimeState.get().phase)) return;
  runtimeState.set((s) => void (s.phase = 'booting'));
  if (!(await takeLeadership(steal))) {
    runtimeState.set((s) => void (s.phase = 'elsewhere'));
    return;
  }

  await clearBroken().catch((error: unknown) => console.error('[world] the broken database stays', error));
  try {
    await slices.hydrateAll();
  } catch (error) {
    console.error('[world] the saved world could not be read', error);
    slices.release();
    vfs.release();
    runtimeState.set((s) => void (s.phase = 'unreadable'));
    return;
  }
  await bringFilesBack().catch((error: unknown) => console.error('[world] some files stay away', error));
  stops.push(startKeeping(build));
  startTime(world.get().lastTickAt);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onLeave);
  listenForHandover();
  runtimeState.set((s) => void (s.phase = 'waking'));
  /** Another tab may take the world over while this one is still waking up. */
  const awake = (): boolean => runtimeState.get().phase === 'waking';
  try {
    modules = Array.isArray(source) ? source : await source();
  } catch (error) {
    console.error('[world] the modules could not be loaded', error);
    if (!awake()) return;
    await stopWorld();
    runtimeState.set((s) => void (s.phase = 'unreachable'));
    return;
  }
  if (!awake()) return;
  void vfs.sweep().catch((error: unknown) => console.error('[world] old files stay for now', error));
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
  if (!awake()) return;

  runtimeState.set((s) => void (s.phase = 'running'));
  bus.emit('world.booted', { firstTime: !bornAt });
  beatAt = Date.now();
  runTime();
  loop = setInterval(beat, SECOND);
}

/** Resolves once everything is saved. */
export function stopWorld(): Promise<void> {
  line?.close();
  line = undefined;
  clearInterval(loop);
  loop = undefined;
  stopTime();
  for (const stop of stops) stop();
  stops = [];
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('pagehide', onLeave);
  runtimeState.set((s) => void (s.phase = 'cold'));
  return flush();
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
  const erased = Promise.all([slices.eraseAll(), vfs.eraseAll()]);
  // The copies are in there, and would bring everything back.
  localStorage.clear();
  await erased;
  location.assign(location.pathname);
}
