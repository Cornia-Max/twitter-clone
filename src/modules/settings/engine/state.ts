import { createSlice } from '@/kernel/slice';
import type { BrainProblem } from '@/brain';
import type { Id, Ms } from '@/contracts/common';

export interface CallEntry {
  id: Id;
  at: Ms;
  task: string;
  model: string;
  usd: number;
  tokensIn: number;
  tokensOut: number;
}
export interface ProblemEntry {
  at: Ms;
  kind: BrainProblem;
  message: string;
}

/** The last things Claude was asked, newest first. The usage meter itself only keeps daily totals. */
export const callLog = createSlice(
  'settings_calls',
  () => ({ calls: [] as CallEntry[], problems: [] as ProblemEntry[] }),
  { compact: (s) => ({ calls: s.calls.slice(0, 200), problems: s.problems.slice(0, 40) }) }
);

export interface PastNotification {
  id: Id;
  appId: string;
  title: string;
  body: string;
  at: Ms;
  path?: string;
  url?: string;
}

/** Notification history: a day of everything that arrived, dismissed or not. */
export const notificationHistory = createSlice(
  'settings_notifications',
  () => ({ on: true, items: [] as PastNotification[] }),
  { compact: (s) => ({ ...s, items: s.items.slice(0, 300) }) }
);

/** Do Not Disturb by the clock. Minutes after midnight, local time. */
export const quietHours = createSlice('settings_quiet_hours', () => ({
  on: false,
  from: 22 * 60,
  to: 7 * 60,
  /** Where the schedule was when last looked at, so it only acts when it begins or ends. */
  inside: false
}));
