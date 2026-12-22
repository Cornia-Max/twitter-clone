import type { Employee } from './company';
import type { Cents, Id, Ms } from './common';
import type { Place } from './hands';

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
  /** What they delivered, in their own words. While blocked: what they need to know. Dropped by them: why. */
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
  /** Where they were asked for it, and come back with it. */
  place?: Place;
  /** Files they handed over (`vfs:` addresses). */
  files?: { name: string; url: string; sizeBytes?: number }[];
}

/** The player's staff. People live in `companies.employees` (src/world/company.ts); this is what one can do with them. */
export interface WorkforceService {
  employees(): Employee[];
  work(): WorkItem[];
  /**
   * They do it at their own pace and report back ('work.done'), wherever they were asked. The same title again while it is
   * blocked counts as the answer they were waiting for.
   */
  assign(
    employeeId: Id,
    input: { title: string; detail: string; skill?: string; place?: Place }
  ): WorkItem | null;
  /** Answers the question a blocked piece of work waits for. */
  clarify(workId: Id, answer: string): void;
  terminate(employeeId: Id, reason: string): void;
  /** What the last weeks at work were like for them, from the inside: what is on their mind, what they keep to themselves. */
  mindOf(employeeId: Id): string;
  /** Pay the company owes its people right now because a payday was missed. */
  unpaidWages(): { cents: Cents; since?: Ms; people: number };
}

/** Where the team of the player's own company talks, once there is such a place. */
export interface TeamRoomService {
  /**
   * '#research': where this person writes about work of that kind and the player reads it. What they have to say about it is
   * said there, not by mail. Null for people who are not in there.
   */
  roomFor(employeeId: Id, skill: string): string | null;
  /** The same room, as a place somebody at their computer comes back to with files. */
  placeFor(employeeId: Id, skill: string): Place | null;
  /** They write there. False when they are not in there. */
  say(employeeId: Id, skill: string, text: string, at: Ms): Promise<boolean>;
  /** Something all of them know about and will bring up. */
  heard(text: string, at: Ms): void;
  /** What was written there lately, oldest first. */
  lately(lines: number): string;
}

declare module '@/kernel/services' {
  interface Services {
    teamRoom: TeamRoomService;
  }
}
