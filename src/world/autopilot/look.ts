import { BrainError, brainAvailable, usage } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { skipping } from '@/kernel/time';
import { noteAbout } from '@/world/actors';
import { mostMoney } from '@/world/helper/check';
import { problemOf } from '@/world/helper/answers';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { settings } from '@/world/settings';
import { createAsk } from './asks';
import { costOf, judge, promiseOf } from './limits';
import { tell } from './notice';
import { matterOf, matters, starts, undoIt } from './registry';
import {
  autopilot,
  changeLine,
  changePilot,
  dayKey,
  isOn,
  lineOf,
  pilotOf,
  running,
  thinking,
  usedToday
} from './state';
import { decide, matterText } from './think';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Verdict } from './limits';
import type { Decided } from './think';
import type { Input, LogLine, Matter, Pilot } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'autopilot.look': { companyId: Id; run: Id };
    'autopilot.do': { lineId: Id };
  }
}

/** Several things that come in one after the other are read together. */
const GROUP = 40 * SECOND;
/** A look without Claude: is there anything new or due? */
const ROUND = 2 * HOUR;
const AT_ONCE = 7;
/** How long something stands on the list before it is done, and how far apart they are. */
const NOTICE = 25 * SECOND;
const APART = 12 * SECOND;

/* ---------------------------------------------------- what it may cost ------------------------------------------- */

export const shareSpent = (state = usage.get()): number =>
  Object.entries(state.days[new Date().toLocaleDateString('en-CA')]?.byTask ?? {}).reduce(
    (sum, [task, used]) => (task.startsWith('autopilot.') ? sum + used.usd : sum),
    0
  );
export const shareLimit = (pilot: Pick<Pilot, 'share'>): number =>
  settings.get().dailyBudgetUsd * pilot.share;

function silence(pilot: Pilot): string | undefined {
  if (shareSpent() >= shareLimit(pilot))
    return `It has used its part of today\u2019s Claude budget ($${shareLimit(pilot).toFixed(2)}). It goes on tomorrow, or when you raise the part.`;
  if (!brainAvailable('react'))
    return 'Claude is not available right now: no key, or today\u2019s budget is used up.';
  return undefined;
}
function quiet(companyId: Id, why: string | undefined): void {
  const before = pilotOf(companyId)?.quiet;
  if (before === why) return;
  changePilot(companyId, (p) => {
    if (why) p.quiet = why;
    else delete p.quiet;
  });
  if (why && !before) tell(companyId, 'Autopilot is waiting', why, true);
}

/* ------------------------------------------------------ looking --------------------------------------------------- */

const keyOf = (companyId: Id): string => `autopilot.look:${companyId}`;

export function lookIn(companyId: Id, wait: Ms): void {
  const pilot = pilotOf(companyId);
  if (!pilot?.on) return;
  const at = clock.now() + wait;
  const waits = pendingTasks('autopilot.look').find(({ payload }) => payload.companyId === companyId);
  // Whatever is to come sooner stays.
  if (waits && waits.payload.run === pilot.run && waits.at <= at) return;
  schedule('autopilot.look', { companyId, run: pilot.run }, { at, key: keyOf(companyId) });
}
/** Something came in. */
export const arrived = (companyId?: Id): void =>
  running().forEach((p) => (!companyId || p.companyId === companyId) && lookIn(p.companyId, GROUP));

/** Once a day it looks for something to start by itself. */
export function ownMatter(pilot: Pilot, day = dayKey(clock.now())): Matter | undefined {
  const acts = starts(pilot).filter(({ area }) => pilot.areas[area] !== 'off');
  if (!acts.length) return undefined;
  return {
    id: `own:${day}`,
    area: acts[0].area,
    title: 'Something of your own',
    at: clock.now(),
    stamp: day,
    facts:
      'Nobody asked for this. Is there one thing worth starting today that serves the aim, that is not under way already and that the books allow? One good thing or nothing: leave it rather than keep people busy. A post says something true and new about the company, never filler.',
    app: 'company',
    path: `/autopilot/${encodeURIComponent(pilot.companyId)}`,
    acts
  };
}

