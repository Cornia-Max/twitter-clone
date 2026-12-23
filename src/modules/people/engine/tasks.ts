import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine, quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { overlap, record } from '@/world/journal';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { deliverEmail, playerEmail } from '@/world/comms';
import { callOff, hasHands, jobNow, startJob } from '@/world/hands';
import { companies, currentCompany } from '@/world/company';
import { playerName } from '@/world/player';
import { mimeOf } from '@/ui/mime';
import { deliver } from './results';
import { efficiency, qualityOf } from './morale';
import { SKILLS, skillOf } from './pay';
import { staffText } from './situation';
import { editEmployee, employeeById, fileOf, isEmployed, nameOf, work } from './state';
import { mainSkill, refreshMood, shock } from './staff';
import { afterHours, hoursBetween, isOfficeTime, nextOfficeTime } from './worktime';
import type { Employee } from '@/contracts/company';
import type { Place } from '@/contracts/hands';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { WorkItem } from '@/contracts/workforce';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** They look at what they were asked to do: can it be done, how long, what is unclear. */
    'people.plan': { workId: Id };
    'people.finish': { workId: Id };
  }
}

export const workById = (id: Id): WorkItem | undefined => work.get().items.find((w) => w.id === id);
export const edit = (id: Id, recipe: (w: WorkItem) => void): void =>
  work.set((s) => {
    const item = s.items.find((w) => w.id === id);
    if (item) recipe(item);
  });
export const workOf = (employeeId: Id): WorkItem[] =>
  work.get().items.filter((w) => w.employeeId === employeeId);

const isOpen = (w: WorkItem): boolean => w.status === 'doing' || w.status === 'blocked';
const running = (employeeId: Id): WorkItem | undefined =>
  workOf(employeeId).find((w) => w.status === 'doing' && w.startedAt && w.startedAt <= clock.now());

const skillFor = (e: Employee, title: string, detail: string, wanted?: string): string => {
  if (wanted && SKILLS.includes(wanted)) return wanted;
  const own = skillOf(e.title, e.department);
  const about = skillOf(title, detail);
  return about === 'operations' ? own : (e.skills[about] ?? 0) > 0.25 ? about : own;
};
const skillIn = (e: Employee, skill: string): number =>
  e.skills[skill] ?? (skill === skillOf(e.title, e.department) ? mainSkill(e) : 0.15);

export function assign(
  employeeId: Id,
  input: { title: string; detail: string; skill?: string; place?: Place }
): WorkItem | null {
  const e = employeeById(employeeId);
  const title = input.title.replace(/\s+/g, ' ').trim().slice(0, 140);
  if (!isEmployed(e) || !title) return null;
  const waiting = workOf(employeeId).find((w) => w.status === 'blocked' && overlap(w.title, title) > 0.6);
  if (waiting) {
    clarify(waiting.id, input.detail || input.title);
    return workById(waiting.id) ?? waiting;
  }
  const now = clock.now();
  // Talking about the same thing twice in a chat is not two pieces of work.
  const alike = input.place ? 0.55 : 0.85;
  const same = workOf(employeeId).find((w) => w.status === 'doing' && overlap(w.title, title) > alike);
  if (same) return same;
  const skill = skillFor(e, title, input.detail, input.skill);
  const item: WorkItem = {
    id: newId('work'),
    employeeId,
    title,
    detail: input.detail.trim().slice(0, 6000),
    skill,
    createdAt: now,
    dueAt: afterHours(now, 8),
    status: 'doing',
    ...(input.place && { place: input.place })
  };
  work.set((s) => void s.items.push(item));
  if (!fileOf(employeeId)?.notice) noteAbout(e.actorId, null, 0, 1);
  schedule('people.plan', { workId: item.id }, { at: lookAt(item, now), key: `plan:${item.id}` });
  return item;
}

/** During the day they look within minutes, otherwise in the morning. */
const lookAt = (item: WorkItem, now: Ms): Ms =>
  isOfficeTime(now) ? now + rng(item.id).float(0.7, 4) * MINUTE : nextOfficeTime(now);

