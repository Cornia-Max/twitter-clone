import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { activeEmployees } from '@/world/company';
import { skillOf } from './pay';
import { editEmployee, employeeById, work } from './state';
import { edit, mailAbout, next, workById } from './tasks';
import { hoursBetween } from './worktime';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Job } from '@/contracts/hands';

/*
 * What somebody on the team does at their own computer (`src/world/hands`) stands in the console like all their work: begun
 * when they sat down, and finished with what really came out.
 */

const ofJob = (jobId: Id): Id | undefined => work.get().items.find((w) => w.jobId === jobId)?.id;
const asTitle = (goal: string): string => {
  const [line] = goal.split('\n');
  const [sentence] = line.split(/(?<=[^.]{12}[.;:!?])\s/);
  return sentence.length > 90 ? `${sentence.slice(0, 88).replace(/\s+\S*$/, '')}…` : sentence;
};

function onStarted({ job }: { job: Job }): void {
  // What they do for themselves is none of the company's business.
  const employee = activeEmployees().find(({ actorId }) => actorId === job.actorId);
  if (!employee || job.unasked || ofJob(job.id)) return;
  const title = asTitle(job.goal);
  work.set(
    (s) =>
      void s.items.push({
        id: `work:${job.id}`,
        employeeId: employee.id,
        title,
        detail: job.goal,
        skill: skillOf(employee.title, employee.department),
        createdAt: clock.now(),
        startedAt: Math.max(job.startedAt, clock.now()),
        dueAt: job.startedAt + 3_600_000,
        hours: 1,
        status: 'doing',
        jobId: job.id
      })
  );
  editEmployee(employee.id, (d) => void (d.currentTask = title));
}

function onEnded({ job }: { job: Job }): void {
  const id = ofJob(job.id);
  const item = id && workById(id);
  if (!item || item.status !== 'doing') return;
  const at = job.doneAt ?? clock.now();
  const done = job.status === 'done';
  const minutes = hoursBetween(item.startedAt ?? job.startedAt, at);
  edit(id, (w) => {
    w.status = done ? 'done' : 'dropped';
    w.doneAt = at;
    w.hours = Math.max(0.1, Math.round(minutes * 10) / 10);
    w.quality = done ? 0.55 + rng(job.id).float(0, 0.25) : 0.3;
    w.result = [
      ...(job.closing ? [job.closing] : []),
      job.did.length ? job.did.map((line) => `- ${line}`).join('\n') : 'Nothing was changed.'
    ].join('\n\n');
  });
  const e = employeeById(item.employeeId);
  const after = workById(id)!;
  // Whoever asked in a chat has heard it there already.
  if (!job.place) {
    if (done) bus.emit('work.done', after);
    if (e) mailAbout(e, after, at);
  }
  next(item.employeeId, at);
}

export const startHandsWork = (): Unsubscribe[] => [
  bus.on('hands.started', onStarted),
  bus.on('hands.ended', onEnded)
];
