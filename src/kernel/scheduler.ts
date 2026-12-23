import { clock, DAY, MINUTE, SECOND } from './clock';
import { newId } from './ids';
import { createSlice } from './slice';
import type { Id, Ms } from '@/contracts/common';

/**
 * Things that will happen later, surviving reloads: a reply being typed, a parcel arriving, a filing being approved.
 * Extend from your module, never edit this file:
 *
 *   declare module '@/kernel/scheduler' { interface TaskMap { 'amazon.deliver': { orderId: Id } } }
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface TaskMap {}

export interface Task<P = unknown> {
  id: Id;
  type: string;
  payload: P;
  /** When it is due. After an absence handlers run late: stamp what they create with `task.at`, not `clock.now()`. */
  at: Ms;
  /** When it was due the first time, once it had to be run again. */
  since?: Ms;
  key?: string;
  /** How often it was started without coming to an end. */
  starts?: number;
  /** The real moment at which it asked for the first time to be run again. */
  triedAt?: Ms;
}

/**
 * Return `{ retryIn }` to run the same task again later (e.g. Claude is out of budget). A task stays saved until its
 * handler has finished: when the page is closed in the middle, or the handler throws, it starts again from the top. So
 * look at the state of things first, and change it in one go after the last `await`. Decide with `waitedFor(task)` when it
 * is too late for it to make sense; after three weeks of trying it is given up in any case.
 */
export type TaskHandler<P> = (
  payload: P,
  task: Task<P>
) => void | { retryIn: Ms } | Promise<void | { retryIn: Ms }>;

/** How long a task has been waiting for its end, over all its tries. Decide with this when to give up, not with `at`. */
export const waitedFor = ({ at, since }: Pick<Task, 'at' | 'since'>): Ms => clock.now() - (since ?? at);

const slice = createSlice('scheduler', () => ({ tasks: {} as Record<Id, Task> }));
const handlers = new Map<string, TaskHandler<never>>();
/** Started in this page and not finished. They are still saved, but for everybody else they no longer wait. */
const running = new Set<Id>();
/** A task that never gets to its end is given up, or it would come back at every start for ever. */
const MAX_STARTS = 4;
const GIVE_UP: Ms = 21 * DAY;

/** `key` makes a task unique: scheduling the same key again replaces the one that is still waiting. */
export function schedule<K extends keyof TaskMap>(
  type: K,
  payload: TaskMap[K],
  when: { at?: Ms; in?: Ms; key?: string }
): Id {
  const id = newId('task');
  const at = when.at ?? clock.now() + (when.in ?? 0);
  slice.set((draft) => {
    if (when.key)
      for (const task of Object.values(draft.tasks))
        if (task.key === when.key && !running.has(task.id)) delete draft.tasks[task.id];
    draft.tasks[id] = { id, type: type as string, payload, at, key: when.key };
  });
  return id;
}

export function cancelTask(idOrKey: string): void {
  slice.set((draft) => {
    for (const task of Object.values(draft.tasks))
      if (task.id === idOrKey || task.key === idOrKey) delete draft.tasks[task.id];
  });
}

/** Whether something of that key is still to come or being done right now. */
export const isScheduled = (key: string): boolean =>
  Object.values(slice.get().tasks).some((task) => task.key === key);

export function onTask<K extends keyof TaskMap>(type: K, handler: TaskHandler<TaskMap[K]>): () => void {
  handlers.set(type as string, handler as TaskHandler<never>);
  return () => void handlers.delete(type as string);
}

export function pendingTasks<K extends keyof TaskMap>(type: K): Task<TaskMap[K]>[] {
  return Object.values(slice.get().tasks).filter(
    (task) => task.type === type && !running.has(task.id)
  ) as Task<TaskMap[K]>[];
}

/**
 * Tasks of these kinds that are due later than `within` from now come within that time, spread over it and in the order
 * they had; `within` 0 means one after the other. What failed and waits for its next try keeps up to a minute, or a
 * service in trouble would be asked every second.
 */
export function hurry(types: (keyof TaskMap)[], within: Ms): void {
  const waiting = Object.values(slice.get().tasks).filter(
    ({ id, type }) => isOneOf(types, type) && !running.has(id)
  );
  bringForward(
    waiting.filter(({ since }) => since === undefined),
    within
  );
  bringForward(
    waiting.filter(({ since }) => since !== undefined),
    Math.max(within, MINUTE)
  );
}
function bringForward(tasks: Task[], within: Ms): void {
  const sooner = squeeze(
    tasks.map(({ at }) => at),
    within,
    clock.now()
  );
  if (sooner) slice.set((draft) => tasks.forEach(({ id }, i) => void (draft.tasks[id].at = sooner[i])));
}

/** What could not be done for want of something that is there again now: tried at once, one after the other. */
export function retryNow(types: string[]): void {
  const now = clock.now();
  const waiting = Object.values(slice.get().tasks)
    .filter(
      ({ id, type, since, at }) => since !== undefined && at > now && types.includes(type) && !running.has(id)
    )
    .sort((a, b) => a.at - b.at);
  if (!waiting.length) return;
  slice.set((draft) => {
    for (const [turn, { id }] of waiting.entries())
      draft.tasks[id].at = Math.min(draft.tasks[id].at, now + turn * SECOND);
  });
}

