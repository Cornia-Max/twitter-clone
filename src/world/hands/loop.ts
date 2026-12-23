import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { clamp } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { normalizePath, vfs } from '@/kernel/vfs';
import { parseVfsUrl } from '@/ui/media-url';
import { actors, getActor, noteAbout } from '../actors';
import { inHomeTime } from '../brief';
import { record } from '../journal';
import { startAlone } from './alone';
import { mattersFirst, PROMISED } from './begin';
import { startBasics } from './basics';
import { deskOf, leaveDesk } from './desk';
import { handOver, keysOf, mask, rightsOf } from './doors';
import { startForeignKeys } from './foreign';
import { didOf, hands, isOpenJob as isOpen, isPlan, jobsOf, nudge, restsUntil, wakeAt } from './jobs';
import { brief, conversation, decisionSchema, refreshed, SYSTEM } from './prompt';
import { roomOf } from './rooms';
import { toolsFor } from './tools';
import type { Sight } from '@/brain';
import type { Task } from '@/kernel/scheduler';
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
  /** What was said to them and handed to them after it. Never shortened: it is what they act on until the end. */
  heard?: string;
}
interface Work {
  brief: string;
  /** What the world was like then stands in the brief. */
  briefedAt?: Ms;
  turns: Turn[];
  /** Words of the chat up to here have been read. */
  heardAt: Ms;
  /** Decided and not finished: how far it got, and what came out so far. */
  open?: { decision: Decision; spoken: boolean; results: string[]; minutes: number };
  /** Answers that could not be read, in a row. */
  slips?: number;
  /** They were shown once what is still missing. */
  reminded?: boolean;
  /** They were told once that their own model went into the repository of another one. */
  strayed?: boolean;
  /** It has a folder of its own. Whatever was begun before there were such folders lies in the home folder. */
  apart?: true;
}
export const works = createSlice('hands.work', () => ({ byJob: {} as Record<Id, Work> }), {
  compact: ({ byJob }) => ({
    byJob: Object.fromEntries(Object.entries(byJob).filter(([id]) => isOpen(hands.get().jobs[id])))
  })
});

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
    return { ...next, heard: turn.heard };
  });
  return kept.reverse().flatMap(({ said, seen, heard }) => [
    { role: 'assistant' as const, content: said },
    { role: 'user' as const, content: heard ? `${seen}\n\n${heard}` : seen }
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
    const did = mattersFirst(ended.did, 4)
      .map((line) => line.slice(0, 260))
      .join('; ');
    const goal = ended.goal.split('\n')[0].slice(0, 160);
    // What they had set out to do is behind them. Next to what came of it, it would read like a second thing.
    actors.set((s) => {
      const relation = s.byId[actor.id]?.relation;
      if (relation) relation.notes = relation.notes.filter(({ text }) => text !== `${PROMISED} ${goal}`);
    });
    const looked = ended.looked?.slice(-3).join('; ');
    noteAbout(
      actor.id,
      did || looked
        ? `At their computer they ${[did, looked && `looked at it (${looked})`].filter(Boolean).join('; ')} (it was about: ${goal})`.slice(
            0,
            900
          )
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

/** Reading changes nothing, and still nobody may say later that it was not done, or that something else was read. */
function lookedAt(jobId: Id, name: string, given: unknown): void {
  const input = given && typeof given === 'object' ? Object.values(given) : [given];
  const [first] = input.filter((value): value is string => typeof value === 'string' && !!value.trim());
  const line = mask(`${name === 'run' ? '' : `${name.replace(/_/g, ' ')} `}${first ?? ''}`)
    .replace(/^\s*(?:(?:cd|mkdir)\s[^&;|]*(?:&&|;)\s*)+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  if (line)
    change(jobId, (j) => {
      if (!j.looked?.includes(line)) j.looked = [...(j.looked ?? []), line].slice(-6);
    });
}

/** How often they have written there without a word of the player in between. */
function inARow(job: Job): number {
  if (!job.place) return 0;
  const place = { actorId: job.actorId, ref: job.place.ref };
  const lines = roomFor(job)?.heard({ ...place, after: job.startedAt - HOUR }) ?? [];
  return lines
    .slice(lines.findLastIndex(({ from }) => from === 'player') + 1)
    .filter(({ from }) => from === 'actor').length;
}

/** The last thing they decided was to tell how it ended, and to do the rest of it with that. */
function toldAlready({ turns }: Work): boolean {
  const last = turns.at(-1);
  if (!last?.seen.startsWith('Sent')) return false;
  const { then, does } = JSON.parse(last.said) as Decision;
  return then === 'done' && does.length > 0;
}

/** In the chat they said a moment ago that they are on it. Before they saw anything there is nothing to add to that. */
export function saysItTwice(
  job: Job,
  { says, then, does }: Pick<Decision, 'says' | 'then' | 'does'>
): boolean {
  if (then !== 'go_on' || !does.length || says?.includes('?')) return false;
  if (job.closing || job.did.length || job.looked?.length || !job.place) return false;
  const place = { actorId: job.actorId, ref: job.place.ref };
  // Counted from when they sat down: thinking takes a while, and in a channel others have written in between.
  const lines = roomFor(job)?.heard({ ...place, after: job.startedAt - 10 * MINUTE }) ?? [];
  const asked = lines.findLastIndex(({ from }) => from === 'player');
  return lines.slice(asked + 1).some(({ from }) => from === 'actor');
}

/**
 * They are finished and talk about what they made without handing it over: the player sees neither their folders nor
 * their screen, so it goes along.
 */
function madeAndTold(job: Job, { files, then }: Pick<Decision, 'files' | 'then'>, text: string): string[] {
  if (then !== 'done' || files?.length || job.brought?.length) return [];
  const short = (path: string): string => path.replace(/^\/home\/[^/]+/, '~').replace(/[./]+$/, '');
  const places = (text.match(/(?:~|\/home)\/[\w./-]+/g) ?? []).map(short);
  const made = (job.looked ?? []).flatMap((line) => /^(?:write|edit) file (\S+\.\w+)/.exec(line)?.[1] ?? []);
  return [...new Set(made)].filter((path) => {
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
    return (name.length > 3 && text.includes(name)) || places.some((place) => short(path).startsWith(place));
  });
}
const NAMED_FILE = /(?:~|\/home)\/[\w./-]+\.(?:png|jpe?g|webp|gif|svg|pdf)\b/g;
const SAYS_ATTACHED = /\b(?:attach(?:ed|ing)|here(?:'s| is) (?:the|a) (?:screenshot|picture|pic|screen))\b/i;
/** Said of a picture that went along before, this is right. */
const SAYS_SENT =
  /\b(?:screenshot|picture|pic|photo)s? (?:is|are) (?:above|below|here|up there)\b|\bsent (?:you )?(?:the|a) (?:screenshot|picture|pic|photo)/i;
const NOTHING_ATTACHED =
  'Nothing went along with this message, because "files" was empty. The player sees no picture and no file so far.';

/** An earlier moment when the page was closed meanwhile: what they did then happened then. */
const momentOf = (due: Ms): Ms => (clock.now() - due > 90 * SECOND ? due : clock.now());

async function carryOut(job: Job, worker: Worker, tools: Tool[], at: Ms): Promise<void> {
  const room = roomFor(job);
  const open = (): NonNullable<Work['open']> | undefined => works.get().byJob[job.id]?.open;
  const start = open();
  if (!start) return;
  const { decision } = start;

  if (!start.spoken) {
    const again = !decision.files?.length && saysItTwice(job, decision);
    const text = again ? '' : (decision.says?.trim() ?? '');
    // Whoever names a picture on their machine in a message means to send it.
    const named = [...(text.match(NAMED_FILE) ?? []), ...madeAndTold(job, decision, text)];
    const wanted = [...new Set([...(decision.files ?? []), ...named])];
    const notes: string[] = [];
    const files: DeskFile[] = [];
    if (room && job.place && (text || wanted.length)) {
      const place = { actorId: job.actorId, ref: job.place.ref };
      const may = room.canAttach?.(place) ?? true;
      for (const path of wanted.slice(0, 10)) {
        const file = may
          ? await worker.desk.file(path.startsWith('~') ? path : normalizePath(path, worker.desk.cwd))
          : null;
        const refused = file && room.refuses?.(file);
        if (refused) notes.push(`${path} was not attached: ${refused}`);
        else if (file && !files.some(({ url }) => url === file.url)) files.push(file);
        else if (!file && decision.files?.includes(path))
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
    const sentBefore = works.get().byJob[job.id].turns.some(({ seen }) => seen.includes('Sent with '));
    if (text && room && !files.length && (SAYS_ATTACHED.test(text) || (!sentBefore && SAYS_SENT.test(text))))
      notes.push(NOTHING_ATTACHED);
    if (!room)
      for (const path of wanted) {
        const file = await worker.desk.file(
          path.startsWith('~') ? path : normalizePath(path, worker.desk.cwd)
        );
        if (file && files.length < 10) files.push(file);
      }
    if (files.length)
      change(
        job.id,
        (j) =>
          void (j.brought = [
            ...(j.brought ?? []).filter(({ path }) => !files.some((f) => f.path === path)),
            ...files
          ].slice(-10))
      );
    if (text && !room)
      notes.push(
        `Kept for the mail${files.length ? `, with ${files.map(({ name }) => name).join(', ')}` : ''}.`
      );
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
    const before = jobOf(job.id)?.did ?? [];
    try {
      const input: unknown = typeof given === 'string' ? JSON.parse(given || '{}') : given;
      if (!tool) throw new Error(`${name} is not there any more`);
      const result = await tool.run(tool.input.parse(input), worker, stop.signal);
      failed = !!result.failed;
      minutes = result.minutes ?? 1.5;
      if (result.did) didOf(job.id, result.did);
      else if (!failed && (jobOf(job.id)?.did.length ?? 0) <= before.length) lookedAt(job.id, name, given);
      if (result.sights?.length)
        sights.set(job.id, [...(sights.get(job.id) ?? []), ...result.sights].slice(-4));
      const left =
        result.files?.map(
          (f) => `[file on their computer: ${f.path}${f.width ? `, ${f.width}x${f.height}` : ''}]`
        ) ?? [];
      // What a service has on record about it, with the number that counts there.
      const seen = (jobOf(job.id)?.did ?? [])
        .filter((entry) => !before.includes(entry) && entry !== result.did)
        .map((entry) => `[on record: ${entry}]`);
      line = [shorten(result.text, OUTPUT), ...left, ...seen].filter(Boolean).join('\n');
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

const HOSTING = /\bendpoint|\bhost(?:ed|ing)?\b|\bdeploy/i;
/**
 * What was ordered and has a place where it would stand on record, and does not stand there. Whoever thinks they are
 * finished, or sits waiting although they asked for nothing, hears it once and goes on.
 */
export function stillOpen(
  { goal, did }: Pick<Job, 'goal' | 'did'>,
  { says, then }: Pick<Decision, 'says' | 'then'>
): string | null {
  if (then !== 'done' && then !== 'wait') return null;
  const waitsForNothing = then === 'wait' && !says?.trim();
  // Only a model has its place there. "Host a dinner" is something else.
  const hosted =
    !HOSTING.test(goal) ||
    !/\bmodel|classifier|hugging/i.test(goal) ||
    // Only what was really put online begins like that: a handler.py and the words of a commit speak of endpoints too.
    did.some((line) => /^(?:put|deployed|published) .*\b(?:endpoint|online)\b/i.test(line));
  if (hosted && !waitsForNothing) return null;
  return [
    waitsForNothing && 'They asked for nothing, so nobody answers and nothing happens while they wait.',
    !hosted &&
      'The goal says it is to be hosted, and no endpoint was made so far: that part is still to be done, whatever the numbers of the model are. A question the goal answers already is not asked. If it really cannot be done, they say what is in the way.',
    'They go on now.'
  ]
    .filter(Boolean)
    .join(' ');
}

/** A model they made themselves goes into a repository they made themselves. In any other one it spoils what is there. */
export function wrongPlace({ goal, did }: Pick<Job, 'goal' | 'did'>): string | null {
  if (!/\b(?:make|build|train|create|write)\b[^.]{0,80}\b(?:model|classifier)/i.test(goal)) return null;
  for (const line of did) {
    const [, repo] =
      /^committed to the \w+ model (\S+) .*(?:handler\.py|\.(?:pkl|npz|pt|pth|bin|safetensors|onnx|joblib))\b/.exec(
        line
      ) ?? [];
    if (repo && !did.some((other) => /^created the \w+ model /.test(other) && other.includes(` ${repo} `)))
      return `Look out: ${repo} was there before this job and holds something else, and now their new files are mixed into it. Unless the player named that very repository in the chat, they make a new one with a name of its own, put the model there, and take out of ${repo} again exactly what they added ("hf repo-files delete").`;
  }
  return null;
}

function conclude(job: Job, at: Ms): void {
  const work = works.get().byJob[job.id];
  const open = work?.open;
  if (!open || !isOpen(jobOf(job.id))) return;
  const { decision, results, minutes } = open;
  const heard = fromPlayer(newWords(job, work.heardAt));
  const missing =
    decision.does.length || heard || work.reminded ? null : stillOpen(jobOf(job.id) ?? job, decision);
  const astray = work.strayed ? null : wrongPlace(jobOf(job.id) ?? job);
  const looksAgain =
    decision.does.length > 0 || heard || !!missing || !!astray || results.includes(NOTHING_ATTACHED);
  keep(job.id, (w) => {
    if (missing) w.reminded = true;
    if (astray) w.strayed = true;
    w.turns.push({
      said: JSON.stringify(decision),
      seen: [...results, astray, missing].filter(Boolean).join('\n') || '(nothing happened)'
    });
    delete w.open;
  });
  change(job.id, (j) => {
    j.steps++;
    j.status = decision.then === 'wait' && !looksAgain && roomFor(job) ? 'asking' : 'working';
  });
  if (!looksAgain && (decision.then === 'done' || decision.then === 'drop'))
    return finish(job, decision.then === 'done' ? 'done' : 'gave_up', at);
  if (job.steps + 1 >= MOST_STEPS) return finish(job, 'gave_up', at);
  if (decision.then === 'later' && !looksAgain) {
    const until = at + clamp(decision.later_minutes || 60, 1, 14 * 24 * 60) * MINUTE;
    change(job.id, (j) => void (j.restsUntil = until));
    leaveDesk(job.actorId);
    return void wakeAt(job, until);
  }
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

/** Is that other thing what their hands are on? What is begun goes on; of two alike, the older one. */
function comesFirst(other: Job, job: Job): boolean {
  if (other.id === job.id || other.status !== 'working' || isPlan(other)) return false;
  const begun = job.status === 'working' && job.steps > 0;
  if (other.steps > 0 !== begun) return other.steps > 0;
  return other.startedAt < job.startedAt || (other.startedAt === job.startedAt && other.id < job.id);
}

const SMALL_WORDS =
  /^(?:the|and|for|can|you|make|please|with|that|this|into|them|then|have|will|from|what|your|their|hey|get|new|put|out|its|has|not|are|was)$/;
/** "work/tiny-model-sorts-k3f": what they would call it themselves, and never the same for two jobs. */
export function folderFor({ id, goal }: Pick<Job, 'id' | 'goal'>): string {
  const words = (
    mask(goal)
      .split('\n')[0]
      .toLowerCase()
      .match(/[a-z]{3,}/g) ?? []
  ).filter((word) => !SMALL_WORDS.test(word));
  return `work/${[...words.slice(0, 3), id.replace(/\W/g, '').slice(-3).toLowerCase()].join('-')}`;
}

async function step(job: Job, due: Ms): Promise<void | { retryIn: Ms }> {
  const actor = getActor(job.actorId);
  if (!actor || !actor.simulatable) return finish(job, 'gave_up', clock.now());
  const now = clock.now();
  const planned = restsUntil(job);
  // Worlds from before kept such a plan as an ordinary step, which was pulled forward.
  if (planned - now > HOUR) return void wakeAt(job, planned);
  // One pair of hands: what they are in the middle of comes first.
  if (jobsOf(actor.id).some((other) => comesFirst(other, job))) return { retryIn: MINUTE };
  const sooner = planned - now > 3 * MINUTE;
  if (job.restsUntil || job.startedAt > now)
    change(job.id, (j) => {
      delete j.restsUntil;
      // They sit there from now on, whatever they had said: for this chat they are at work.
      if (j.startedAt > now) j.startedAt = now;
    });
  const lane = job.unasked ? 'ambient' : 'react';
  const desk = deskOf(actor);
  // Nothing of theirs lies between the files of a job, so whatever is published from there belongs to it.
  const begun = works.get().byJob[job.id];
  desk.workIn(!begun || begun.apart ? folderFor(job) : null);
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
      (s) =>
        void (s.byJob[job.id] = {
          brief: text,
          briefedAt: now,
          turns: [],
          heardAt: lines.at(-1)?.at ?? now,
          apart: true
        })
    );
  } else if (now - (works.get().byJob[job.id].briefedAt ?? job.startedAt) > 3 * HOUR)
    keep(job.id, (w) => {
      w.brief = refreshed(w.brief, worker);
      w.briefedAt = now;
    });
  const work = works.get().byJob[job.id];
  const received = await download(job, worker, work.turns.length ? work.heardAt : job.startedAt - HOUR);
  const heard = newWords(job, work.heardAt).filter(({ from }) => from !== 'actor');
  for (const { from, text } of heard) if (from === 'player') handOver(actor.id, text, true);
  const at = momentOf(due);
  const rights = rightsOf(actor);

  const told = [
    heard.length > 0 && `New in the chat meanwhile:\n${conversation(heard, actor.name)}`,
    received.length > 0 && `Files from the chat, saved on their computer: ${received.join(', ')}`,
    ...(job.news ?? [])
  ]
    .filter(Boolean)
    .join('\n');
  const news = [
    `Now: ${inHomeTime(at, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}. Folder: ${desk.cwd}.${rights.length ? ` Keys and rights: ${rights.join('; ')}.` : ''}`,
    told,
    job.status === 'asking' &&
      !job.news?.length &&
      !fromPlayer(heard) &&
      'The player has not answered so far. They can wait no longer, or go on without it, or let it go.',
    job.steps >= LAST_STEPS && 'This has taken very long. They bring it to an end now, as far as it got.',
    sooner &&
      `They had meant to get to it around ${inHomeTime(planned, { hour: 'numeric', minute: '2-digit' })}, and have time for it now already.`,
    work.turns.length > 0 && !!job.restsUntil && 'They come back to it now, as they had meant to.',
    !work.turns.length && 'They sit down and begin.',
    // Many steps on, with only results in sight, somebody forgets that they were asked, and refuses what they have done.
    work.turns.length > 0 &&
      !job.unasked &&
      `This was asked of them, they said yes and are in the middle of it: "${oneLine(job.goal).slice(-600)}" What the results above show is done; what of it is still missing comes now.`,
    inARow(job) > 2 &&
      `They have written ${inARow(job)} messages in a row since the player's last word. Nobody narrates their work like that: until there is the result, or a question without which it does not go on, says is null.`,
    !heard.length &&
      toldAlready(work) &&
      'What came of it they have just told in the chat. If the results above are as they said, nothing is left to say: says is null. Only what turned out differently is worth another word.'
  ]
    .filter(Boolean)
    .join('\n');
  // The first message carries who they are and stays the same; the results of the last step and what is new come last.
  const turns = historyOf(work);
  const last = turns.pop();
  const prompt = last ? `${last.content}\n\n${news}` : `${work.brief}\n\n${news}`;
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
  const read = job.news?.length ?? 0;
  if (read)
    change(job.id, (j) => {
      j.news = j.news?.slice(read);
      if (!j.news?.length) delete j.news;
    });
  keep(job.id, (w) => {
    w.heardAt = Math.max(w.heardAt, ...heard.map(({ at: when }) => when));
    // The next steps have to know it too, or they undo what the player has just asked for.
    const before = w.turns.at(-1);
    if (told && before) before.heard = told;
    else if (told) w.brief += `\n\n${told}`;
    delete w.slips;
    w.open = { decision, spoken: false, results: [], minutes: 0.3 };
  });
  await carryOut(job, worker, tools, at);
  conclude(job, at);
}

async function onStep({ jobId }: { jobId: Id }, task: Task): Promise<void | { retryIn: Ms }> {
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
}

export function startHands(): Unsubscribe[] {
  return [
    startBasics(),
    startAlone(),
    ...startForeignKeys(),
    onTask('hands.step', onStep),
    onTask('hands.due', onStep),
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
