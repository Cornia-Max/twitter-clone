import type { Employee } from './company';
import type { Cents, Id, Ms } from './common';

export interface WorkItem {
  id: Id;
  employeeId: Id;
  title: string;
  detail: string;
  /** Skill it exercises: 'ml-research', 'data', 'infra', 'frontend', 'design', 'sales', 'marketing', 'support', 'legal', 'finance'. */
  skill: string;
  createdAt: Ms;
  dueAt: Ms;
  status: 'doing' | 'done' | 'blocked' | 'dropped';
  /** What they delivered, in their own words. While blocked: what they need to know. */
  result?: string;
  /** 0..1 */
  quality?: number;
  /** Working hours they think it takes. Unknown until they have looked at it. */
  hours?: number;
  startedAt?: Ms;
  doneAt?: Ms;
  /** To be done at their own computer, for real, as soon as they are free. */
  byHand?: boolean;
  /** They do it there now (`src/world/hands`): it ends when that job ends. */
  jobId?: Id;
  /** Files they handed over (`vfs:` addresses). */
  files?: { name: string; url: string }[];
}

/** The player's staff. People live in `companies.employees` (src/world/company.ts); this is what one can do with them. */
export interface WorkforceService {
  employees(): Employee[];
  work(): WorkItem[];
  /**
   * They do it at their own pace and report back ('work.done'), wherever they were asked. The same title again while it is
   * blocked counts as the answer they were waiting for.
   */
  assign(employeeId: Id, input: { title: string; detail: string; skill?: string }): WorkItem | null;
  /** Answers the question a blocked piece of work waits for. */
  clarify(workId: Id, answer: string): void;
  terminate(employeeId: Id, reason: string): void;
  /** Pay the company owes its people right now because a payday was missed. */
  unpaidWages(): { cents: Cents; since?: Ms; people: number };
}
