import { z } from 'zod';
import { brain, brainAvailable, BrainError, usage } from '@/brain';
import { bus } from '@/kernel/bus';
import { chaos, clamp } from '@/kernel/rng';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { enact, OWN_IDEA, perform, whoIsCalled } from '@/world/deeds';
import { controls } from '@/world/holdings';
import { recall } from '@/world/journal';
import { localTime } from '@/world/orgs';
import { powersOf } from '@/world/powers';
import { getPlayer, playerName } from '@/world/player';
import { settings } from '@/world/settings';
import {
  candidates,
  dueStirs,
  hasWill,
  homeOf,
  missedMoments,
  paceOf,
  pickSome,
  shiftTie,
  stir,
  tiesOf,
  tookTurn,
  waitingFor
} from './attention';
import { unanswered } from './contact';
import { dossier } from './dossier';
import { agency, agencyLog, logDeed } from './state';
import { sayLater } from './voice';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { WorldPace } from '@/contracts/agency';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';
import type { LoggedBeat, LoggedDeed } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A round of decisions that fell into an absence. */
    'agency.beat': { at: Ms };
    'agency.act': { deedId: Id; actorId: Id; powerId: string; args: AbilityArgs; because: string };
    /** Something they meant to come back to. */
    'agency.intend': { actorId: Id; about: string };
  }
}

/* ------------------------------------------------------ budget ---------------------------------------------------- */

/** Part of the daily Claude budget the world may spend on living by itself. */
const SHARE = 0.35;
const FIRST_GUESS_USD = 0.002;

export function spentTodayUsd(): number {
  const day = usage.get().days[new Date().toLocaleDateString('en-CA')];
  return Object.entries(day?.byTask ?? {})
    .filter(([task]) => task.startsWith('agency.'))
    .reduce((sum, [, { usd }]) => sum + usd, 0);
}

export const shareUsd = (): number => settings.get().dailyBudgetUsd * SHARE;

const msLeftToday = (): Ms => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
};

const currentPace = (now: Ms): ReturnType<typeof paceOf> =>
  paceOf({
    activity: settings.get().activity,
    hour: localTime(getPlayer()?.home.timezone ?? 'UTC', now).hour,
    waiting: waitingFor(now),
    spentUsd: spentTodayUsd(),
    shareUsd: shareUsd(),
    beatUsd: agency.get().beatUsd || FIRST_GUESS_USD,
    msLeftToday: msLeftToday(),
    hidden: typeof document !== 'undefined' && document.visibilityState === 'hidden'
  });

export function worldPace(): WorldPace {
  const now = clock.now();
  const { nextBeatAt, bills } = agency.get();
  const pace = brainAvailable('ambient') ? currentPace(now) : null;
  const recent = bills.filter(({ at }) => now - at < 6 * HOUR);
  const span = Math.max(HOUR, now - (recent[0]?.at ?? now));
  return {
    nextAt: pace ? Math.max(now, nextBeatAt) : null,
    everyMs: pace?.everyMs ?? 0,
    because: pace?.because ?? 'there is no key or no budget left for today',
    waiting: agency.get().stirs.length,
    spentUsd: spentTodayUsd(),
    shareUsd: shareUsd(),
    usdPerHour: (recent.reduce((sum, { usd }) => sum + usd, 0) / span) * HOUR
  };
}

/* ----------------------------------------------------- deciding --------------------------------------------------- */

const SYSTEM = `You are the free will of several people and organisations at one moment. Nobody asked them anything. They live their own day, and some have just heard something. For each of them decide, as them, whether they do anything at all now.
Doing nothing is the usual answer: leave them out of turns. In a typical round one or two of them act, often nobody.
What makes someone act: what they heard, what they know and remember, a grudge or a debt, a plan, money, fear, ambition, boredom, a rival's move, a date in their calendar. Organisations mostly follow their own business, which has nothing to do with the player: they ship, delay, raise and cut prices, hire, open and close things, apologise badly, change terms, court a partner, copy a rival, drop a product. Governments and authorities act on AI, computing, energy, trade, tax, data protection, competition and visas: they consult, propose, publish rules, subsidise, license, ask questions, set hearings and write letters, always as an office, never through a named politician, and never about elections, parties or wars.
- Everybody knows only what stands in their own block and in <world>. If they could not have heard of something, they do not act on it, hint at it or mention it.
- It has to fit what they really are, what they can really afford and what they really did lately. Real posts and news are the past: go on from there, never announce the same thing again and never contradict it. Give new things concrete, modest, believable details.
- Someone who feels cheated, ignored or threatened does not write a polite mail. They stall, lowball, play the player against a competitor, hire people away, warn others, leak, complain to an authority, or say nothing and wait until it hurts. Every blow needs a cause in their block. Someone who is content has other things to do.
- The player is one person among billions. Contact them only for a reason of their own, and not again while an earlier message is unanswered, unless it is worth it to them.
- Real people who are named in the news are only news: nobody makes them say or do anything, and private lives are nobody's business.
- Nobody in this round knows what the others in this round decide.
does: the id of a listed power they have. own_idea is for everything else and usually the better choice when nothing listed fits exactly.
text and amount: as the power asks. Finished words and exact names, no placeholders.
hours: when they really do it, 0 to 72.
because: the reason in a few words.
others: only when this changes how they stand with another person or organisation, the player excluded. change is -20 to 20.
remembers: something about the player they will keep in mind from now on, one short sentence, or null. feeling is how that shifts what they feel about the player, -15 to 15.
comesBack: something they decided to wait for or return to, with the days until then, or null.`;

