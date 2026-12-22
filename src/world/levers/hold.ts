import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { cancelTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '../actors';
import { publishHeadline } from '../headlines';
import { disclose, record } from '../journal';
import { fullDate } from '@/ui/format';
import { gripOf, modeOf } from './grips';
import { isMine, ME, nameOf } from './reach';
import {
  editFight,
  editHold,
  fightBetween,
  fightById,
  holdById,
  holdsIn,
  isSet,
  levers,
  otherSide
} from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Fight, GripId, Hold, Target } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'levers.begin': { holdId: Id };
    'levers.end': { holdId: Id };
    /** Whoever is to move in a fight does. */
    'levers.turn': { fightId: Id; by: Id };
    'levers.rule': { fightId: Id; by: Id; where: string; about: string };
    'levers.leak': { holdId: Id; who: Id };
    'levers.around': { fightId: Id };
    'levers.appeal': { holdId: Id; appealId: Id };
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Something is held up from now on, or is free again: whoever shows it looks again. */
    'levers.changed': { hold: Hold; on: boolean; at: Ms };
    /** The one hit tells its own users about it, at the place. */
    'levers.answered': { hold: Hold; text: string; at: Ms };
  }
}

const reachOfActor = (id: Id): number => getActor(id)?.reach ?? 1000;

/** How loud it gets: from who they are and how hard they press. */
const loudness = (hold: Pick<Hold, 'grip' | 'mode' | 'by' | 'on'>): number => {
  const size = Math.log10(Math.max(1000, Math.min(reachOfActor(hold.by), reachOfActor(hold.on))));
  return clamp((size - 3) * 0.17 + [0, 0.06, 0.18, 0.26][modeOf(hold.grip, hold.mode).force], 0.03, 0.8);
};

/** 'Google pauses new sign-ups with Google for Claude until 5 January' in the fixed words of the thing itself. */
export function describe(hold: Pick<Hold, 'grip' | 'mode' | 'thing' | 'countries'>): string {
  const grip = gripOf(hold.grip);
  return `${grip.name} for ${hold.thing}: ${modeOf(hold.grip, hold.mode).what}${hold.countries?.length ? ` (${hold.countries.join(', ')})` : ''}`;
}

const TAGS: Partial<Record<GripId, string[]>> = {
  supply: ['chips', 'gpu'],
  cloud: ['compute'],
  machine: ['gpu']
};

export interface Pull {
  grip: GripId;
  mode: string;
  by: Id;
  target: Target;
  days: number;
  /** Days until it begins. */
  inDays?: number;
  said: string;
  notice: string;
  truth: string;
  countries?: string[];
  headline?: string;
  rule?: Hold['rule'];
  at?: Ms;
}

export function stepIn(fightId: Id | undefined, by: Id, text: string, at: Ms, quiet = false): void {
  editFight(fightId, (f) => void f.steps.push({ at, by, text, ...(quiet && { quiet }) }));
}

/** When the other side has read it and decided. People are asked at once whether they will wait; companies meet first. */
export function nextTurn(fight: Fight, by: Id, hours: number, at: Ms = clock.now()): void {
  if (isMine(by) || fight.over) return;
  schedule(
    'levers.turn',
    { fightId: fight.id, by },
    { at: at + clamp(hours, 0.1, 24 * 14) * HOUR, key: `levers.turn:${fight.id}` }
  );
}

