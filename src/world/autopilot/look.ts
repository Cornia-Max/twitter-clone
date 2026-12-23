import { BrainError, brainAvailable, usage } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { clockWaits, skipping } from '@/kernel/time';
import { getActor, noteAbout } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { mostMoney } from '@/world/helper/check';
import { problemOf } from '@/world/helper/answers';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { settings } from '@/world/settings';
import { createAsk } from './asks';
import { agreedWith, calledLately, onPhoneWith, phonedSince } from './calls/state';
import { purseOf } from './cash';
import { alwaysTheirs, costOf, holds, judge, promiseOf, withoutGaps } from './limits';
import { tell } from './notice';
import { matterOf, matters, starts, undoIt } from './registry';
import {
  askFor,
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
import { unproven, without } from './reading';
import { decide, matterText } from './think';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Verdict } from './limits';
import type { Decided } from './think';
import type { Act, Input, LogLine, Matter, Pilot } from './types';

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
/** While days pass in seconds it decides once a day, about more at once, and in between only what would be too late by then. */
const DAILY = { every: 20 * HOUR, check: HOUR, most: 12 };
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
  const at = clock.now() + (skipping() ? Math.max(wait, DAILY.check) : wait);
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

const BASE: Record<Matter['area'], number> = {
  bills: 26,
  desk: 24,
  customers: 20,
  papers: 18,
  website: 18,
  mail: 14,
  hiring: 12,
  posts: 2
};
/** What comes first when a lot waits: what is due, what is about money, and who has many ears. */
export const importance = (m: Matter, now = clock.now()): number =>
  BASE[m.area] +
  (m.dueAt && m.dueAt - now < 3 * DAY ? 30 : 0) +
  Math.min(24, 5 * Math.log10(1 + mostMoney(m.theirs ?? ''))) +
  Math.min(16, 2.5 * Math.log10(1 + ((m.actorId && getActor(m.actorId)?.reach) || 0))) -
  Math.min(10, (now - m.at) / DAY);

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

/** Who is thinking, since when on the clock on the wall, and how to stop them. */
const looking = new Map<Id, { at: Ms; stop: AbortController }>();

/** When the next question may be asked while days pass, or 0 when it is time: something would be too late by then. */
function restOfDay({ lookedAt = 0 }: Pilot, all: Matter[], now = clock.now()): Ms {
  if (!skipping()) return 0;
  const next = lookedAt + DAILY.every;
  if (now >= next) return 0;
  const due = all.flatMap(({ dueAt }) => (dueAt && dueAt > now ? [dueAt] : []));
  return due.some((at) => at < Math.max(next, now + DAILY.check) + HOUR)
    ? 0
    : Math.min(DAILY.check, next - now);
}