const Turn = (refs: string[], powers: string[]) =>
  z.object({
    turns: z
      .array(
        z.object({
          who: z.enum(refs as [string, ...string[]]),
          deeds: z
            .array(
              z.object({
                does: z.enum(powers as [string, ...string[]]),
                text: z.string().nullable(),
                amount: z.number().nullable(),
                hours: z.number().describe('0 to 72'),
                because: z.string()
              })
            )
            .describe('0 to 2 deeds'),
          others: z
            .array(z.object({ name: z.string(), change: z.number(), why: z.string() }))
            .describe('usually empty'),
          remembers: z.string().nullable(),
          feeling: z.number().describe('-15 to 15'),
          comesBack: z.object({ days: z.number(), what: z.string() }).nullable()
        })
      )
      .describe('only those who do or decide something; often empty')
  });

interface Seat {
  ref: string;
  actor: Actor;
  heard: string[];
  knew: string[];
  could: string[];
}

const feeling = (mood: number): string =>
  mood <= -50 ? 'hates' : mood < -10 ? 'is at odds with' : mood > 50 ? 'relies on' : 'gets on with';

async function seat(actor: Actor, heard: string[], index: number, at: Ms): Promise<Seat & { block: string }> {
  const ref = `p${index + 1}`;
  const facts = await dossier(actor.id);
  const knew = recall({ actorId: actor.id, about: heard.join(' '), limit: heard.length ? 8 : 5 });
  const powers = powersOf(actor, 'alone');
  const silence = unanswered(actor);
  const ties = tiesOf(actor.id).slice(0, 4);
  const block = [
    `<${ref}>`,
    actorCard(actor),
    `Local time: ${localTime(homeOf(actor), at).text}`,
    facts,
    ties.length > 0 &&
      `Others:\n${ties.map(({ other, mood, why }) => `- ${feeling(mood)} ${other.name}: ${why}`).join('\n')}`,
    knew.length > 0 && `Knows:\n${knew.join('\n')}`,
    silence !== null &&
      `Wrote to the player ${silence < 48 ? `${Math.round(silence)} hours` : `${Math.round(silence / 24)} days`} ago; no answer yet.`,
    controls(actor.id) && `${playerName()} owns and runs it; this is what its people do between orders.`,
    heard.length > 0 && `JUST HEARD:\n${heard.map((line) => `- ${line}`).join('\n')}`,
    `Can: ${powers.map(({ id }) => id).join(', ')}`,
    `</${ref}>`
  ]
    .filter(Boolean)
    .join('\n');
  return { ref, actor, heard, knew, could: powers.map(({ id }) => id), block };
}

/** Descriptions once for everybody who shares them; what differs from person to person is said per person. */
function powerList(seats: Seat[]): string {
  const said = new Map<string, Map<string, string[]>>();
  for (const { ref, actor } of seats)
    for (const { id, what } of powersOf(actor, 'alone')) {
      const variants = said.get(id) ?? new Map<string, string[]>();
      variants.set(what, [...(variants.get(what) ?? []), ref]);
      said.set(id, variants);
    }
  return [...said]
    .flatMap(([id, variants]) =>
      [...variants].map(([what, refs]) =>
        variants.size > 1 ? `${id} (${refs.join(', ')}): ${what}` : `${id}: ${what}`
      )
    )
    .join('\n');
}

const ROUND = 5;
/** Who heard something goes first, but the rest of the world never stands still for the player. */
const HEARD = 3;

