import { clock } from './clock';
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
  key?: string;
}

/** Return `{ retryIn }` to run the same task again later (e.g. Claude is out of budget). */
export type TaskHandler<P> = (
  payload: P,
  task: Task<P>
) => void | { retryIn: Ms } | Promise<void | { retryIn: Ms }>;

const slice = createSlice('scheduler', () => ({ tasks: {} as Record<Id, Task> }));
const handlers = new Map<string, TaskHandler<never>>();

/** `key` makes a task unique: scheduling the same key again replaces the earlier one. */
export function schedule<K extends keyof TaskMap>(
  type: K,
  payload: TaskMap[K],
  when: { at?: Ms; in?: Ms; key?: string }
): Id {
  const id = newId('task');
  const at = when.at ?? clock.now() + (when.in ?? 0);
  slice.set((draft) => {
    if (when.key)
      for (const task of Object.values(draft.tasks)) if (task.key === when.key) delete draft.tasks[task.id];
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
  return Object.values(slice.get().tasks).filter((task) => task.type === type) as Task<TaskMap[K]>[];
}

/** Called by the world loop. Runs due tasks oldest first; a burst after a long absence is spread over several beats. */
export function runDueTasks(now: Ms, limit = 40): number {
  const due = Object.values(slice.get().tasks)
    .filter((task) => task.at <= now && handlers.has(task.type))
    .sort((a, b) => a.at - b.at)
    .slice(0, limit);
  if (!due.length) return 0;

  slice.set((draft) => {
    for (const { id } of due) delete draft.tasks[id];
  });

  for (const task of due)
    void (async () => {
      try {
        const outcome = await (handlers.get(task.type) as TaskHandler<unknown>)(task.payload, task);
        if (outcome && 'retryIn' in outcome)
          slice.set((draft) => {
            draft.tasks[task.id] = { ...task, at: clock.now() + outcome.retryIn };
          });
      } catch (error) {
        console.error(`[scheduler] ${task.type} failed`, error);
      }
    })();

  return due.length;
}