async function look(companyId: Id, run: Id): Promise<void | { retryIn: Ms }> {
  if (!isOn(companyId, run)) return;
  const busy = looking.get(companyId);
  if (busy) {
    // Late is better than never, also when days have passed meanwhile. But nobody waits for ever for a dead line.
    if (Date.now() - busy.at < 3 * MINUTE) return { retryIn: skipping() ? DAILY.check : MINUTE };
    busy.stop.abort();
  }
  const mine = { at: Date.now(), stop: new AbortController() };
  looking.set(companyId, mine);
  try {
    const pilot = pilotOf(companyId)!;
    const all = (await matters(pilot)).filter((m) => isNew(pilot, m) && !onPhoneWith(m.actorId));
    const rest = restOfDay(pilot, all);
    if (rest) return { retryIn: rest };
    const most = skipping() ? DAILY.most : AT_ONCE;
    // Nobody comes back to it before tomorrow, so what is due till then goes first.
    const soon = ({ dueAt }: Matter): boolean =>
      skipping() && !!dueAt && dueAt < clock.now() + DAILY.every + DAILY.check;
    all.sort((a, b) => Number(soon(b)) - Number(soon(a)) || importance(b) - importance(a) || b.at - a.at);
    const today = dayKey(clock.now());
    const own = pilot.ownDay === today ? undefined : ownMatter(pilot, today);
    const now = [...all.slice(0, most), ...(own ? [own] : [])];
    // Its own idea of the day is worth no question of its own while days pass.
    if (!now.length || (skipping() && !all.length)) return quiet(companyId, undefined);
    const why = silence(pilot);
    if (why) {
      quiet(companyId, why);
      return { retryIn: skipping() ? DAILY.check : HOUR };
    }
    thinking.set((s) => void (s.looking[companyId] = true));
    // The player asked for something while it was thinking: that is not answered by this.
    const ordered = (one: Matter): boolean =>
      one === own && pilotOf(companyId)?.wishes[one.id] !== pilot.wishes[one.id];
    const decided = await decide(pilot, now, undefined, mine.stop.signal);
    // Stopped while it was thinking: nothing of it counts.
    if (!isOn(companyId, run)) return;
    quiet(companyId, undefined);
    changePilot(companyId, (p) => {
      p.lookedAt = clock.now();
      if (own && !ordered(own)) p.ownDay = today;
    });
    const not = new Map<Id, string>();
    for (const matter of now) {
      if (ordered(matter)) continue;
      // Settled on the phone with them while this was thought about, or on the line at this moment.
      if (matter !== own && (onPhoneWith(matter.actorId) || !isNew(pilotOf(companyId)!, matter))) continue;
      const of = decided.filter((d) => d.matter === matter);
      const why = settle(pilotOf(companyId)!, matter, of);
      if (why) not.set(matter.id, `You wanted: ${of.map(({ label }) => label).join(', ')}. ${why}`);
    }
    if (not.size) {
      const once = now.filter(({ id }) => not.has(id));
      const second = await decide(pilotOf(companyId)!, once, not, mine.stop.signal);
      if (!isOn(companyId, run)) return;
      for (const matter of once)
        settle(
          pilotOf(companyId)!,
          matter,
          second.filter((d) => d.matter === matter),
          not.get(matter.id)
        );
    }
    if (pilotOf(companyId)?.wishes[`own:${today}`] !== pilot.wishes[`own:${today}`])
      lookIn(companyId, SECOND);
    else if (all.length > most) lookIn(companyId, 20 * SECOND);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    // The next one is at work already.
    if (looking.get(companyId) !== mine) return;
    if (isOn(companyId, run)) quiet(companyId, problemOf(error));
    return { retryIn: skipping() ? DAILY.check : error.problem === 'bad_output' ? MINUTE : 5 * MINUTE };
  } finally {
    if (looking.get(companyId) === mine) {
      looking.delete(companyId);
      thinking.set((s) => void delete s.looking[companyId]);
    }
  }
}

/* ------------------------------------------------- from words to a plan ------------------------------------------ */

/** What it may do in this one matter: with everything it was given for it. */
export function mayIn(pilot: Pilot, { id, stamp }: Pick<Matter, 'id' | 'stamp'>): Pilot {
  const may = { ...pilot, accept: pilot.accept || pilot.given?.[id] === stamp };
  if (!pilot.free) return may;
  const purse = purseOf(pilot.companyId);
  return {
    ...may,
    perDecisionCents: purse,
    perDayCents: usedToday(pilot.companyId) + purse,
    perDealCents: Number.MAX_SAFE_INTEGER
  };
}

const upTo = (pilot: Pilot, cents: Cents): Pilot => ({
  ...pilot,
  perDecisionCents: Math.max(pilot.perDecisionCents, cents),
  perDayCents: Math.max(pilot.perDayCents, usedToday(pilot.companyId) + cents),
  perDealCents: Math.max(pilot.perDealCents, cents)
});
/** What the player said about it themselves goes further than the limits do. */
const widened = (pilot: Pilot, wish: string | undefined): Pilot =>
  wish ? { ...upTo(pilot, mostMoney(wish) * 100), mine: [] } : pilot;
