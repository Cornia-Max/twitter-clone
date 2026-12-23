import { chaos, clamp } from '@/kernel/rng';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { actors, getActor } from '@/world/actors';
import { agreementsWith } from '@/world/agreements';
import { activeEmployees } from '@/world/company';
import { officeOf } from '@/world/governments';
import { headlines } from '@/world/headlines';
import { controls, holdingOf } from '@/world/holdings';
import { overlap } from '@/world/journal';
import { localTime, orgActor, orgOf, ORGS, zoneOf } from '@/world/orgs';
import { zoneOfSeat } from '@/world/offices';
import { getPlayer } from '@/world/player';
import { agency } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Activity } from '@/world/settings';
import type { Rng } from '@/kernel/rng';
import type { Org, Sector } from '@/world/orgs';
import type { Stir } from './state';

/* ------------------------------------------------------ pace ------------------------------------------------------ */

const BASE: Record<Activity, Ms> = { calm: 24 * MINUTE, normal: 12 * MINUTE, busy: 7 * MINUTE };

export interface PaceInput {
  activity: Activity;
  /** Hour of the day where the player lives. */
  hour: number;
  /** Rounds that people who heard something are waiting for. */
  waiting: number;
  spentUsd: number;
  shareUsd: number;
  beatUsd: number;
  /** Of the real day: that is what the budget is for. */
  msLeftToday: Ms;
  /** How many times as fast as real time the world runs. */
  speed?: number;
  hidden: boolean;
}

/** Time until the next round of decisions, or null when today's share is used up. */
export function paceOf(input: PaceInput): { everyMs: Ms; because: string } | null {
  const { activity, hour, waiting, spentUsd, shareUsd, beatUsd, msLeftToday, speed = 1, hidden } = input;
  const affordable = (shareUsd - spentUsd) / Math.max(beatUsd, 1e-6);
  if (affordable < 1) return null;
  const night = hour >= 1 && hour < 6;
  const wish = BASE[activity] * (night ? 1.6 : 1) * (hidden ? 2 : 1) * (waiting >= 4 ? 0.6 : 1);
  // Spread what is left over the rest of the day, so an expensive model makes a slower world and not a dead evening.
  const thrift = (Math.max(0, msLeftToday) / affordable) * speed;
  return {
    everyMs: Math.max(wish, thrift),
    because:
      thrift > wish
        ? 'the budget has to last until midnight'
        : waiting >= 4
          ? 'a lot is going on'
          : night
            ? 'it is night'
            : `activity is set to ${activity}`
  };
}

/** Rounds one absence may lead to: a month away fills a few pages, not a book. */
const MOST_MISSED = 24;
const LIVELY: Record<Activity, number> = { calm: 0.6, normal: 1, busy: 1.4 };

/** Rounds to catch up on after an absence: 8 for a day, 21 for a week. */
export const roundsFor = (gone: Ms, activity: Activity = 'normal', most = MOST_MISSED): number =>
  gone < 30 * MINUTE
    ? 0
    : Math.min(Math.max(1, Math.round(1.6 * LIVELY[activity] * Math.sqrt(gone / HOUR))), most, MOST_MISSED);

/** Moments spread over an absence. */
export const missedMoments = (from: Ms, to: Ms, count: number, random: Rng = chaos): Ms[] =>
  Array.from({ length: count }, (_, i) => from + ((i + random.float(0.15, 0.85)) / count) * (to - from));

/** Leaves out moments where they lie closest together, so that what stays is spread over all of the time. */
export function thinOut(moments: Ms[], most: number): Ms[] {
  const kept = [...moments].sort((a, b) => a - b);
  if (most < 2) return kept.slice(0, most);
  while (kept.length > most) {
    let tight = 1;
    for (let i = 2; i < kept.length - 1; i++)
      if (kept[i + 1] - kept[i - 1] < kept[tight + 1] - kept[tight - 1]) tight = i;
    kept.splice(tight, 1);
  }
  return kept;
}

/* ------------------------------------------------------ hours ----------------------------------------------------- */