/** The same thing in the same state is decided once. */
function isNew(pilot: Pilot, { id, stamp, area, acts }: Matter): boolean {
  if (pilot.handled[id] === stamp) return false;
  if ([area, ...acts.map((a) => a.area)].every((a) => pilot.areas[a] === 'off')) return false;
  const { log, asks } = autopilot.get();
  return (
    !log.some((l) => l.matter === id && l.status === 'planned') &&
    !asks.some((a) => a.matter === id && a.status === 'open')
  );
}

const looking = new Set<Id>();

async function look(companyId: Id, run: Id): Promise<void | { retryIn: Ms }> {
  if (!isOn(companyId, run)) return;
  if (looking.has(companyId)) return { retryIn: MINUTE };
  looking.add(companyId);
  try {
    const pilot = pilotOf(companyId)!;
    const all = (await matters(pilot)).filter((m) => isNew(pilot, m));
    all.sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || b.at - a.at);
    const today = dayKey(clock.now());
    const own = pilot.ownDay === today ? undefined : ownMatter(pilot, today);
    const now = [...all.slice(0, AT_ONCE), ...(own ? [own] : [])];
    if (!now.length) return quiet(companyId, undefined);
    const why = silence(pilot);
    if (why) {
      quiet(companyId, why);
      return { retryIn: HOUR };
    }
    thinking.set((s) => void (s.looking[companyId] = true));
    const decided = await decide(pilot, now);
    // Stopped while it was thinking: nothing of it counts.
    if (!isOn(companyId, run)) return;
    quiet(companyId, undefined);
    changePilot(companyId, (p) => {
      p.lookedAt = clock.now();
      if (own) p.ownDay = today;
    });
    for (const matter of now)
      settle(
        pilotOf(companyId)!,
        matter,
        decided.filter((d) => d.matter === matter)
      );
    if (all.length > AT_ONCE) lookIn(companyId, 20 * SECOND);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (isOn(companyId, run)) quiet(companyId, problemOf(error));
    return { retryIn: error.problem === 'bad_output' ? MINUTE : 5 * MINUTE };
  } finally {
    looking.delete(companyId);
    thinking.set((s) => void delete s.looking[companyId]);
  }
}

/* ------------------------------------------------- from words to a plan ------------------------------------------ */

/** What the player said about it themselves goes further than the limits do. */
function widened(pilot: Pilot, wish: string | undefined): Pilot {
  if (!wish) return pilot;
  const said = mostMoney(wish) * 100;
  return {
    ...pilot,
    perDecisionCents: Math.max(pilot.perDecisionCents, said),
    perDayCents: Math.max(pilot.perDayCents, usedToday(pilot.companyId) + said),
    perDealCents: Math.max(pilot.perDealCents, said),
    mine: []
  };
}

const inputOf = (
  d: Pick<Decided, 'act' | 'text' | 'cents' | 'pick' | 'label'> & { papers?: string[]; why?: string },
  matter: Matter
): Input => {
  const raw: Input = { text: d.text, cents: d.cents, pick: d.pick, papers: d.papers };
  // A price it proposes itself stands in what it told the player, too. Any other number has to come from the facts.
  const facts = `${matterText(matter, '')}\n${d.label}. ${d.why ?? ''} ${d.cents ? usd(d.cents) : ''}`;
  return d.act.fit?.(raw, facts) ?? raw;
};