/** Somebody uses what they have. From this moment it is really so, wherever it can be seen. */
export function pull(input: Pull): Hold {
  const { by, target, grip, mode, countries, rule } = input;
  const at = input.at ?? clock.now();
  const before = levers
    .get()
    .holds.find(
      (one) =>
        one.by === by &&
        one.on === target.id &&
        one.grip === grip &&
        one.thing === target.thing &&
        isSet(one, at)
    );
  if (before)
    editHold(before.id, (one) =>
      Object.assign(one, { endedAt: at, end: 'It was replaced by a new decision.' })
    );
  if (before) cancelTask(`levers.end:${before.id}`);
  let fight = rule ? undefined : fightBetween(by, target.id);
  const first = !fight;
  if (!fight && !rule) {
    fight = { id: newId('fight'), a: by, b: target.id, at, steps: [], turns: 0 };
    const started = fight;
    levers.set((s) => void s.fights.unshift(started));
  }
  const from = at + Math.max(0, input.inDays ?? 0) * DAY;
  const hold: Hold = {
    id: newId('hold'),
    grip,
    mode,
    by,
    byName: nameOf(by),
    on: target.id,
    onName: nameOf(target.id),
    thing: target.thing,
    keys: target.keys,
    ...(countries?.length && { countries }),
    at,
    from,
    until: from + clamp(input.days, 0.05, 3650) * DAY,
    said: input.said.trim(),
    notice: input.notice.trim() || input.said.trim(),
    truth: input.truth.trim(),
    ...(fight && { fightId: fight.id }),
    ...(rule && { rule })
  };
  levers.set((s) => void s.holds.unshift(hold));
  schedule('levers.end', { holdId: hold.id }, { at: hold.until, key: `levers.end:${hold.id}` });
  if (from > at) schedule('levers.begin', { holdId: hold.id }, { at: from, key: `levers.begin:${hold.id}` });

  const what = describe(hold);
  const until = `until ${fullDate(hold.until)}`;
  stepIn(fight?.id, by, `${what}. From ${fullDate(from)} ${until}. Publicly: "${hold.said}"`, at);
  record({
    text: `${hold.byName} did this to ${hold.onName}: ${what}, ${until}.`,
    who: [by, target.id],
    public: !rule,
    weight: rule ? 0.4 : 0.6,
    ...(isMine(target.id) && { mine: true }),
    at
  });
  if (hold.truth && !rule) {
    record({
      text: `Why ${hold.byName} really did it to ${hold.onName}: ${hold.truth}`,
      who: [by],
      weight: 0.6,
      at
    });
    // Whoever says one thing outside and another inside has people who know both.
    if (chaos.chance(0.35))
      schedule(
        'levers.leak',
        { holdId: hold.id, who: by },
        { at: at + chaos.float(20, 24 * 9) * HOUR, key: `levers.leak:${hold.id}` }
      );
  }
  if (!rule) {
    const news = publishHeadline({
      title:
        input.headline?.trim() ||
        `${hold.byName} moves against ${hold.onName}: ${gripOf(grip).name}, ${hold.thing}`,
      facts: `${what}, ${until}. ${hold.byName} says: "${hold.said}"${first ? '' : ` It is the next step in a dispute with ${hold.onName}.`}`,
      kind: 'controversy',
      about: isMine(by) || isMine(target.id) ? 'player' : 'world',
      actorId: by,
      importance: loudness(hold),
      tags: ['ai', 'dispute', ...(TAGS[grip] ?? [])],
      at
    });
    editHold(hold.id, (one) => void (one.headlineId = news.id));
    feel(hold, at);
    noteAbout(target.id, `${hold.byName} did this to them: ${what}.`, isMine(by) ? -14 : 0, 2, at);
  }
  if (from <= at) bus.emit('levers.changed', { hold: holdById(hold.id)!, on: true, at });
  if (fight) nextTurn(fightById(fight.id)!, target.id, first ? 0.25 : 1.5, at);
  return holdById(hold.id)!;
}

/** The player's own company feels it: among its people and in what others think of it. */
function feel(hold: Hold, at: Ms): void {
  const hq = tryService('hq');
  if (!hq) return;
  const { force } = modeOf(hold.grip, hold.mode);
  if (isMine(hold.on) && hold.on !== ME)
    hq.affect(hold.on, {
      on: 'mood',
      by: -0.02 * force,
      rampDays: 2,
      fadeDays: 20,
      why: `${hold.byName}: ${describe(hold)}`,
      at
    });
  if (isMine(hold.by) && hold.by !== ME) {
    hq.affect(hold.by, {
      on: 'reputation',
      by: -0.015 * force,
      rampDays: 3,
      fadeDays: 40,
      why: `Held up ${hold.thing}`,
      at
    });
    hq.affect(hold.by, {
      on: 'mood',
      by: -0.01 * force,
      rampDays: 2,
      fadeDays: 20,
      why: `Part of the staff is against what was done to ${hold.onName}`,
      at
    });
  }
}