/** 1 at their desk, close to 0 when nobody is there. */
export function presence(who: Org | 'person', at: Ms, zone?: string): number {
  if (who === 'person') {
    const { hour } = localTime(zone ?? 'UTC', at);
    return hour >= 8 && hour < 23 ? 1 : hour >= 7 || hour < 1 ? 0.4 : 0.05;
  }
  const { hour, weekday } = localTime(zoneOf(who), at);
  const state = who.sector === 'government' || who.sector === 'regulator';
  const always = who.sector === 'media' || who.sector === 'platform' || who.sector === 'ai';
  const idle = state ? 0.02 : always ? 0.3 : 0.1;
  if (weekday === 0 || weekday === 6) return idle;
  return hour >= 8.5 && hour < 18.5 ? 1 : hour >= 7 && hour < 21 ? 0.4 : idle;
}

/** Invented people live somewhere: the same place every time, usually near the player's own clock. */
export const homeOf = (actor: Actor): string => {
  const org = orgOf(actor);
  if (org) return zoneOfSeat(actor.id) ?? zoneOf(org);
  return getPlayer()?.home.timezone ?? 'UTC';
};

const presenceOf = (actor: Actor, at: Ms): number => {
  const org = orgOf(actor);
  if (org) return presence(org, at);
  if (actor.kind === 'org' || actor.kind === 'service')
    return presence({ domain: '', name: '', sector: 'software', country: 'US' }, at);
  return presence('person', at, homeOf(actor));
};

/** When somebody who hears of something now comes round to it: within the time given, and while they are up. */
export function noticeTime(actor: Actor, now: Ms, within: Ms, random: Rng = chaos): Ms {
  let at = now + Math.max(2 * MINUTE, within * random.float(0.05, 1) ** 1.5);
  for (let i = 0; i < 48 && !random.chance(presenceOf(actor, at)); i++) at += random.float(0.5, 1.5) * HOUR;
  return at;
}

/* ---------------------------------------------------- who may act -------------------------------------------------- */

const POLITICIAN =
  /\b(president|prime minister|vice president|senator|congress(man|woman|member)?|representative for|governor|mayor|minister|chancellor|secretary of|member of parliament|\bMP\b|candidate for)\b/i;

/** Real private people never act, and neither do politicians by name: offices do. */
export const hasWill = (actor: Actor | undefined): actor is Actor =>
  !!actor?.simulatable &&
  // Those who govern decide in src/modules/government, with limits of their own.
  !(actor.kind === 'public_figure' && officeOf(actor)) &&
  !(
    actor.kind === 'public_figure' &&
    POLITICIAN.test(`${actor.occupation ?? ''} ${actor.headline ?? ''} ${actor.bio ?? ''}`)
  );

/** How often an organisation of a kind does something worth mentioning by itself, relative to the others. */
const RESTLESS: Record<Sector, number> = {
  ai: 3,
  evaluator: 1.6,
  platform: 1.4,
  cloud: 1.5,
  chips: 1.3,
  software: 1,
  finance: 0.6,
  investor: 1,
  retail: 0.5,
  government: 0.9,
  regulator: 0.7,
  media: 0.4
};

/** Nobody is asked again before this has passed, unless something new reached them. */
const REST = 8 * HOUR;
/** All strangers together weigh as much as a few organisations, however many the world has met. */
const STRANGERS = 6;
/** Turns per actor within a day, whatever happens around them. */
const TURNS_PER_DAY = 3;

const rested = (id: Id, at: Ms): number => {
  const last = agency.get().lastTurn[id];
  if (last === undefined) return 1;
  const since = at - last;
  return since < REST ? 0 : 1 - Math.exp(-(since - REST) / (2 * DAY));
};

const busyToday = (id: Id, at: Ms): boolean =>
  agency.get().turns.filter((turn) => turn.actorId === id && Math.abs(at - turn.at) < DAY).length >=
  TURNS_PER_DAY;

/** What they have to do with the player: 1 nothing at all, more with every tie. */
function dealings(actor: Actor): number {
  const { familiarity, sentiment, notes } = actor.relation;
  return (
    1 +
    familiarity / 12 +
    Math.abs(sentiment) / 20 +
    Math.min(notes.length, 5) / 5 +
    (agreementsWith(actor.id).some(({ status, claim }) => status === 'signed' || claim?.status === 'open')
      ? 2
      : 0) +
    (holdingOf(actor.id) ? 2 : 0)
  );
}

