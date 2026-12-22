import { BrainError } from '@/brain';
import { DAY, MINUTE } from '@/kernel/clock';
import { waitedFor } from '@/kernel/scheduler';
import type { Task } from '@/kernel/scheduler';
import type { Ms } from '@/contracts/common';

/** Asked again later while Claude cannot be reached. What it refuses would be refused, and paid for, every time. */
export function askLater(
  error: unknown,
  task: Task,
  { days = 14, every = 20 * MINUTE } = {}
): { retryIn: Ms } {
  if (error instanceof BrainError && error.problem !== 'refused' && waitedFor(task) < days * DAY)
    return { retryIn: every };
  throw error;
}
