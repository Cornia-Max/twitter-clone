import { clock } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/** The next thing one part of the bank has to do by itself, worked out from its state. */
export interface Due {
  at: Ms;
  /** Stamps what it creates with `at` and changes the state so that it is not due any more. */
  run: () => void;
}
export type Part = () => Due | null;

const parts: Part[] = [];
export const addPart = (part: Part): void => void (parts.includes(part) || parts.push(part));

export const earliest = (candidates: (Due | null | undefined)[]): Due | null =>
  candidates.reduce<Due | null>((first, due) => (due && (!first || due.at < first.at) ? due : first), null);

/**
 * Lets everything happen that was due up to `now`, in the order of time, whatever part it belongs to. After an absence of
 * weeks the interest is computed on the balance of that day, not on today's, and nothing is booked twice.
 */
export function runClockwork(now: Ms = clock.now()): number {
  let done = 0;
  for (; done < 20_000; done++) {
    const due = earliest(parts.map((part) => part()));
    if (!due || due.at > now) break;
    due.run();
  }
  return done;
}