/** One round: several minds, one call. Returns false when nobody could be asked. */
async function round(at: Ms, why: string, random: Rng): Promise<boolean> {
  const stirred = dueStirs(at, HEARD);
  const ids = new Set(stirred.map(({ actorId }) => actorId));
  const cast = [
    ...stirred.map(({ actorId, about }) => ({ actor: getActor(actorId) as Actor, heard: about })),
    ...pickSome(
      candidates(at).filter(({ key }) => !ids.has(key)),
      ROUND - stirred.length,
      random
    ).map((actor) => ({ actor, heard: [] as string[] }))
  ].filter(({ actor }) => hasWill(actor));
  if (!cast.length) return false;

  const seats = await Promise.all(cast.map(({ actor, heard }, i) => seat(actor, heard, i, at)));
  const powerIds = [...new Set(seats.flatMap(({ could }) => could))];
  const before = spentTodayUsd();
  const { turns } = await brain.json({
    task: 'agency.beat',
    lane: 'ambient',
    system: SYSTEM,
    prompt: [
      worldBrief(),
      `Moment: ${new Date(at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: getPlayer()?.home.timezone })}`,
      `<powers>\n${powerList(seats)}\n</powers>`,
      ...seats.map(({ block }) => block)
    ].join('\n'),
    schema: Turn(
      seats.map(({ ref }) => ref),
      powerIds
    )
  });
  const usd = Math.max(0, spentTodayUsd() - before);

  tookTurn(
    seats.map(({ actor }) => actor.id),
    at
  );
  agency.set((s) => {
    if (usd > 0) s.beatUsd = s.beatUsd ? s.beatUsd * 0.8 + usd * 0.2 : usd;
    s.bills = [...s.bills, { at: clock.now(), usd }].slice(-60);
  });

  const log: LoggedBeat = {
    id: newId('beat'),
    at,
    why,
    usd,
    cast: seats.map(({ actor, heard, knew, could }) => ({
      actorId: actor.id,
      name: actor.name,
      heard,
      knew,
      could
    })),
    deeds: []
  };
  const answered = new Set<string>();
  for (const turn of turns) {
    const who = seats.find(({ ref }) => ref === turn.who);
    if (!who || answered.has(turn.who)) continue;
    answered.add(turn.who);
    const { actor, could } = who;
    if (turn.remembers?.trim()) {
      noteAbout(actor.id, turn.remembers.trim().slice(0, 240), clamp(turn.feeling, -15, 15), 0);
      const seen = log.cast.find(({ actorId }) => actorId === actor.id);
      if (seen) seen.remembers = turn.remembers.trim();
    }
    for (const { name, change, why: reason } of turn.others.slice(0, 2)) {
      const other = whoIsCalled(name);
      if (other) shiftTie(actor.id, other.id, clamp(change, -20, 20), reason, at);
    }
    if (turn.comesBack?.what.trim())
      schedule(
        'agency.intend',
        { actorId: actor.id, about: `You meant to come back to this: ${turn.comesBack.what.trim()}` },
        { at: at + clamp(turn.comesBack.days, 0.2, 90) * DAY, key: `agency:intend:${actor.id}` }
      );
    for (const { does, text, amount, hours, because } of turn.deeds.slice(0, 2)) {
      if (!could.includes(does)) continue;
      const args: AbilityArgs = {
        ...(amount !== null && Number.isFinite(amount) && { amount }),
        ...(text?.trim() && { text: text.trim() })
      };
      const deed: LoggedDeed = {
        id: newId('deed'),
        actorId: actor.id,
        powerId: does,
        ...args,
        because: because.trim().slice(0, 200),
        // Never two things in the same second: the world is not a queue being emptied.
        at: at + clamp(hours, 0, 72) * HOUR + random.float(0.2, 9) * MINUTE,
        status: 'waiting'
      };
      log.deeds.push(deed);
      schedule(
        'agency.act',
        { deedId: deed.id, actorId: actor.id, powerId: does, args, because: deed.because },
        { at: deed.at, key: `agency:${deed.id}` }
      );
    }
  }
  agencyLog.set((s) => void (s.beats = [log, ...s.beats].slice(0, 60)));
  return true;
}

/** One at a time and in order, so a later moment knows what an earlier one led to. */
let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(work: () => Promise<T>): Promise<T> => {
  const next = line.then(work, work);
  line = next.catch(() => undefined);
  return next;
};
/** Resolves when nobody is deciding or doing anything at the moment. */
export const settled = (): Promise<unknown> => line;