export function clarify(workId: Id, answer: string): void {
  const item = workById(workId);
  if (item?.status !== 'blocked' || !answer.trim()) return;
  edit(workId, (w) => {
    w.detail = `${w.detail}\nThey asked: ${w.result ?? ''}\nAnswer: ${answer.trim()}`.slice(-8000);
    w.status = 'doing';
    delete w.result;
  });
  schedule('people.plan', { workId }, { at: lookAt(item, clock.now()), key: `plan:${workId}` });
}

export function drop(workId: Id): void {
  const item = workById(workId);
  if (!item || !isOpen(item)) return;
  cancelTask(`plan:${workId}`);
  cancelTask(`finish:${workId}`);
  const wasted = item.startedAt ? hoursBetween(item.startedAt, clock.now()) : 0;
  edit(workId, (w) => {
    w.status = 'dropped';
    w.doneAt = clock.now();
  });
  if (item.jobId) callOff(item.jobId);
  if (wasted > 4)
    shock(
      item.employeeId,
      -0.06,
      6,
      `"${item.title}" was cancelled after ${Math.round(wasted)} hours of work`
    );
  next(item.employeeId, clock.now());
}

/* ------------------------------------------------- looking at it ------------------------------------------------- */

const PLAN = `Somebody on the team is given a piece of work by their boss. They look at it with the eyes of their trade and decide.
start: they know enough. hours: working hours it really takes a person like them, 0.5 to 80, honest and not generous; small things are small. clarity: 0 (they guess what is meant) to 1 (it says exactly what is wanted and why).
ask: only when something essential is missing that they could not find out or reasonably decide themselves. question: what they ask, one or two sentences. Asking about details they could decide themselves annoys everybody, so they rarely do.
computer: only with start. True when it is done by really doing something at a computer in one sitting: looking into or changing a repo, a file, a page or something online, running or testing code, finding a bug, making a picture. False for what ends in a document, a plan, talks with people or takes days.
refuse: unlawful, against their conscience, or clearly not their job and beyond them. question: why, one or two sentences.`;

async function plan(item: WorkItem, at: Ms): Promise<void> {
  const e = employeeById(item.employeeId);
  const actor = e && getActor(e.actorId);
  if (!e || !actor) return;
  const { decision, computer, hours, clarity, question } = await brain.json({
    task: 'people.plan',
    lane: 'react',
    system: PLAN,
    prompt: `${worldBrief({ insider: true, news: 0 })}\n<person>\n${actorCard(actor)}\n${staffText(actor.id) ?? ''}\nSkill needed: ${item.skill}, theirs: ${skillIn(e, item.skill).toFixed(2)} of 1.\n</person>\n<task>\n${oneLine(item.title)}\n${quoted(item.detail)}\n</task>`,
    schema: z.object({
      decision: z.enum(['start', 'ask', 'refuse']),
      computer: z.boolean(),
      hours: z.number(),
      clarity: z.number(),
      question: z.string()
    }),
    maxTokens: 400
  });
  const asked = /\nThey asked: /.test(item.detail);
  if (decision !== 'start' && question.trim() && !(decision === 'ask' && asked)) {
    edit(item.id, (w) => {
      w.status = decision === 'ask' ? 'blocked' : 'dropped';
      w.result = question.trim();
      if (decision === 'refuse') w.doneAt = at;
    });
    report(e, workById(item.id)!, at);
    if (decision === 'refuse')
      record({
        text: `${actor.name} refused to do "${item.title}": ${oneLine(question)}`,
        who: [actor.id],
        weight: 0.25,
        at
      });
    return next(e.id, at);
  }
  // It is not made up afterwards, it really happens.
  if (computer && hasHands(actor)) {
    edit(item.id, (w) => {
      w.byHand = true;
      w.hours = 1;
    });
    return next(e.id, at);
  }
  // Unhappy or weak people need longer for the same thing.
  const slow = (fileOf(e.id)?.slowUntil ?? 0) > at ? 2.2 : 1;
  const real = (clamp(hours, 0.4, 80) * slow) / efficiency(e.morale, skillIn(e, item.skill));
  edit(item.id, (w) => {
    w.hours = Math.round(clamp(real, 0.3, 160) * 10) / 10;
    w.quality = clamp(clarity, 0, 1);
  });
  next(e.id, at);
}

