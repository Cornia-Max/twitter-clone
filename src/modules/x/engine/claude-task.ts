import { brainAvailable, BrainError } from '@/brain';
import { MINUTE } from '@/kernel/clock';
import { onTask, pendingTasks, retryNow } from '@/kernel/scheduler';
import type { BrainProblem } from '@/brain';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { TaskMap } from '@/kernel/scheduler';

/** Answers that were paid for and could not be used, by task. */
const wasted = new Map<Id, number>();
const MAX_WASTED = 3;

/** How long to wait before asking again; null when the same question would only cost money again. */
function patience(problem: BrainProblem, id: Id): Ms | null {
  if (problem === 'refused') return null;
  if (problem === 'bad_output') {
    const count = (wasted.get(id) ?? 0) + 1;
    wasted.set(id, count);
    if (count >= MAX_WASTED) return null;
  }
  return (problem === 'budget' ? 60 : 10) * MINUTE;
}

const types = new Set<string>(['brands.hear']);
let answered = false;
/** With a new key or a larger budget those who could not answer do so at once, not when their hour is over. */
export function noticeClaude(): void {
  const available = brainAvailable('react');
  if (available && !answered) retryNow([...types]);
  answered = available;
}

/**
 * `onTask` for work that needs an answer from Claude. Let every `BrainError` through: this decides about another try,
 * and calls `giveUp` when there will be none.
 */
export function onClaudeTask<K extends keyof TaskMap>(
  type: K,
  work: (payload: TaskMap[K], at: Ms) => Promise<void | { retryIn: Ms }>,
  giveUp?: (payload: TaskMap[K], at: Ms, problem: BrainProblem) => void
): Unsubscribe {
  types.add(type);
  return onTask(type, async (payload, task) => {
    try {
      return await work(payload, task.at);
    } catch (error) {
      if (!(error instanceof BrainError)) throw error;
      // Planned anew while this one was trying: the new one does it.
      if (task.key && pendingTasks(type).some(({ key }) => key === task.key)) return undefined;
      const retryIn = patience(error.problem, task.id);
      if (retryIn !== null) return { retryIn };
      wasted.delete(task.id);
      giveUp?.(payload, task.at, error.problem);
      return undefined;
    }
  });
}