/** Whoever has their yes from the phone may also get it in writing. Paying them is another matter: that is not said twice. */
const standing = ({ actorId }: Matter, act: Act, input: Input): Cents =>
  act.says && !act.cents?.(input) ? agreedWith(actorId) : 0;

const inputOf = (
  d: Pick<Decided, 'act' | 'text' | 'cents' | 'pick' | 'label'> & { papers?: string[]; why?: string },
  matter: Matter
): Input => {
  const raw: Input = { text: d.text, cents: d.cents, pick: d.pick, papers: d.papers };
  // A price it proposes itself stands in what it told the player, too. Any other number has to come from the facts.
  const facts = `${matterText(matter, '')}\n${d.label}. ${d.why ?? ''} ${d.cents ? usd(d.cents) : ''}`;
  return d.act.fit?.(raw, facts) ?? raw;
};

/** What is certain about work that was done: its own log and what stands in the matter, without what the other side claims. */
function certain({ companyId }: Pilot, { facts, theirs, actorId }: Matter): string {
  const own = theirs?.trim() ? facts.split(theirs.trim()).join('\n') : facts;
  const lines = theirs
    ? theirs
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 20)
    : [];
  return [
    lines.reduce((text, line) => text.replace(line, ''), own),
    ...autopilot
      .get()
      .log.filter(
        (l) => l.companyId === companyId && l.status === 'done' && !!actorId && l.actorId === actorId
      )
      .slice(0, 8)
      .map((l) => `${l.what}. ${l.note ?? ''}`)
  ].join('\n');
}

/** Words that came with a payment or a refund are for the person it is about: they go out as a message of their own. */
function withWords(d: Decided, matter: Matter, all: Decided[]): Decided[] {
  const act = matter.acts.find(({ id }) => id === 'answer');
  if (
    !d.text ||
    d.act.says ||
    d.act.what.includes('"text"') ||
    !act ||
    all.some((one) => one.act.id === 'answer')
  )
    return [d];
  return [
    { ...d, text: undefined },
    { ...d, act, cents: undefined, costsUsd: 0, label: 'Tell them' }
  ];
}