export const runBeat = (at: Ms = clock.now(), why = 'its turn', random: Rng = chaos): Promise<boolean> =>
  inLine(async () => {
    if (!brainAvailable('ambient') || !currentPace(clock.now())) return false;
    try {
      return await round(at, why, random);
    } catch (error) {
      if (error instanceof BrainError) return false;
      throw error;
    }
  });

let deciding = false;

/** Called every half minute by the world loop. */
export async function beatTick(now: Ms): Promise<void> {
  if (deciding || !getPlayer()?.setupComplete) return;
  const { nextBeatAt } = agency.get();
  const pace = currentPace(now);
  if (!pace || !brainAvailable('ambient')) return;
  // A new world, or a clock that jumped: start quietly instead of all at once.
  if (!nextBeatAt || nextBeatAt - now > 2 * pace.everyMs + HOUR)
    return agency.set((s) => void (s.nextBeatAt = now + chaos.float(0.2, 0.5) * pace.everyMs));
  if (now < nextBeatAt) return;
  agency.set((s) => void (s.nextBeatAt = now + chaos.float(0.75, 1.3) * pace.everyMs));
  deciding = true;
  try {
    await runBeat(now, pace.because);
  } finally {
    deciding = false;
  }
}

/** The world was closed: a few rounds take place at moments in between, and what comes of them carries those times. */
export function missed(from: Ms, to: Ms): void {
  if (!getPlayer()?.setupComplete) return;
  missedMoments(from, to).forEach((at, i) =>
    schedule('agency.beat', { at }, { at, key: `agency:missed:${from}:${i}` })
  );
  agency.set((s) => void (s.nextBeatAt = to + chaos.float(0.1, 0.4) * HOUR));
}

/* ------------------------------------------------------- doing ---------------------------------------------------- */

/** What was put off longer than this has been overtaken by events. */
const TOO_LATE = 3 * DAY;

async function carryOut(
  payload: { deedId: Id; actorId: Id; powerId: string; args: AbilityArgs; because: string },
  at: Ms
): Promise<void> {
  const { deedId, actorId, powerId, args, because } = payload;
  if (powerId === OWN_IDEA) {
    const outcome = await enact(actorId, args.text ?? '', { because, lane: 'ambient', at });
    if (!outcome) return logDeed(deedId, { status: 'dropped', outcome: 'Nothing new came of it.' });
    logDeed(deedId, { status: outcome.happened ? 'done' : 'failed', outcome: outcome.text });
    if (outcome.happened && outcome.public)
      sayLater({ actorId, did: outcome.text, because, importance: outcome.importance ?? 0.2, at });
    return;
  }
  const result = await perform(actorId, powerId, args, at);
  if ('refused' in result) return logDeed(deedId, { status: 'dropped', outcome: result.refused });
  logDeed(deedId, { status: 'done', outcome: result.done || undefined });
  if (result.done && result.public && !result.announces)
    sayLater({ actorId, did: result.done, because, importance: 0.25, at });
}

export const startBeats = (): Unsubscribe[] => [
  bus.on('world.skipping', ({ from, to }) => missed(from, to)),
  bus.on('world.skipped', ({ at }) => {
    for (const task of pendingTasks('agency.beat')) if (task.at > at) cancelTask(task.id);
    // Stopped on the way: the world does not hold its breath until the day that was meant.
    agency.set((s) => void (s.nextBeatAt = Math.min(s.nextBeatAt, at + chaos.float(0.1, 0.4) * HOUR)));
  }),
  onTask('agency.beat', async ({ at }) => void (await runBeat(at, 'while the world was closed'))),
  onTask('agency.act', (payload, task) =>
    inLine(async () => {
      const age = waitedFor(task);
      if (age > TOO_LATE && payload.powerId === OWN_IDEA)
        return logDeed(payload.deedId, { status: 'dropped', outcome: 'It was too late for that.' });
      if (payload.powerId === OWN_IDEA && !brainAvailable('ambient')) return { retryIn: 30 * MINUTE };
      try {
        await carryOut(payload, task.at);
      } catch (error) {
        if (error instanceof BrainError && error.problem !== 'refused') return { retryIn: 30 * MINUTE };
        logDeed(payload.deedId, { status: 'dropped', outcome: 'It came to nothing.' });
        if (!(error instanceof BrainError)) throw error;
      }
    })
  ),
  onTask('agency.intend', ({ actorId, about }) => stir({ actorIds: [actorId], about, within: 4 * HOUR }))
];