/** All that was decided about one matter happens, or none of it: nobody is told of money that never went. */
function settle(pilot: Pilot, matter: Matter, decided: Decided[]): void {
  const { companyId } = pilot;
  const wish = pilot.wishes[matter.id];
  changePilot(companyId, (p) => {
    p.handled[matter.id] = matter.stamp;
    delete p.wishes[matter.id];
  });
  const real = decided.filter(({ act }) => act.id !== 'leave');
  if (!real.length) {
    const why = decided[0]?.why;
    // Nothing to start today is no news.
    if (why && !matter.id.startsWith('own:'))
      write(pilot, matter, decided[0], { status: 'left', input: {}, cents: 0 });
    return;
  }
  let spent = usedToday(companyId);
  const judged = real.map((d) => {
    const input = inputOf(d, matter);
    const verdict: Verdict = judge(widened(pilot, wish), spent, { ...d, matter, input });
    const cents = costOf({ act: d.act, input });
    const promised = promiseOf({ ...d, matter, input });
    spent += cents + promised;
    return { d, input, verdict, cents, promised };
  });
  const no = judged.find(({ verdict }) => verdict.go === 'leave');
  if (no)
    return void write(
      pilot,
      matter,
      { ...no.d, label: 'Left it alone', why: no.verdict.go === 'leave' ? no.verdict.because : '' },
      { status: 'blocked', input: no.input, cents: 0 }
    );
  const question = judged.find(({ verdict }) => verdict.go === 'ask');
  if (question && question.verdict.go === 'ask') {
    const { careful } = question.d;
    createAsk(pilot, matter, {
      because: question.verdict.because,
      why: question.d.why,
      cents: judged.reduce((sum, { cents }) => sum + cents, 0),
      would: { label: question.d.label, acts: judged.map(({ d, input }) => ({ act: d.act.id, input })) },
      careful: careful &&
        careful.act.id !== 'leave' &&
        !careful.act.cents && {
          label: careful.label,
          acts: [{ act: careful.act.id, input: inputOf(careful, matter) }]
        }
    });
    return;
  }
  plan(
    pilot,
    matter,
    judged.map(({ d, input, cents, promised }) => ({ d, input, cents, promised, wait: d.act.wait })),
    // The player said themselves what they want there.
    wish ? { approved: true } : {}
  );
}

/** Writes them on the list, one after the other. */
export function plan(
  pilot: Pilot,
  matter: Pick<Matter, 'id' | 'area' | 'title' | 'stamp' | 'actorId' | 'app' | 'path'>,
  steps: {
    d: Pick<Decided, 'label' | 'why' | 'act'>;
    input: Input;
    cents: number;
    promised?: number;
    wait?: Ms;
  }[],
  more: Partial<LogLine> = {}
): void {
  const now = clock.now();
  const queue = pendingTasks('autopilot.do').length;
  let after: Id | undefined;
  steps.forEach(({ d, input, cents, promised, wait }, i) => {
    const doneAt = now + (more.approved ? 4 * SECOND : Math.max(NOTICE, wait ?? 0)) + (queue + i) * APART;
    const line = write(pilot, matter, d, {
      ...more,
      status: 'planned',
      input,
      cents,
      ...(promised && { promised }),
      doneAt,
      after
    });
    after = line.id;
    schedule('autopilot.do', { lineId: line.id }, { at: doneAt, key: `autopilot.do:${line.id}` });
  });
}

export function write(
  pilot: Pick<Pilot, 'companyId' | 'run'>,
  matter: Pick<Matter, 'id' | 'area' | 'title' | 'stamp' | 'actorId' | 'app' | 'path'>,
  d: { label: string; why: string; act: { id: string; area?: Matter['area'] } },
  more: Partial<LogLine> & Pick<LogLine, 'status' | 'input' | 'cents'>
): LogLine {
  const line: LogLine = {
    id: newId('ap'),
    companyId: pilot.companyId,
    run: pilot.run,
    at: clock.now(),
    area: d.act.area ?? matter.area,
    title: matter.title,
    what: d.label,
    why: d.why,
    matter: matter.id,
    stamp: matter.stamp,
    actorId: matter.actorId,
    act: d.act.id,
    app: matter.app,
    path: matter.path,
    ...more
  };
  autopilot.set((s) => void s.log.unshift(line));
  return line;
}

/* ------------------------------------------------------- doing it ------------------------------------------------- */

const again = (companyId: Id, matter: Id): void => {
  changePilot(companyId, (p) => void delete p.handled[matter]);
  lookIn(companyId, 10 * SECOND);
};