/** It is over: whoever shows it goes back to normal at once. */
export function lift(holdId: Id, how: string, at: Ms = clock.now()): Hold | undefined {
  const hold = holdById(holdId);
  if (!hold || hold.endedAt) return undefined;
  cancelTask(`levers.end:${holdId}`);
  cancelTask(`levers.begin:${holdId}`);
  cancelTask(`levers.leak:${holdId}`);
  const done = editHold(holdId, (one) => Object.assign(one, { endedAt: at, end: how }))!;
  bus.emit('levers.changed', { hold: done, on: false, at });
  record({
    text: `${gripOf(hold.grip).name} for ${hold.thing} works normally again. ${how}`,
    who: [hold.by, hold.on],
    public: !hold.rule,
    weight: 0.4,
    ...(isMine(hold.on) && { mine: true }),
    at
  });
  if (!hold.fightId) return done;
  stepIn(
    hold.fightId,
    hold.by,
    `${gripOf(hold.grip).name} for ${hold.thing} works normally again. ${how}`,
    at
  );
  publishHeadline({
    title: `${gripOf(hold.grip).name} works again for ${hold.thing}`,
    facts: `${how} ${hold.byName} had held it up since ${fullDate(hold.from)}.`,
    kind: 'controversy',
    about: isMine(hold.by) || isMine(hold.on) ? 'player' : 'world',
    actorId: hold.by,
    importance: loudness(hold) * 0.6,
    tags: ['ai', 'dispute'],
    because: hold.headlineId,
    at
  });
  const fight = fightById(hold.fightId);
  if (!fight || fight.over) return done;
  const left = holdsIn(fight.id, at);
  if (!left.length) close(fight.id, how, at);
  // Whoever hit back has no reason left once the first blow is gone, but they decide that themselves.
  else nextTurn(fight, left[0].by, 0.7, at);
  return done;
}

export function close(fightId: Id, how: string, at: Ms = clock.now()): void {
  const fight = fightById(fightId);
  if (!fight || fight.over) return;
  cancelTask(`levers.turn:${fightId}`);
  cancelTask(`levers.rule:${fightId}`);
  editFight(fightId, (f) => Object.assign(f, { over: { at, how }, offer: undefined }));
  for (const side of [fight.a, fight.b])
    if (side !== ME)
      noteAbout(side, `The dispute with ${nameOf(otherSide(fight, side))} is over: ${how}`, 0, 1, at);
}

/** Both agreed: everything either side holds is let go. */
export function settle(fightId: Id, how: string, at: Ms = clock.now()): void {
  const fight = fightById(fightId);
  if (!fight || fight.over) return;
  // Closed first, so that letting go of the first thing does not ask the other side what it does now.
  close(fightId, how, at);
  for (const one of holdsIn(fightId, at)) lift(one.id, how, at);
}

/** Somebody who knows talked: the real reason is public from now on. */
export function comesOut(holdId: Id, at: Ms): void {
  const hold = holdById(holdId);
  if (!hold?.truth || !hold.fightId) return;
  const secret = record({
    text: `Why ${hold.byName} really did it to ${hold.onName}: ${hold.truth}`,
    who: [hold.by],
    public: true,
    weight: 0.6,
    at
  });
  if (secret) disclose(secret);
  stepIn(
    hold.fightId,
    hold.by,
    `People who work at ${hold.byName} told reporters the real reason: ${hold.truth}`,
    at
  );
  publishHeadline({
    title: `Internal messages: why ${hold.byName} really went after ${hold.onName}`,
    facts: `People who work at ${hold.byName} say the public reason ("${hold.said}") is not the real one. According to them: ${hold.truth}`,
    kind: 'controversy',
    about: isMine(hold.by) || isMine(hold.on) ? 'player' : 'world',
    actorId: hold.by,
    importance: Math.min(0.85, loudness(hold) + 0.08),
    tags: ['ai', 'dispute', 'leak'],
    because: hold.headlineId,
    at
  });
  const fight = fightById(hold.fightId);
  if (fight && !fight.over) nextTurn(fight, hold.on, 1, at);
}

/** What the one hit writes where its own people run into it. */
export function answerAt(holdId: Id, text: string, at: Ms = clock.now()): void {
  const line = text.trim().replace(/\s+/g, ' ').slice(0, 240);
  if (!line || !holdById(holdId)) return;
  const hold = editHold(holdId, (one) => void (one.answer = { at, text: line }))!;
  bus.emit('levers.answered', { hold, text: line, at });
}