/** They sit down to it. The work item follows the job (`hands.ts`), so it has to know the job before that begins. */
function sitDownTo(e: Employee, item: WorkItem, at: Ms): void {
  const id = newId('job');
  edit(item.id, (w) => {
    w.jobId = id;
    w.startedAt = at;
    w.dueAt = afterHours(at, 1);
  });
  editEmployee(e.id, (d) => void (d.currentTask = item.title));
  const job = startJob({
    id,
    actorId: e.actorId,
    goal: `${item.title}\n${item.detail}`,
    place: item.place ?? tryService('teamRoom')?.placeFor(e.id, item.skill) ?? undefined,
    at
  });
  // They are at something for the same place already, and this is one more thing there.
  if (job.id !== id) edit(item.id, (w) => void (w.jobId = job.id));
}

/** One thing at a time, in the order it came in. */
export function next(employeeId: Id, at: Ms): void {
  if (running(employeeId)) return;
  const e = employeeById(employeeId);
  const queue = workOf(employeeId).filter((w) => w.status === 'doing' && !w.startedAt && !w.jobId);
  // Still being read. It comes first all the same, and starts as soon as that is done.
  const [first] = queue;
  if (first && !first.hours && at < lookAt(first, first.createdAt) + HOUR && isEmployed(e)) return;
  const waiting = queue.find((w) => w.hours);
  if (!isEmployed(e) || !waiting) {
    if (isEmployed(e) && e.currentTask) editEmployee(employeeId, (d) => void delete d.currentTask);
    return;
  }
  if (waiting.byHand) {
    // Busy with something of their own: `hands.ts` comes back here when that is over. Waiting for an answer is not busy.
    if (jobNow(e.actorId)?.status !== 'working') sitDownTo(e, waiting, at);
    return;
  }
  const dueAt = Math.max(afterHours(at, waiting.hours!), at + 4 * MINUTE);
  edit(waiting.id, (w) => {
    w.startedAt = at;
    w.dueAt = dueAt;
  });
  editEmployee(employeeId, (d) => void (d.currentTask = waiting.title));
  schedule('people.finish', { workId: waiting.id }, { at: dueAt, key: `finish:${waiting.id}` });
}

/** 0..1, for the progress bar. */
export function progressOf(w: WorkItem, now: Ms): number {
  if (w.status === 'done') return 1;
  if (!w.startedAt || !w.hours) return 0;
  return clamp(hoursBetween(w.startedAt, now) / Math.max(0.1, hoursBetween(w.startedAt, w.dueAt)), 0, 0.99);
}

/* ------------------------------------------------------- done ---------------------------------------------------- */

/** They come back with it: where the team talks, or by mail as long as there is no such place. */
export function report(e: Employee, w: WorkItem, at: Ms, empty = false): void {
  bus.emit('work.done', w);
  if (!tryService('teamRoom')?.roomFor(e.id, w.skill)) mailAbout(e, w, at, empty);
}

/** The complete message of somebody at work, unless there is no mailbox yet. `empty`: nothing came of it. */
function mailAbout(e: Employee, w: WorkItem, at: Ms, empty = false): void {
  const actor = getActor(e.actorId);
  if (!actor || !playerEmail()) return;
  deliverEmail({
    from: { name: actor.name, email: actor.handles.email ?? '' },
    actorId: actor.id,
    subject: `${w.status === 'done' && !empty ? 'Done' : w.status === 'blocked' ? 'Question' : 'About'}: ${w.title}`,
    text: `${w.result ?? ''}\n\n${actor.name.split(' ')[0]}`,
    attachments: w.files?.map(({ name, url, sizeBytes = 0 }) => ({
      id: newId('att'),
      name,
      url,
      mime: mimeOf(name),
      sizeBytes
    })),
    category: 'primary',
    provenance: 'fictional',
    at
  });
}

