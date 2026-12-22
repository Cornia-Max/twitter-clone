import { clock, MINUTE } from './clock';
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
}

/**
 * Return `{ retryIn }` to run the same task again later (e.g. Claude is out of budget). A task stays saved until its
 * handler has finished: when the page is closed in the middle, or the handler throws, it starts again from the top. So
 * look at the state of things first, and change it in one go after the last `await`. Give up some day: `waitedFor(task)`.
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

export function onTask<K extends keyof TaskMap>(type: K, handler: TaskHandler<TaskMap[K]>): () => void {
  handlers.set(type as string, handler as TaskHandler<never>);
  return () => void handlers.delete(type as string);
}

export function pendingTasks<K extends keyof TaskMap>(type: K): Task<TaskMap[K]>[] {
  return Object.values(slice.get().tasks).filter(
    (task) => task.type === type && !running.has(task.id)
  ) as Task<TaskMap[K]>[];
}

/** Tasks of these kinds that are due later than `within` from now come within that time, in the same order. */
export function hurry(types: (keyof TaskMap)[], within: Ms): void {
  const now = clock.now();
  const late = Object.values(slice.get().tasks)
    .filter(({ id, type, at }) => at > now + within && isOneOf(types, type) && !running.has(id))
    .sort((a, b) => a.at - b.at);
  if (!late.length) return;
  slice.set((draft) => {
    late.forEach(({ id }, i) => void (draft.tasks[id].at = now + (within * (i + 1)) / (late.length + 1)));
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
  slice.set((draft) => {
    // Cancelled in the meantime.
    if (!draft.tasks[task.id]) return;
    if (again === null) delete draft.tasks[task.id];
    else draft.tasks[task.id] = { ...task, at: clock.now() + again, since: task.since ?? task.at, starts };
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
  slice.set((draft) => {
    for (const task of due) {
      const starts = (task.starts ?? 0) + 1;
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