/** Moments that lie later than `within` from now, moved into that time without overtaking each other. */
export function squeeze(moments: Ms[], within: Ms, now: Ms): Ms[] | undefined {
  if (!moments.some((at) => at > now + within)) return;
  const order = moments.map((_, i) => i).sort((a, b) => moments[a] - moments[b]);
  const sooner = [...moments];
  let last = now;
  for (const [turn, i] of order.entries()) {
    if (moments[i] > now + within)
      sooner[i] = Math.max(
        last,
        Math.round(now + (within ? (within * (turn + 1)) / order.length : turn * SECOND))
      );
    last = Math.max(last, sooner[i]);
  }
  return sooner;
}

/** When the next one is due, and how many have been started and are not done (somebody is still thinking). */
export function nextTaskAt(): Ms {
  let next = Infinity;
  for (const { id, type, at } of Object.values(slice.get().tasks))
    if (at < next && handlers.has(type) && !running.has(id)) next = at;
  return next;
}
export const unfinishedTasks = (): number => running.size;

/** While time is skipped, tries lie at least this far apart. 0: as far as their handlers want. */
let leastApart: Ms = 0;
/** Tries that were put off further than their handlers asked for, and when those would have come. */
const putOff = new Map<Id, Ms>();
/**
 * Whoever waits for Claude or the network asks again every few minutes, by this world's clock. In a month that passes
 * within seconds that would be thousands of vain tries; `spaceTries(0)` brings them back to when they wanted to come.
 */
export function spaceTries(least: Ms): void {
  leastApart = least;
  if (least) return;
  const early = [...putOff].filter(([id]) => slice.get().tasks[id]);
  putOff.clear();
  if (!early.length) return;
  const now = clock.now();
  slice.set((draft) => {
    for (const [id, wait] of early) draft.tasks[id].at = Math.min(draft.tasks[id].at, now + wait);
  });
}

const isOneOf = (types: (keyof TaskMap)[], type: string): boolean => (types as string[]).includes(type);

/** How many tasks of these kinds are waiting. */
export const useWaiting = (types: (keyof TaskMap)[]): number =>
  slice.use(({ tasks }) => Object.values(tasks).filter(({ type }) => isOneOf(types, type)).length);

async function run(task: Task): Promise<void> {
  let again: Ms | null = null;
  let starts = 0;
  try {
    const outcome = await (handlers.get(task.type) as TaskHandler<unknown>)(task.payload, task);
    if (outcome && 'retryIn' in outcome) again = outcome.retryIn;
  } catch (error) {
    console.error(`[scheduler] ${task.type} failed`, error);
    starts = task.starts ?? 1;
    if (starts < MAX_STARTS) again = MINUTE * 5 ** (starts - 1);
  }
  running.delete(task.id);
  spared.delete(task.id);
  const now = clock.now();
  // Three weeks of the player's life: a month skipped in ten seconds has not given anybody a fair chance.
  const triedAt = task.triedAt ?? Date.now();
  if (again !== null && again < leastApart) putOff.set(task.id, again);
  else putOff.delete(task.id);
  slice.set((draft) => {
    // Cancelled in the meantime.
    if (!draft.tasks[task.id]) return;
    if (again === null || Date.now() - triedAt > GIVE_UP) delete draft.tasks[task.id];
    else
      draft.tasks[task.id] = {
        ...task,
        at: now + Math.max(again, leastApart),
        since: task.since ?? task.at,
        starts,
        triedAt
      };
  });
}

/** What was in the middle of its work when the player put the phone away. */
const spared = new Set<Id>();
/**
 * The page goes into the background and may be closed there without another word. That is nobody's fault: these starts do
 * not count, or whoever looks in for a moment several times a day would lose what people were working on for them. A start
 * that ends with the page dying in front of the player keeps counting.
 */
export function spareRunning(hidden: boolean): void {
  const ids = hidden ? [...running].filter((id) => !spared.has(id)) : [...spared];
  if (!hidden) spared.clear();
  const { tasks } = slice.get();
  const open = ids.filter((id) => tasks[id] && running.has(id));
  if (!open.length) return;
  if (hidden) for (const id of open) spared.add(id);
  slice.set((draft) => {
    for (const id of open) {
      const task = draft.tasks[id];
      task.starts = Math.max(0, (task.starts ?? 0) + (hidden ? -1 : 1));
    }
  });
}

/** Called by the world loop. Runs due tasks oldest first; a burst after a long absence is spread over several beats. */
export function runDueTasks(now: Ms, limit = 40): number {
  const due = Object.values(slice.get().tasks)
    .filter((task) => task.at <= now && handlers.has(task.type) && !running.has(task.id))
    .sort((a, b) => a.at - b.at)
    .slice(0, limit);
  if (!due.length) return 0;

  const started: Task[] = [];
  const away = document.visibilityState === 'hidden';
  slice.set((draft) => {
    for (const task of due) {
      if (away) spared.add(task.id);
      const starts = (task.starts ?? 0) + (away ? 0 : 1);
      if (starts > MAX_STARTS) {
        console.error(`[scheduler] gave up on ${task.type}, it never finished`);
        delete draft.tasks[task.id];
        continue;
      }
      started.push({ ...task, starts });
      draft.tasks[task.id].starts = starts;
    }
  });
  for (const task of started) running.add(task.id);
  for (const task of started) void run(task);
  return due.length;
}