async function carry(lineId: Id): Promise<void> {
  const line = lineOf(lineId);
  if (line?.status !== 'planned') return;
  const { companyId, run } = line;
  const on = (): boolean => isOn(companyId, run) && lineOf(lineId)?.status === 'planned';
  const pilot = pilotOf(companyId);
  if (!pilot || !on()) return changeLine(lineId, { status: 'called_off' });
  if (line.after && lineOf(line.after)?.status !== 'done')
    return changeLine(lineId, { status: 'called_off', note: 'What came before it did not work.' });

  const own = line.matter.startsWith('own:');
  const matter = own ? ownMatter(pilot, line.stamp) : await matterOf(pilot, line.matter);
  if (!on()) return;
  if (line.began && (own || !matter || matter.stamp !== line.stamp))
    return changeLine(lineId, {
      status: 'done',
      doneAt: clock.now(),
      note: 'The page was closed while this was done. Have a look whether it went through.'
    });
  if (!matter) return changeLine(lineId, { status: 'called_off', note: 'It was settled in the meantime.' });
  if (matter.stamp !== line.stamp) {
    changeLine(lineId, { status: 'called_off', note: 'Something new came in, so I look at it again.' });
    return again(companyId, line.matter);
  }
  const act = matter.acts.find(({ id }) => id === line.act);
  if (!act) return changeLine(lineId, { status: 'failed', note: 'This is no longer possible.' });
  if (!line.approved && !act.still) {
    // The limits may have been lowered since.
    const rest = usedToday(companyId) - line.cents - (line.promised ?? 0);
    const verdict = judge(pilot, rest, {
      matter,
      act,
      input: line.input,
      kind: 'routine',
      costsUsd: 0,
      comesIn: true,
      sure: true
    });
    if (verdict.go !== 'do') return changeLine(lineId, { status: 'called_off', note: verdict.because });
  }
  changeLine(lineId, { began: true });
  try {
    const done = await act.run(line.input, on);
    if (!on() && done.undo && undoIt(done.undo)) return changeLine(lineId, { status: 'called_off' });
    changeLine(lineId, {
      status: 'done',
      doneAt: clock.now(),
      cents: done.cents ?? line.cents,
      ...(done.app && { app: done.app }),
      ...(done.path && { path: done.path }),
      undo: done.undo,
      note: done.text
    });
    afterwards(lineOf(lineId)!, pilot);
  } catch (error) {
    if (lineOf(lineId)?.status !== 'planned') return;
    const note = error instanceof Error ? error.message : 'It did not work.';
    changeLine(lineId, { status: 'failed', note });
    if (line.cents > 0) tell(companyId, `Not done: ${line.what}`, `${line.title}. ${note}`);
  }
}

/** People who only ever hear from a deputy notice it sooner or later. */
const NOTICED = 4;
function afterwards(line: LogLine, pilot: Pilot): void {
  record({
    text: `${playerName()}'s deputy at ${pilot.name} decided about "${line.title}": ${line.what}${line.cents ? ` (${usd(line.cents)})` : ''}. ${line.why}`,
    who: line.actorId ? [line.actorId] : [],
    weight: 0.1 + Math.min(0.3, line.cents / 5_000_000),
    mine: true
  });
  if (!line.actorId || !line.input.text) return;
  const answers = autopilot
    .get()
    .log.filter(
      (l) =>
        l.actorId === line.actorId && l.status === 'done' && l.input.text && clock.now() - l.at < 14 * DAY
    ).length;
  if (answers === NOTICED)
    noteAbout(
      line.actorId,
      `I write to ${playerName()}, but it reads like a deputy answers. They do not seem to deal with me themselves.`,
      -5
    );
}

export function forget(companyId: Id): void {
  cancelTask(keyOf(companyId));
}

export const startLooking = (): Unsubscribe[] => [
  onTask('autopilot.look', async ({ companyId, run }) => {
    // While days pass in seconds the last look may still be thinking. It takes what has come in since along later.
    if (skipping() && looking.has(companyId)) return { retryIn: ROUND };
    const later = await look(companyId, run);
    if (later) return later;
    if (isOn(companyId, run)) lookIn(companyId, ROUND);
  }),
  onTask('autopilot.do', ({ lineId }) => carry(lineId))
];
