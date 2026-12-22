import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { overlap } from '../journal';
import { deskVolume } from './desk';
import { handOver } from './doors';
import type { Id, Ms } from '@/contracts/common';
import type { Job, Place } from '@/contracts/hands';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** They do the next thing at their computer (`loop.ts`). */
    'hands.step': { jobId: Id };
    /** The same, at a time somebody named: 'tonight at eight' stays tonight, however fast answers come (`pace.ts`). */
    'hands.due': { jobId: Id };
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
export const isOpenJob = (job: Job | undefined): job is Job =>
  job?.status === 'working' || job?.status === 'asking';

/** What is that far off is a plan for another time; anything sooner is as good as begun. */
const SOON = 20 * MINUTE;
/** Until when they do not touch it, when that is still to come. */
export const restsUntil = (job: Job): Ms => job.restsUntil ?? (job.steps ? 0 : job.startedAt);
export const isPlan = (job: Job, now: Ms = clock.now()): boolean =>
  isOpenJob(job) && restsUntil(job) > now + SOON;

const samePlace = (a: Place | undefined, b: Place | undefined): boolean =>
  !!a && !!b && a.app === b.app && a.ref === b.ref;

/**
 * What they are sitting at right now, or what they do for one place. Something promised for tonight keeps nobody from
 * anything until then.
 */
export const jobNow = (actorId: Id, place?: Place): Job | undefined => {
  const open = jobsOf(actorId).filter(
    (job) => isOpenJob(job) && !isPlan(job) && (!place || samePlace(job.place, place))
  );
  return open.find(({ status }) => status === 'working') ?? open[0];
};
/** What they said they would do later. */
export const plansOf = (actorId: Id): Job[] => jobsOf(actorId).filter((job) => isPlan(job));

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
  const [any] = Object.values(hands.get().jobs).filter(
    (open) => isOpenJob(open) && volume === deskVolume(open.actorId)
  );
  const job = any && (jobNow(any.actorId) ?? any);
  if (job) didOf(job.id, line);
}

/** They get to it now: somebody has spoken to them, or what they waited for is there. */
export const nudge = (job: Job, at: Ms = clock.now()): Id =>
  schedule('hands.step', { jobId: job.id }, { at, key: `hands:${job.id}` });
/** They get to it then. A named time is kept, a moment they need before they start is not. */
export const wakeAt = (job: Job, at: Ms): Id =>
  at - clock.now() > HOUR
    ? schedule('hands.due', { jobId: job.id }, { at, key: `hands:${job.id}` })
    : nudge(job, at);

/** Something they may be waiting for happened outside the chat: they see it, and whoever sat waiting goes on. */
export function bringNews(actorId: Id, text: string): void {
  for (const job of jobsOf(actorId).filter((entry) => isOpenJob(entry) && !isPlan(entry))) {
    hands.set((s) => void (s.jobs[job.id].news = [...(s.jobs[job.id].news ?? []), text].slice(-5)));
    if (job.status === 'asking') nudge(job);
  }
}

/** Somebody who may decide it ends it: the boss takes the work back, or they no longer work there. */
export function callOff(jobId: Id): void {
  const job = hands.get().jobs[jobId];
  if (!job || job.doneAt) return;
  hands.set((s) => void Object.assign(s.jobs[jobId], { status: 'gave_up', doneAt: clock.now() }));
  bus.emit('hands.ended', { job: hands.get().jobs[jobId] });
}

/**
 * They sit down and begin. One thing at a time: a new wish for the same place joins what they are doing, and what they had
 * planned there for another time moves.
 */
export function startJob(input: {
  actorId: Id;
  goal: string;
  place?: Place;
  unasked?: boolean;
  /** When they get to it. Default: in a moment. */
  at?: Ms;
  /** For whoever has to know it before `hands.started` is heard. */
  id?: Id;
}): Job {
  const { actorId, goal, place, unasked, at = clock.now(), id = newId('job') } = input;
  // What they are asked to do may carry the key for it.
  handOver(actorId, goal, true);
  const far = at > clock.now() + SOON;
  const planned = plansOf(actorId).find(
    (job) => samePlace(job.place, place) && overlap(job.goal, goal) > 0.6
  );
  if (planned) {
    hands.set((s) => {
      const job = s.jobs[planned.id];
      if (goal.length > job.goal.length) job.goal = goal.slice(0, 3000);
      if (job.steps) job.restsUntil = at;
      else job.startedAt = at;
    });
    wakeAt(planned, at);
    return hands.get().jobs[planned.id];
  }
  const current = place && jobNow(actorId, place);
  if (current && !far) {
    hands.set((s) => void (s.jobs[current.id].goal = `${current.goal}\nThen: ${goal}`.slice(-3000)));
    return hands.get().jobs[current.id];
  }
  const job: Job = {
    id,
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
  wakeAt(job, at);
  bus.emit('hands.started', { job });
  return job;
}
