import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { localTime } from '@/world/orgs';
import { homeOf } from './cast';
import { courtDay, isShut, setDeadline } from './docket';
import { caseOf } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Task, TaskMap } from '@/kernel/scheduler';
import type { Deadline, LegalCase } from '@/contracts/law';

/** Something somebody has to do for a case: write, decide, serve, rule. Survives reloads and waits for Claude. */
export type Step =
  | 'letter'
  | 'file'
  | 'serve'
  | 'plan'
  | 'turn'
  | 'rule'
  | 'hearing'
  | 'decide'
  | 'appeal'
  | 'collect'
  | 'counsel'
  | 'duty';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'law.step': { caseId: Id; step: Step; entryId?: Id; why?: string; since?: Ms };
  }
}

/** One pending step of a kind per case, or per paper it is about: planning it again replaces it. */
export const stepKey = (caseId: Id, step: Step, entryId = ''): string => `law:${step}:${caseId}:${entryId}`;

export function plan(
  caseId: Id,
  step: Step,
  at: Ms,
  more: { entryId?: Id; why?: string; since?: Ms } = {}
): void {
  const key = stepKey(caseId, step, more.entryId);
  schedule(
    'law.step',
    { caseId, step, ...more },
    { at: atTheDesk(at, `${key}:${Math.floor(at / DAY)}`), key }
  );
}

/** Lawyers, clerks and judges write between breakfast and dinner on working days. What is due right now stays. */
function atTheDesk(at: Ms, seed: string): Ms {
  if (at < clock.now() + 2 * HOUR) return at;
  const { timezone } = homeOf();
  const { hour } = localTime(timezone, at);
  if (!isShut(at, timezone) && hour >= 8.5 && hour < 18) return at;
  return courtDay(hour >= 18 ? at + DAY : at, rng(seed).float(8.6, 14), timezone);
}

export const planned = (caseId: Id, step: Step, entryId?: Id): Task<TaskMap['law.step']> | undefined =>
  pendingTasks('law.step').find(({ key }) => key === stepKey(caseId, step, entryId));

const office = (at: Ms): Ms => courtDay(at, 17, homeOf().timezone);

export const recordLink = (file: LegalCase): string | undefined =>
  file.host && file.filedAt ? `https://${file.host}/case/${file.id}` : undefined;

/** A date somebody has to keep. The player's own ones go into the calendar, as every court letter tells one to. */
export function setDate(
  caseId: Id,
  input: Omit<Deadline, 'id' | 'dueAt'> & { dueAt: Ms },
  options: { remind?: boolean } = {}
): Deadline {
  const file = caseOf(caseId);
  const deadline = setDeadline(caseId, { ...input, dueAt: office(input.dueAt) });
  if (file && input.side === file.playerIs && input.kind !== 'appeal' && options.remind !== false)
    tryService('calendar')?.add({
      title: `Due: ${input.what}`,
      startsAt: deadline.dueAt - HOUR,
      endsAt: deadline.dueAt,
      notes: `${file.title}${file.docket ? `, ${file.docket}` : ''}`,
      link: recordLink(file),
      remindBefore: (2 * DAY) / 60_000,
      source: 'invite'
    });
  return deadline;
}