export interface Candidate {
  key: string;
  weight: number;
  /** Organisations become actors only when their turn comes. */
  actor: () => Actor;
}

/** Everybody who could do something of their own accord right now, and how likely each is to be the one. */
export function candidates(at: Ms): Candidate[] {
  const talked = headlines
    .get()
    .items.filter((h) => at - h.at < 2 * DAY)
    .map((h) => `${h.title} ${h.facts}`)
    .join('\n');
  const known = Object.values(actors.get().byId);
  const met = new Map<string, Actor>();
  for (const actor of known) {
    const org = actor.kind === 'org' ? orgOf(actor) : undefined;
    if (org && !met.has(org.domain)) met.set(org.domain, actor);
  }
  const listed = ORGS.map((org): Candidate => {
    const actor = met.get(org.domain);
    const free = !actor || (hasWill(actor) && !controls(actor.id) && !busyToday(actor.id, at));
    return {
      key: actor?.id ?? `org:${org.domain}`,
      weight: free
        ? RESTLESS[org.sector] *
          presence(org, at) *
          rested(actor?.id ?? `org:${org.domain}`, at) *
          (actor ? dealings(actor) : 1) *
          (talked.includes(org.name) ? 1.8 : 1)
        : 0,
      actor: () => orgActor(org)
    };
  });
  const directory = new Set([...met.values()].map(({ id }) => id));
  const staff = new Set(activeEmployees().map(({ actorId }) => actorId));
  const others = known.filter(
    (actor) => !directory.has(actor.id) && hasWill(actor) && !controls(actor.id) && !busyToday(actor.id, at)
  );
  const isNear = ({ id, relation }: Actor): boolean =>
    staff.has(id) || relation.familiarity >= 3 || relation.notes.length > 0;
  // Someone who has nothing to do with the player has a life too, but the world only follows a few of them.
  const crowd = Math.min(0.1, STRANGERS / Math.max(1, others.filter((actor) => !isNear(actor)).length));
  const people = others.map((actor): Candidate => {
    const base = isNear(actor) ? 1.2 : crowd;
    return {
      key: actor.id,
      weight:
        base *
        (0.4 + actor.traits.activity) *
        presenceOf(actor, at) *
        rested(actor.id, at) *
        dealings(actor) *
        (staff.has(actor.id) ? 1.5 : 1),
      actor: () => actor
    };
  });
  return [...listed, ...people].filter(({ weight }) => weight > 0);
}

export function pickSome(from: Candidate[], count: number, random: Rng = chaos): Actor[] {
  const pool = [...from];
  const out: Actor[] = [];
  while (out.length < count && pool.length) {
    const next = random.weighted(pool.map((item) => ({ item, weight: item.weight })));
    pool.splice(pool.indexOf(next), 1);
    const actor = next.actor();
    if (hasWill(actor)) out.push(actor);
  }
  return out;
}

/* ------------------------------------------------------- stirs ---------------------------------------------------- */

const MOST_WAITING = 80;
/** News nobody got round to is no news any more. What weighs on somebody does not go away with a few skipped days. */
const STALE = 5 * DAY;

/** Tells somebody what happened. They will think about it when they get to it. */
export function stir(
  {
    actorIds,
    about,
    within = 6 * HOUR,
    because,
    pressing
  }: { actorIds: Id[]; about: string; within?: Ms; because?: Id; pressing?: boolean },
  random: Rng = chaos
): void {
  const text = about.trim().replace(/\s+/g, ' ').slice(0, 700);
  const now = clock.now();
  if (!text) return;
  for (const actorId of new Set(actorIds)) {
    const actor = getActor(actorId);
    if (!hasWill(actor)) continue;
    const { stirs } = agency.get();
    const waiting = stirs.find((s) => s.actorId === actorId);
    if (waiting?.about.some((known) => overlap(known, text) > 0.8)) continue;
    const noticeAt = noticeTime(actor, now, within, random);
    agency.set((s) => {
      const mine = s.stirs.find((x) => x.actorId === actorId);
      if (mine) {
        mine.about = [...mine.about, text].slice(-4);
        // Never before it happened: somebody whose turn is overdue would act on something still to come.
        mine.noticeAt = Math.max(now, Math.min(mine.noticeAt, noticeAt));
        mine.because ??= because;
        if (pressing) mine.pressing = true;
        return;
      }
      s.stirs.push({
        actorId,
        about: [text],
        noticeAt,
        ...(because && { because }),
        ...(pressing && { pressing })
      });
      if (s.stirs.length > MOST_WAITING) s.stirs.splice(0, s.stirs.length - MOST_WAITING);
    });
  }
}

