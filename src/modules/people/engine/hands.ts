import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { activeEmployees, companies } from '@/world/company';
import { hands, isPlan } from '@/world/hands';
import { skillOf } from './pay';
import { editEmployee, employeeById, work } from './state';
import { edit, next, report, workById } from './tasks';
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
        // What they have only promised for tonight does not keep them from anything until then.
        startedAt: Math.max(job.startedAt, clock.now()),
        dueAt: job.startedAt + 3_600_000,
        hours: 1,
        status: 'doing',
        jobId: job.id
      })
  );
  if (!isPlan(job)) editEmployee(employee.id, (d) => void (d.currentTask = title));
}

function onEnded({ job }: { job: Job }): void {
  const items = work.get().items.filter((w) => w.jobId === job.id && w.status === 'doing');
  if (!items.length) {
    // Something of their own is over: what waited for them in the console comes next.
    const free = activeEmployees().find(({ actorId }) => actorId === job.actorId);
    if (free) next(free.id, clock.now());
    return;
  }
  const at = job.doneAt ?? clock.now();
  const done = job.status === 'done';
  const empty = !job.did.length && !job.brought?.length;
  for (const item of items) {
    const hours = hoursBetween(item.startedAt ?? job.startedAt, at);
    edit(item.id, (w) => {
      w.status = done ? 'done' : 'dropped';
      w.doneAt = at;
      w.hours = Math.max(0.1, Math.round(hours * 10) / 10);
      w.quality = done && !empty ? 0.55 + rng(job.id).float(0, 0.25) : 0.3;
      if (job.brought?.length)
        w.files = job.brought.map(({ name, url, sizeBytes }) => ({ name, url, sizeBytes }));
      w.result = [job.closing, empty ? 'Nothing was changed.' : job.did.map((line) => `- ${line}`).join('\n')]
        .filter(Boolean)
        .join('\n\n');
    });
    const e = employeeById(item.employeeId);
    // Whoever asked in a chat has heard it there already.
    if (!job.place && e) report(e, workById(item.id)!, at, empty);
  }
  next(items[0].employeeId, at);
}

/** Older saved worlds may hold the same work twice. The second entry never ended and kept that person from all others. */
function mend(): void {
  const { items } = work.get();
  const twins = items.filter(
    ({ id, jobId }) => jobId && id === `work:${jobId}` && items.some((w) => w.jobId === jobId && w.id !== id)
  );
  if (twins.length)
    work.set((s) => void (s.items = s.items.filter(({ id }) => !twins.some((twin) => twin.id === id))));
  for (const w of work.get().items) {
    if (w.status !== 'doing' || !w.jobId) continue;
    const job = hands.get().jobs[w.jobId];
    if (job?.doneAt) onEnded({ job });
    else if (!job)
      edit(w.id, (d) => {
        d.status = 'dropped';
        d.doneAt = clock.now();
      });
  }
  for (const id of new Set(twins.map(({ employeeId }) => employeeId)))
    if (companies.get().employees[id]) next(id, clock.now());
}

export const startHandsWork = (): Unsubscribe[] => {
  mend();
  return [bus.on('hands.started', onStarted), bus.on('hands.ended', onEnded)];
};
