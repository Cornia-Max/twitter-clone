import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { normalizePath, vfs } from '@/kernel/vfs';
import { parseVfsUrl } from '@/ui/media-url';
import { getActor, noteAbout } from '../actors';
import { inHomeTime } from '../brief';
import { record } from '../journal';
import { startAlone } from './alone';
import { startBasics } from './basics';
import { deskOf, leaveDesk } from './desk';
import { handOver, keysOf, rightsOf } from './doors';
import { didOf, hands, nudge } from './jobs';
import { brief, conversation, decisionSchema, SYSTEM } from './prompt';
import { roomOf } from './rooms';
import { toolsFor } from './tools';
import type { Sight } from '@/brain';
import type { TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { DeskFile, Job, Room, Tool, Worker } from '@/contracts/hands';
import type { Decision } from './prompt';

/*
 * One call to Claude is one decision; what it decided then really runs, and the results are the next question. Everything
 * is written down after each action, so closing the page in the middle costs nothing but time.
 */

interface Turn {
  /** What they decided, as Claude wrote it. */
  said: string;
  /** What came out. */
  seen: string;
}
interface Work {
  brief: string;
  turns: Turn[];
  /** Words of the chat up to here have been read. */
  heardAt: Ms;
  /** Decided and not finished: how far it got, and what came out so far. */
  open?: { decision: Decision; spoken: boolean; results: string[]; minutes: number };
  /** Answers that could not be read, in a row. */
  slips?: number;
}
export const works = createSlice('hands.work', () => ({ byJob: {} as Record<Id, Work> }), {
  compact: ({ byJob }) => ({
    byJob: Object.fromEntries(Object.entries(byJob).filter(([id]) => isOpen(hands.get().jobs[id])))
  })
});

const isOpen = (job: Job | undefined): boolean => job?.status === 'working' || job?.status === 'asking';

/** What a command may print into the conversation, and how much of it all is kept. The start and the end say the most. */
const OUTPUT = 6000;
const OLD_OUTPUT = 700;
const IN_ALL = 46_000;
const LAST_STEPS = 25;
const MOST_STEPS = 30;
/** Nobody answered: they look at it once more after this time, and then let it go. */
const PATIENCE = 20 * HOUR;

export function shorten(text: string, most: number): string {
  if (text.length <= most) return text;
  const head = text.slice(0, Math.floor(most * 0.55));
  const tail = text.slice(-Math.floor(most * 0.4));
  return `${head}\n[... ${text.length - head.length - tail.length} characters left out ...]\n${tail}`;
}

/** Files that were written long ago do not have to be read again at every step. */
const shortSaid = (said: string): string => {
  try {
    const decision = JSON.parse(said) as Decision;
    return JSON.stringify({
      ...decision,
      does: decision.does.map(({ tool, input }) => ({
        tool,
        input:
          typeof input === 'object' && input
            ? Object.fromEntries(
                Object.entries(input).map(([key, value]) => [
                  key,
                  typeof value === 'string' ? shorten(value, 400) : value
                ])
              )
            : input
      }))
    });
  } catch {
    return shorten(said, 800);
  }
};

function historyOf({ turns }: Work): { role: 'user' | 'assistant'; content: string }[] {
  let left = IN_ALL;
  const kept = [...turns].reverse().map((turn, age) => {
    const whole = age < 2 || (age < 5 && turn.said.length + turn.seen.length < left);
    const next = whole ? turn : { said: shortSaid(turn.said), seen: shorten(turn.seen, OLD_OUTPUT) };
    left -= next.said.length + next.seen.length;
    return next;
  });
  return kept.reverse().flatMap(({ said, seen }) => [
    { role: 'assistant' as const, content: said },
    { role: 'user' as const, content: seen }
  ]);
}

/** Pictures they looked at last. Too big to be saved: after a reload they have to look again. */
const sights = new Map<Id, Sight[]>();
const stops = new Map<Id, AbortController>();
const busy = new Set<Id>();

const jobOf = (id: Id): Job | undefined => hands.get().jobs[id];
const change = (id: Id, recipe: (job: Job) => void): void =>
  hands.set((s) => {
    if (s.jobs[id]) recipe(s.jobs[id]);
  });
const keep = (id: Id, recipe: (work: Work) => void): void =>
  works.set((s) => {
    if (s.byJob[id]) recipe(s.byJob[id]);
  });

const roomFor = (job: Job): Room | undefined => (job.place ? roomOf(job.place.app) : undefined);
function newWords(job: Job, after: Ms): TranscriptLine[] {
  const room = roomFor(job);
  return room && job.place ? room.heard({ actorId: job.actorId, ref: job.place.ref, after }) : [];
}
const fromPlayer = (lines: TranscriptLine[]): boolean => lines.some(({ from }) => from === 'player');

/** What the player attached lies in their Downloads folder, like after a click on it. */
async function download(job: Job, { desk }: Worker, after: Ms): Promise<string[]> {
  if (!job.place) return [];
  const sent = roomFor(job)?.files?.({ actorId: job.actorId, ref: job.place.ref, after }) ?? [];
  const names: string[] = [];
  for (const { name, url } of sent.slice(-6))
    try {
      const data = await fetchMedia(url);
      if (data) names.push((await desk.save(`Downloads/${name.replace(/[/\\]/g, '_')}`, data)).path);
    } catch (error) {
      console.error('[hands] attachment', error);
    }
  return names;
}
async function fetchMedia(url: string): Promise<Uint8Array | null> {
  const file = parseVfsUrl(url);
  if (file) return vfs.read(file.volume, file.path);
  if (!/^(data|blob):/.test(url)) return null;
  return new Uint8Array(await (await fetch(url)).arrayBuffer());
}

function finish(job: Job, status: 'done' | 'gave_up', at: Ms): void {
  change(job.id, (j) => {
    j.status = status;
    j.doneAt = at;
  });
  works.set((s) => void delete s.byJob[job.id]);
  sights.delete(job.id);
  leaveDesk(job.actorId);
  const actor = getActor(job.actorId);
  const ended = jobOf(job.id) ?? job;
  if (actor) {
    const did = ended.did.slice(-4).join('; ');
    const goal = ended.goal.split('\n')[0].slice(0, 160);
    noteAbout(
      actor.id,
      did
        ? `At their computer (${goal}): ${did}`.slice(0, 420)
        : `Sat down to do this and ${status === 'done' ? 'left it without changing anything' : 'gave up'}: ${goal}`,
      0,
      did ? 5 : 1
    );
    if (did)
      record({
        text: `${actor.name}: ${did}`,
        who: [actor.id],
        // What was done to something public is there for everybody to see; what ran at home is not.
        public: ended.did.some((line) => /\bpublic\b/.test(line)),
        weight: 0.3,
        at,
        key: `hands:${job.id}`
      });
  }
  bus.emit('hands.ended', { job: ended });
}

/** An earlier moment when the page was closed meanwhile: what they did then happened then. */
const momentOf = (due: Ms): Ms => (clock.now() - due > 90 * SECOND ? due : clock.now());

async function carryOut(job: Job, worker: Worker, tools: Tool[], at: Ms): Promise<void> {
  const room = roomFor(job);
  const open = (): NonNullable<Work['open']> | undefined => works.get().byJob[job.id]?.open;
  const start = open();
  if (!start) return;
  const { decision } = start;

  if (!start.spoken) {
    const text = decision.says?.trim() ?? '';
    const wanted = decision.files ?? [];
    const notes: string[] = [];
    const files: DeskFile[] = [];
    if (room && job.place && (text || wanted.length)) {
      const place = { actorId: job.actorId, ref: job.place.ref };
      const may = room.canAttach?.(place) ?? true;
      for (const path of wanted.slice(0, 10)) {
        const file = may
          ? await worker.desk.file(path.startsWith('~') ? path : normalizePath(path, worker.desk.cwd))
          : null;
        if (file) files.push(file);
        else
          notes.push(
            may
              ? `${path} was not attached: there is no such file.`
              : `${path} was not attached: they have no right to attach files here.`
          );
      }
      const sent = text || files.length ? await room.say({ ...place, text, files, at }) : false;
      if (text || files.length)
        notes.unshift(
          sent
            ? `Sent${files.length ? ` with ${files.map(({ name }) => name).join(', ')}` : ''}.`
            : 'The message could not be sent: they cannot write there any more.'
        );
    }
    if (text) change(job.id, (j) => void (j.closing = text.slice(0, 2000)));
    if (text && !room) notes.push('Kept for the mail.');
    keep(job.id, (w) => {
      if (!w.open) return;
      w.open.spoken = true;
      w.open.results.push(...notes);
    });
  }

  const from = decision.does.length ? (open()?.results.filter((r) => r.startsWith('> ')).length ?? 0) : 0;
  const actions = decision.does.slice(0, 3);
  for (let i = from; i < actions.length; i++) {
    if (!isOpen(jobOf(job.id))) return;
    const { tool: name, input: given } = actions[i];
    const tool = tools.find((t) => t.name === name);
    const stop = new AbortController();
    stops.set(job.id, stop);
    let failed = false;
    let line: string;
    let minutes = 1;
    try {
      const input: unknown = typeof given === 'string' ? JSON.parse(given || '{}') : given;
      if (!tool) throw new Error(`${name} is not there any more`);
      const result = await tool.run(tool.input.parse(input), worker, stop.signal);
      failed = !!result.failed;
      minutes = result.minutes ?? 1.5;
      if (result.did) didOf(job.id, result.did);
      if (result.sights?.length)
        sights.set(job.id, [...(sights.get(job.id) ?? []), ...result.sights].slice(-4));
      const left =
        result.files?.map(
          (f) => `[file on their computer: ${f.path}${f.width ? `, ${f.width}x${f.height}` : ''}]`
        ) ?? [];
      line = [shorten(result.text, OUTPUT), ...left].filter(Boolean).join('\n');
    } catch (error) {
      failed = true;
      line = `It did not work: ${error instanceof Error ? error.message.slice(0, 600) : String(error)}`;
    } finally {
      stops.delete(job.id);
    }
    const what =
      name === 'run' && given && typeof given === 'object' && 'command' in given
        ? `$ ${shorten(String(given.command), 300)}`
        : name;
    const interrupted =
      i + 1 < actions.length && !failed && fromPlayer(newWords(job, works.get().byJob[job.id]?.heardAt ?? 0));
    keep(job.id, (w) => {
      if (!w.open) return;
      w.open.minutes += minutes;
      w.open.results.push(`> ${what}${failed ? ' (failed)' : ''}\n${line}`);
      if ((failed || interrupted) && i + 1 < actions.length)
        w.open.results.push(
          `Not done: ${actions
            .slice(i + 1)
            .map(({ tool: other }) => other)
            .join(', ')}, ${failed ? 'because the one before failed.' : 'because a new message came in.'}`
        );
    });
    if (failed || interrupted) break;
  }
}

function conclude(job: Job, at: Ms): void {
  const open = works.get().byJob[job.id]?.open;
  if (!open || !isOpen(jobOf(job.id))) return;
  const { decision, results, minutes } = open;
  const heard = fromPlayer(newWords(job, works.get().byJob[job.id]?.heardAt ?? 0));
  const looksAgain = decision.does.length > 0 || heard;
  keep(job.id, (w) => {
    w.turns.push({ said: JSON.stringify(decision), seen: results.join('\n') || '(nothing happened)' });
    delete w.open;
  });
  change(job.id, (j) => {
    j.steps++;
    j.status = decision.then === 'wait' && !looksAgain && roomFor(job) ? 'asking' : 'working';
  });
  if (!looksAgain && (decision.then === 'done' || decision.then === 'drop'))
    return finish(job, decision.then === 'done' ? 'done' : 'gave_up', at);
  if (job.steps + 1 >= MOST_STEPS) return finish(job, 'gave_up', at);
  if (decision.then === 'wait' && !looksAgain && roomFor(job))
    return void schedule('hands.wait', { jobId: job.id }, { at: at + PATIENCE, key: `hands.wait:${job.id}` });
  nudge(job, at + (heard ? 2 * SECOND : Math.max(2 * SECOND, minutes * MINUTE)));
}

/** Trouble with Claude is no trouble of theirs: they go on where they were. */
function later(job: Job, error: BrainError): void | { retryIn: Ms } {
  const pause: Partial<Record<BrainError['problem'], Ms>> = {
    budget: 25 * MINUTE,
    no_key: 10 * MINUTE,
    bad_key: 10 * MINUTE,
    no_credit: 10 * MINUTE,
    rate_limited: MINUTE,
    network: MINUTE,
    aborted: 30 * SECOND
  };
  const wait = pause[error.problem];
  if (wait) return void schedule('hands.wait', { jobId: job.id }, { in: wait, key: `hands.wait:${job.id}` });
  // A refusal, or an answer that cannot be read, twice in a row: they leave it.
  const slips = (works.get().byJob[job.id]?.slips ?? 0) + 1;
  keep(job.id, (w) => void (w.slips = slips));
  if (slips > 2) finish(job, 'gave_up', clock.now());
  else nudge(job, clock.now() + 5 * SECOND);
}

async function step(job: Job, due: Ms): Promise<void | { retryIn: Ms }> {
  const actor = getActor(job.actorId);
  if (!actor || !actor.simulatable) return finish(job, 'gave_up', clock.now());
  const lane = job.unasked ? 'ambient' : 'react';
  const desk = deskOf(actor);
  const worker: Worker = { actor, job, desk, keys: (service) => keysOf(actor.id, service) };
  const tools = toolsFor(worker);

  // Decided before the page was closed, and not finished: that comes first, and needs nobody to think.
  if (works.get().byJob[job.id]?.open) {
    await carryOut(job, worker, tools, momentOf(due));
    return conclude(job, momentOf(due));
  }
  if (!brainAvailable(lane)) return later(job, new BrainError('budget', ''));

  if (!works.get().byJob[job.id]) {
    for (const { from, text } of newWords(job, 0).slice(-16)) if (from === 'player') handOver(actor.id, text);
    const lines = newWords(job, 0);
    const text = brief(worker, tools);
    works.set(
      (s) => void (s.byJob[job.id] = { brief: text, turns: [], heardAt: lines.at(-1)?.at ?? clock.now() })
    );
  }
  const work = works.get().byJob[job.id];
  const received = await download(job, worker, work.turns.length ? work.heardAt : job.startedAt - HOUR);
  const heard = newWords(job, work.heardAt).filter(({ from }) => from !== 'actor');
  for (const { from, text } of heard) if (from === 'player') handOver(actor.id, text);
  const at = momentOf(due);
  const rights = rightsOf(actor);

  const now = [
    `Now: ${inHomeTime(at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}. Folder: ${desk.cwd}.${rights.length ? ` Keys and rights: ${rights.join('; ')}.` : ''}`,
    heard.length > 0 && `New in the chat meanwhile:\n${conversation(heard, actor.name)}`,
    received.length > 0 && `Files from the chat, saved on their computer: ${received.join(', ')}`,
    job.status === 'asking' &&
      !fromPlayer(heard) &&
      'The player has not answered so far. They can wait no longer, or go on without it, or let it go.',
    job.steps >= LAST_STEPS && 'This has taken very long. They bring it to an end now, as far as it got.',
    !work.turns.length && 'They sit down and begin.'
  ]
    .filter(Boolean)
    .join('\n');
  // The first message carries who they are and stays the same; the results of the last step and what is new come last.
  const turns = historyOf(work);
  const last = turns.pop();
  const prompt = last ? `${last.content}\n\n${now}` : `${work.brief}\n\n${now}`;
  const history = last ? [{ role: 'user' as const, content: work.brief }, ...turns] : [];
  const pictures = sights.get(job.id);

  let decision: Decision;
  try {
    decision = await brain.json({
      task: 'hands.step',
      lane,
      system: SYSTEM,
      prompt,
      history,
      pictures,
      schema: decisionSchema(tools, !!roomFor(job) || !job.unasked),
      maxTokens: 5000
    });
  } catch (error) {
    if (error instanceof BrainError) return later(job, error);
    throw error;
  }
  if (!isOpen(jobOf(job.id))) return;
  sights.delete(job.id);
  keep(job.id, (w) => {
    w.heardAt = Math.max(w.heardAt, ...heard.map(({ at: when }) => when));
    delete w.slips;
    w.open = { decision, spoken: false, results: [], minutes: 0.3 };
  });
  await carryOut(job, worker, tools, at);
  conclude(job, at);
}

export function startHands(): Unsubscribe[] {
  return [
    startBasics(),
    startAlone(),
    onTask('hands.step', async ({ jobId }, task) => {
      const job = jobOf(jobId);
      if (!job || !isOpen(job)) return;
      // Somebody spoke to them while they were at it: they are, so they will see it.
      if (busy.has(jobId)) return { retryIn: 3 * SECOND };
      if (waitedFor(task) > 14 * DAY) return finish(job, 'gave_up', clock.now());
      busy.add(jobId);
      try {
        return await step(job, task.at);
      } finally {
        busy.delete(jobId);
      }
    }),
    onTask('hands.wait', ({ jobId }) => {
      const job = jobOf(jobId);
      if (job && isOpen(job)) nudge(job);
    }),
    // A command that runs for minutes ends when the player erases the job, or they are told to stop.
    hands.subscribe(() => {
      for (const [id, stop] of stops) if (!isOpen(jobOf(id))) stop.abort();
    })
  ];
}
