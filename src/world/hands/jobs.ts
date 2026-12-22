import { clock, DAY } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { deskVolume } from './desk';
import type { Id, Ms } from '@/contracts/common';
import type { Job, Place } from '@/contracts/hands';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** They do the next thing at their computer (`loop.ts`). */
    'hands.step': { jobId: Id };
    /** Nobody has answered them, or Claude cannot be asked right now: they look again then. */
    'hands.wait': { jobId: Id };
  }
}

export const hands = createSlice('hands', () => ({ jobs: {} as Record<Id, Job> }), {
  // What came of it lives on in the journal.
  compact: ({ jobs }) => {
    const old = clock.now() - 30 * DAY;
    return {
      jobs: Object.fromEntries(Object.entries(jobs).filter(([, { doneAt }]) => !doneAt || doneAt > old))
    };
  }
});

export const jobsOf = (actorId: Id): Job[] =>
  Object.values(hands.get().jobs)
    .filter((job) => job.actorId === actorId)
    .sort((a, b) => b.startedAt - a.startedAt);
/** What they are sitting at right now. */
export const jobNow = (actorId: Id): Job | undefined =>
  jobsOf(actorId).find(({ status }) => status === 'working' || status === 'asking');

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Somebody sat down to do something. */
    'hands.started': { job: Job };
    /** It is over, one way or the other: `job.status` and `job.did` say how. */
    'hands.ended': { job: Job };
  }
}

const MOST_DID = 14;
/** Writes down what really happened. The same thing twice is one thing. */
export function didOf(jobId: Id, line: string): void {
  hands.set((s) => {
    const job = s.jobs[jobId];
    if (job && !job.did.includes(line)) job.did = [...job.did, line.slice(0, 320)].slice(-MOST_DID);
  });
}
/** A service saw something being changed from this disk. When it is somebody's computer, it belongs to what they did. */
export function witnessed(volume: string, line: string): void {
  const job = Object.values(hands.get().jobs).find(
    ({ actorId, status }) => (status === 'working' || status === 'asking') && volume === deskVolume(actorId)
  );
  if (job) didOf(job.id, line);
}

/** They get to it now: somebody has spoken to them, or what they waited for is there. */
export const nudge = (job: Job, at: Ms = clock.now()): Id =>
  schedule('hands.step', { jobId: job.id }, { at, key: `hands:${job.id}` });

/** Somebody who may decide it ends it: the boss takes the work back, or they no longer work there. */
export function callOff(jobId: Id): void {
  const job = hands.get().jobs[jobId];
  if (!job || job.doneAt) return;
  hands.set((s) => void Object.assign(s.jobs[jobId], { status: 'gave_up', doneAt: clock.now() }));
  bus.emit('hands.ended', { job: hands.get().jobs[jobId] });
}

/** They sit down and begin. One thing at a time: a new wish for the same place joins what they are doing. */
export function startJob(input: {
  actorId: Id;
  goal: string;
  place?: Place;
  unasked?: boolean;
  /** When they get to it. Default: in a moment. */
  at?: Ms;
}): Job {
  const { actorId, goal, place, unasked, at = clock.now() } = input;
  const current = jobNow(actorId);
  if (current && place && current.place?.app === place.app && current.place.ref === place.ref) {
    hands.set((s) => void (s.jobs[current.id].goal = `${current.goal}\nThen: ${goal}`.slice(-3000)));
    // It was planned for later, and now they do it now.
    if (!current.steps && at < current.startedAt) {
      hands.set((s) => void (s.jobs[current.id].startedAt = at));
      nudge(current, at);
    }
    return hands.get().jobs[current.id];
  }
  const job: Job = {
    id: newId('job'),
    actorId,
    goal: goal.trim().slice(0, 3000),
    ...(place && { place }),
    ...(unasked && { unasked }),
    status: 'working',
    startedAt: at,
    did: [],
    steps: 0
  };
  hands.set((s) => void (s.jobs[job.id] = job));
  nudge(job, at);
  bus.emit('hands.started', { job });
  return job;
}