/** The person at the other end hears that an answer comes. Returns what they are told. */
function hold(pilot: Pilot, matter: Matter, text: string | undefined): string | undefined {
  const act = matter.id.startsWith('talk:') && matter.acts.find(({ id }) => id === 'answer');
  if (!act || !text) return undefined;
  const now = clock.now();
  const days = [now, now + DAY].map((at) =>
    inHomeTime(at, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  );
  const input = act.fit?.({ text, papers: [] }, `${matterText(matter, '')}\n${days.join('\n')}`) ?? { text };
  if (!input.text || !holds(input.text)) return undefined;
  const line = { label: 'Said that an answer comes', why: 'This one is yours to decide.', act };
  plan(pilot, matter, [{ d: line, input: { ...input, papers: [] }, cents: 0 }], { holding: true });
  return input.text;
}

/**
 * All that was decided about one matter happens, or none of it: nobody is told of money that never went. Returns why it
 * could not be like that when there is another way. `again`: that was said once already, and now it has to end.
 */
function settle(by: Pilot, matter: Matter, decided: Decided[], again?: string): string | undefined {
  const pilot = mayIn(by, matter);
  const { companyId } = pilot;
  const wish = pilot.wishes[matter.id];
  const real = decided.filter(({ act }) => act.id !== 'leave').flatMap((d) => withWords(d, matter, decided));
  const own = !real.length && decided[0] && alwaysTheirs(decided[0].kind);
  // What was settled on the phone needs no second no.
  if (own && !again && matter.acts.length && pilot.accept && !calledLately(matter.actorId))
    return `${own} But the person lets you decide this one, too, and does not want to be asked. Choose what is best for the company, a yes, a no or a counter offer, and give the finished text.`;
  if (own && !again && matter.acts.length)
    return `${own} So it goes to the person as a question. Choose the act you would take, with its text, so that a yes is enough, and write in "holding" only that you have it and come back to them by tomorrow, never the answer itself.`;
  // Whoever waited for money and wrote in anger also gets a word, not only the money.
  const mute =
    real.some(({ act }) => act.id === 'refund') &&
    !real.some(({ act }) => act.says) &&
    matter.acts.some(({ id }) => id === 'answer');
  if (mute && !again)
    return 'The money goes back, but nobody writes to them. Give both: the refund, and the answer that tells them.';
  let spent = usedToday(companyId);
  let claim: string | undefined;
  const beside = real.map(({ act }) => act.id);
  const known = certain(pilot, matter);
  const judged = real.map((d) => {
    const input = inputOf(d, matter);
    if (d.act.says && input.text) {
      const said = unproven(input.text, known, beside);
      if (said && !again) claim ??= said;
      // Twice said and still not so: the rest of it is true without that sentence.
      for (let one = said; again && one; one = unproven(input.text, known, beside))
        input.text = without(input.text, one);
    }
    if (wish) input.wish = wish;
    if (again && d.act.says && input.text) {
      const rest = withoutGaps(input.text);
      if (rest.length > 24) input.text = rest;
    }
    const agreed = standing(matter, d.act, input);
    const may = widened(pilot, wish);
    const verdict: Verdict = judge(agreed ? upTo(may, agreed) : may, spent, {
      ...d,
      matter,
      input,
      // Words inside the limits are not worth a third thought. Money is.
      sure: d.sure || (!!again && !!d.act.says)
    });
    const cents = costOf({ act: d.act, input });
    const due = promiseOf({ ...d, matter, input });
    // The call has filled the limit with it already.
    const promised = due > agreed ? due : 0;
    spent += cents + promised;
    return { d, input, verdict, cents, promised };
  });
  const no = judged.find(({ verdict }) => verdict.go === 'leave');
  // They have been asked and said in their own words what to do: that is the yes.
  const told = askFor(matter.id);
  const answered = !!wish && told?.status === 'answered' && told.answer === wish;
  const question = answered ? undefined : judged.find(({ verdict }) => verdict.go === 'ask');
  const other = judged.find(({ verdict }) => verdict.go === 'other');
  if (!no && !question && other?.verdict.go === 'other' && !again) return other.verdict.because;
  if (!no && claim && !again)
    return `"${claim}" says that something was done, and nothing you know shows that it was. Write what you will do, or what you really know from here.`;

  changePilot(companyId, (p) => {
    p.handled[matter.id] = matter.stamp;
    delete p.wishes[matter.id];
  });
  if (!real.length) {
    const why = decided[0]?.why;
    // Nothing to start today is no news.
    if (why && !matter.id.startsWith('own:'))
      write(pilot, matter, decided[0], { status: 'left', input: {}, cents: 0 });
    return undefined;
  }
  if (no?.verdict.go === 'leave') {
    write(
      pilot,
      matter,
      { ...no.d, label: 'Left it alone', why: no.verdict.because },
      { status: 'blocked', input: no.input, cents: 0 }
    );
    return undefined;
  }
  if (question?.verdict.go === 'ask') {
    const { careful } = question.d;
    const held = question.verdict.always ? hold(pilot, matter, question.d.holding) : undefined;
    createAsk(pilot, matter, {
      because: question.verdict.because,
      why: question.d.why,
      held,
      cents: judged.reduce((sum, { cents }) => sum + cents, 0),
      would: { label: question.d.label, acts: judged.map(({ d, input }) => ({ act: d.act.id, input })) },
      careful: careful &&
        careful.act.id !== 'leave' &&
        !careful.act.cents && {
          label: careful.label,
          acts: [{ act: careful.act.id, input: inputOf(careful, matter) }]
        }
    });
    return undefined;
  }
  if (other?.verdict.go === 'other') {
    // Twice not possible: the careful way it named itself, or nothing.
    const { careful } = other.d;
    const input = careful && inputOf(careful, matter);
    const fine =
      careful &&
      careful.act.id !== 'leave' &&
      judge(pilot, usedToday(companyId), {
        matter,
        act: careful.act,
        input: input!,
        kind: other.d.kind,
        costsUsd: 0,
        comesIn: false,
        sure: true
      }).go === 'do';
    if (fine)
      plan(pilot, matter, [
        {
          d: {
            label: careful.label,
            why: `${other.verdict.because} So I took the careful way.`,
            act: careful.act
          },
          input: input!,
          cents: 0
        }
      ]);
    else
      write(
        pilot,
        matter,
        {
          ...other.d,
          label: 'Left it for now',
          why: `${other.verdict.because} So nothing was sent or paid.`
        },
        { status: 'left', input: {}, cents: 0 }
      );
    return undefined;
  }
  plan(
    pilot,
    matter,
    judged.map(({ d, input, cents, promised, verdict }) => ({
      d,
      input,
      cents,
      promised,
      wait: d.act.wait,
      unasked: verdict.go === 'do' ? verdict.unasked : undefined,
      income: d.comesIn
    })),
    // The player said themselves what they want there.
    wish ? { approved: true } : {}
  );
  return undefined;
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
    unasked?: string;
    income?: boolean;
  }[],
  more: Partial<LogLine> = {}
): void {
  const now = clock.now();
  const queue = pendingTasks('autopilot.do').length;
  let after: Id | undefined;
  steps.forEach(({ d, input, cents, promised, wait, unasked, income }, i) => {
    const doneAt = now + (more.approved ? 4 * SECOND : Math.max(NOTICE, wait ?? 0)) + (queue + i) * APART;
    const line = write(pilot, matter, d, {
      ...more,
      status: 'planned',
      input,
      cents,
      ...(promised && { promised }),
      ...(unasked && !more.approved && { unasked }),
      ...(income && { income }),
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

async function carry(lineId: Id): Promise<void | { retryIn: Ms }> {
  const line = lineOf(lineId);
  if (line?.status !== 'planned') return;
  const { companyId, run } = line;
  const on = (): boolean => isOn(companyId, run) && lineOf(lineId)?.status === 'planned';
  const pilot = pilotOf(companyId);
  if (!pilot || !on()) return changeLine(lineId, { status: 'called_off' });
  const before = line.after && lineOf(line.after)?.status;
  // The refund is still on its way: the word about it waits for that.
  if (before === 'planned') return { retryIn: 5 * SECOND };
  if (line.after && before !== 'done')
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
  if (!own && !line.approved && !line.matter.startsWith('call:') && phonedSince(line.at, matter.actorId)) {
    changeLine(lineId, {
      status: 'called_off',
      note: 'We have talked on the phone since, so I look at it again.'
    });
    return again(companyId, line.matter);
  }
  const act = matter.acts.find(({ id }) => id === line.act);
  if (!act) return changeLine(lineId, { status: 'failed', note: 'This is no longer possible.' });
  if (!line.approved && !line.holding && !act.still) {
    // The limits may have been lowered since.
    const rest = usedToday(companyId) - line.cents - (line.promised ?? 0);
    const verdict = judge(upTo(mayIn(pilot, matter), standing(matter, act, line.input)), rest, {
      matter,
      act,
      input: line.input,
      kind: 'routine',
      costsUsd: 0,
      comesIn: !!line.income,
      sure: true
    });
    if (verdict.go !== 'do') {
      changeLine(lineId, { status: 'called_off', note: verdict.because });
      // The settings are others now, so it needs another way or an answer of the player.
      return verdict.go === 'leave' ? undefined : again(companyId, line.matter);
    }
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
    const later = await clockWaits(look(companyId, run));
    if (later) return later;
    if (isOn(companyId, run)) lookIn(companyId, ROUND);
  }),
  onTask('autopilot.do', ({ lineId }) => clockWaits(carry(lineId)))
];