async function finish(item: WorkItem, at: Ms): Promise<void> {
  const e = employeeById(item.employeeId);
  const actor = e && getActor(e.actorId);
  if (!isEmployed(e) || !actor) return;
  const morale = refreshMood(e.id, at);
  // Until now `quality` held how clear the task was.
  const quality = qualityOf({
    skill: skillIn(e, item.skill),
    morale,
    clarity: item.quality ?? 0.5,
    luck: clamp(rng(`${item.id}:luck`).gauss(0, 0.5), -1, 1)
  });
  const { report: words, files } = await deliver({ employee: e, actor, item, quality, at });
  edit(item.id, (w) => {
    w.status = 'done';
    w.doneAt = at;
    w.quality = quality;
    w.result = words;
    if (files.length) w.files = files;
  });
  // People get better at what they do, most of all from hard work that went well.
  const growth =
    Math.min(0.02, ((item.hours ?? 2) / 40) * 0.02) * (1 - skillIn(e, item.skill)) * (0.5 + quality);
  editEmployee(e.id, (d) => void (d.skills[item.skill] = clamp(skillIn(e, item.skill) + growth, 0, 0.99)));
  const done = workById(item.id)!;
  if (quality > 0.72) shock(e.id, 0.05, 7, `"${item.title}" turned out well`, at);
  record({
    text: `${actor.name} finished "${item.title}" for ${currentCompany()?.name ?? playerName()}.`,
    who: [actor.id],
    weight: 0.15,
    mine: true,
    at
  });
  report(e, done, at);
  next(e.id, at);
}

/** Sick, on vacation or gone: what they were doing moves, or stays where it is. */
function onAway(employeeId: Id, until: Ms): void {
  const w = running(employeeId);
  if (!w || w.jobId) return;
  const left = hoursBetween(clock.now(), w.dueAt);
  const dueAt = afterHours(until, Math.max(0.1, left));
  edit(w.id, (d) => void (d.dueAt = dueAt));
  schedule('people.finish', { workId: w.id }, { at: dueAt, key: `finish:${w.id}` });
}
function onLeft({ id }: Employee): void {
  for (const w of workOf(id))
    if (isOpen(w)) {
      cancelTask(`plan:${w.id}`);
      cancelTask(`finish:${w.id}`);
      edit(w.id, (d) => {
        d.status = 'dropped';
        d.doneAt = clock.now();
      });
      if (w.jobId) callOff(w.jobId);
    }
}

export const startTasks = (): Unsubscribe[] => [
  bus.on('people.away', ({ employeeId, until }) => onAway(employeeId, until)),
  bus.on('employee.left', ({ employee }) => onLeft(employee)),
  onTask('people.plan', async ({ workId }, task) => {
    const item = workById(workId);
    if (item?.status !== 'doing' || item.hours) return;
    const e = companies.get().employees[item.employeeId];
    if (e?.status === 'on_leave') return { retryIn: 6 * HOUR };
    if (!brainAvailable('react')) return { retryIn: HOUR };
    try {
      await plan(item, Math.min(clock.now(), task.at));
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 6 * DAY) return { retryIn: 20 * MINUTE };
      throw error;
    }
  }),
  onTask('people.finish', async ({ workId }, task) => {
    const item = workById(workId);
    if (item?.status !== 'doing') return;
    if (!brainAvailable('react')) return { retryIn: HOUR };
    try {
      await finish(item, task.at);
    } catch (error) {
      if (error instanceof BrainError && waitedFor(task) < 6 * DAY) return { retryIn: 20 * MINUTE };
      throw error;
    }
  })
];

export const nameFor = (w: WorkItem): string => nameOf(employeeById(w.employeeId)?.actorId ?? '');
