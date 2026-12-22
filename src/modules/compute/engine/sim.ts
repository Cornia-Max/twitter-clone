import { clock, MINUTE } from '@/kernel/clock';
import { core } from './state';
import type { Ms } from '@/contracts/common';

/**
 * The engine is one discrete-event simulation. Everything that will happen is a plan with an exact instant; `advance`
 * walks through them in order and settles what flows continuously (credits, energy, rental income) in closed form in
 * between. Two hours with the tab open and two hours with it closed therefore give the same result to the cent.
 *
 * Extend from the file that handles a kind: declare module './sim' { interface Plans { 'x.y': { … } } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface Plans {}

type Handler<P> = (payload: P, at: Ms) => void;
const handlers = new Map<string, Handler<never>>();
/** Settles continuous quantities over a stretch in which no rate changes. */
const flows = new Set<(from: Ms, to: Ms) => void>();
/** Instants that follow from the rates themselves (credits reaching zero) instead of being planned. */
const watches = new Set<(from: Ms) => { at: Ms; run: (at: Ms) => void } | null>();

/** One part that fails must not stop the clock for all the others. */
function safely<T>(work: () => T): T | undefined {
  try {
    return work();
  } catch (error) {
    console.error('[compute] a part of the engine failed', error);
    return undefined;
  }
}

let current: Ms | null = null;
let target: Ms = 0;
/** More than any rounding between two readings of the clock. */
const AHEAD: Ms = 2 * MINUTE;

/** World time as the engine sees it: the instant being processed, or now. */
export const simNow = (): Ms => current ?? clock.now();
/** Where a running catch-up is heading; the present otherwise. */
export const simTarget = (): Ms => (current === null ? clock.now() : target);

export const onFlow = (settle: (from: Ms, to: Ms) => void): void => void flows.add(settle);
export const onWatch = (watch: (from: Ms) => { at: Ms; run: (at: Ms) => void } | null): void =>
  void watches.add(watch);
export function onPlan<K extends keyof Plans>(kind: K, handler: Handler<Plans[K]>): void {
  handlers.set(kind as string, handler as Handler<never>);
}

/** The same id replaces the earlier plan. */
export function plan<K extends keyof Plans>(kind: K, payload: Plans[K], at: Ms, id?: string): void {
  const key = id ?? `${String(kind)}:${JSON.stringify(payload)}`;
  core.set((s) => {
    s.plans = s.plans.filter((p) => p.id !== key);
    s.plans.push({ id: key, kind: kind as string, at, payload });
  });
}
export const unplan = (id: string): void => {
  if (core.get().plans.some((p) => p.id === id))
    core.set((s) => void (s.plans = s.plans.filter((p) => p.id !== id)));
};
export const planned = (id: string): Ms | undefined => core.get().plans.find((p) => p.id === id)?.at;

function nextDue(from: Ms): { at: Ms; run: (at: Ms) => void } | null {
  let best: { at: Ms; run: (at: Ms) => void } | null = null;
  for (const p of core.get().plans)
    if (!best || p.at < best.at)
      best = {
        at: p.at,
        run: (at) => {
          core.set((s) => void (s.plans = s.plans.filter((other) => other.id !== p.id)));
          (handlers.get(p.kind) as Handler<unknown> | undefined)?.(p.payload, at);
        }
      };
  for (const watch of watches) {
    const due = safely(() => watch(from));
    if (due && (!best || due.at < best.at)) best = due;
  }
  return best;
}

/**
 * Lets everything up to `to` happen. Cheap when nothing is due. With `settle` the continuous quantities are brought up
 * to the present as well: required before anything that changes a rate.
 */
export function advance(to: Ms = clock.now(), settle = false): void {
  if (current !== null) return;
  const settled = core.get().settledUntil;
  // A world whose clock was set back would otherwise stand still until it has caught up with itself.
  const start = settled && settled - to < AHEAD ? settled : to;
  if (start !== settled) core.set((s) => void (s.settledUntil = start));
  if (to < start) return;

  const flow = (from: Ms, until: Ms): void => {
    if (until > from) for (const settleFlow of flows) safely(() => settleFlow(from, until));
    if (core.get().settledUntil !== until) core.set((s) => void (s.settledUntil = until));
  };

  target = to;
  try {
    let cursor = start;
    // A plan may schedule the next one at the same instant; the bound only guards against an endless loop.
    for (let steps = 0; steps < 200_000; steps++) {
      const due = nextDue(cursor);
      if (!due || due.at > to) break;
      const at = Math.max(cursor, due.at);
      current = at;
      flow(cursor, at);
      cursor = at;
      safely(() => due.run(at));
    }
    if (settle) {
      current = to;
      flow(cursor, to);
    }
  } finally {
    current = null;
  }
}

/** Call before changing anything the player pays for or earns from. */
export const sync = (): void => advance(clock.now(), true);
