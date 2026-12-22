import type { Employee } from './company';
import type { Id, Ms } from './common';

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
  /** What they delivered, in their own words. */
  result?: string;
  /** 0..1 */
  quality?: number;
}

/** The player's staff. People live in `companies.employees` (src/world/company.ts); this is what one can do with them. */
export interface WorkforceService {
  employees(): Employee[];
  work(): WorkItem[];
  /** They do it at their own pace and report back ('work.done'), wherever they were asked. */
  assign(employeeId: Id, input: { title: string; detail: string; skill?: string }): WorkItem | null;
  terminate(employeeId: Id, reason: string): void;
}