/** Nobody acts any more on what never happened. */
export const unhear = (isAboutIt: (heard: string) => boolean): void =>
  agency.set((s) => {
    for (const one of s.stirs) one.about = one.about.filter((text) => !isAboutIt(text));
    s.stirs = s.stirs.filter(({ about }) => about.length);
  });

/** What everybody talks about is not put off for something older: this long it goes first. */
const HOT = 8 * HOUR;
const HOT_FROM = 0.3;
const heat = ({ because, noticeAt }: Stir, at: Ms): number => {
  const event =
    because && at - noticeAt < HOT ? headlines.get().items.find(({ id }) => id === because) : undefined;
  return event && event.importance >= HOT_FROM ? event.importance : 0;
};

/** Who has come round to what they heard: the big news of the hour first, then who has waited longest. Forgets what went stale. */
export function dueStirs(at: Ms, count: number): Stir[] {
  const stale = ({ noticeAt, pressing }: Stir): boolean => at - noticeAt > (pressing ? 6 * STALE : STALE);
  if (agency.get().stirs.some(stale)) agency.set((s) => void (s.stirs = s.stirs.filter((x) => !stale(x))));
  return agency
    .get()
    .stirs.filter((s) => s.noticeAt <= at && hasWill(getActor(s.actorId)) && !busyToday(s.actorId, at))
    .sort(
      (a, b) =>
        Number(!!b.pressing) - Number(!!a.pressing) || heat(b, at) - heat(a, at) || a.noticeAt - b.noticeAt
    )
    .slice(0, count);
}

/** When the first of them comes round to news as big as that, if it is by then. */
export const firstHeat = (by: Ms): Ms | undefined =>
  agency
    .get()
    .stirs.filter(
      (s) =>
        s.noticeAt <= by &&
        by - s.noticeAt < STALE &&
        heat(s, s.noticeAt) > 0 &&
        hasWill(getActor(s.actorId)) &&
        !busyToday(s.actorId, by)
    )
    .sort((a, b) => a.noticeAt - b.noticeAt)[0]?.noticeAt;

export const waitingFor = (at: Ms): number => agency.get().stirs.filter((s) => s.noticeAt <= at).length;

export function tookTurn(ids: Id[], at: Ms): void {
  agency.set((s) => {
    s.stirs = s.stirs.filter(({ actorId }) => !ids.includes(actorId));
    for (const id of ids) {
      s.lastTurn[id] = Math.max(at, s.lastTurn[id] ?? 0);
      s.turns.push({ actorId: id, at });
    }
  });
}

/* ------------------------------------------------------- ties ----------------------------------------------------- */

/** Changes how one party stands with another and remembers why. */
export function shiftTie(a: Id, b: Id, change: number, why: string, at: Ms = clock.now()): void {
  if (a === b || !why.trim()) return;
  agency.set((s) => {
    const tie = s.ties.find((t) => t.a === a && t.b === b);
    const text = why.trim().slice(0, 200);
    if (tie) {
      tie.mood = clamp(tie.mood + change, -100, 100);
      tie.why = text;
      tie.at = at;
    } else s.ties.push({ a, b, mood: clamp(change, -100, 100), why: text, at });
  });
}

/** Strongest feelings first. */
export const tiesOf = (id: Id): { other: Actor; mood: number; why: string }[] =>
  agency
    .get()
    .ties.filter((t) => t.a === id)
    .sort((x, y) => Math.abs(y.mood) - Math.abs(x.mood))
    .flatMap((t) => {
      const other = getActor(t.b);
      return other ? [{ other, mood: t.mood, why: t.why }] : [];
    });
