import { z } from 'zod';
import { brain, brainAvailable, BrainError, usage } from '@/brain';
import { bus } from '@/kernel/bus';
import { chaos, clamp } from '@/kernel/rng';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { activeEmployees } from '@/world/company';
import { fileOf } from '@/world/account-desk/files';
import { customerFile } from '@/world/desks';
import { inHomeTime, worldBrief } from '@/world/brief';
import { led, paced } from '@/world/buzz';
import { enact, isAboutPlayer, OWN_IDEA, perform, whoIsCalled } from '@/world/deeds';
import { movedBy } from '@/world/headlines';
import { controls, standing } from '@/world/holdings';
import { recall } from '@/world/journal';
import { localTime, orgOf } from '@/world/orgs';
import { powersOf } from '@/world/powers';
import { getPlayer } from '@/world/player';
import { secrets, settings } from '@/world/settings';
import {
  candidates,
  dueStirs,
  firstHeat,
  hasWill,
  homeOf,
  missedMoments,
  paceOf,
  pickSome,
  roundsFor,
  shiftTie,
  stir,
  thinOut,
  tiesOf,
  tookTurn,
  waitingFor
} from './attention';
import { isAnswering, unanswered } from './contact';
import { dossier } from './dossier';
import { fateOf, FUNNY } from './fate';
import { agency, agencyLog, logDeed } from './state';
import { newsOf } from './today';
import { sayLater } from './voice';
import type { AbilityArgs, Actor } from '@/contracts/actors';
import type { WorldPace } from '@/contracts/agency';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';
import type { Power } from '@/world/powers';
import type { LoggedBeat, LoggedDeed } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** A round of decisions that fell into an absence, and the ones after it. */
    'agency.beat': Record<string, never>;
    'agency.act': {
      deedId: Id;
      actorId: Id;
      powerId: string;
      args: AbilityArgs;
      because: string;
      /** The headline they had heard, if it was one. */
      cause?: Id;
      /** When they decided, by the real clock: a skipped week is long for the world and short for the deed. */
      askedAt?: Ms;
    };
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
    speed: Math.max(1, clock.speed()),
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
    because:
      pace?.because ??
      (secrets.get().anthropicKey
        ? 'their share of today\u2019s budget is used up'
        : 'no Claude key is connected'),
    waiting: agency.get().stirs.length,
    spentUsd: spentTodayUsd(),
    shareUsd: shareUsd(),
    usdPerHour: (recent.reduce((sum, { usd }) => sum + usd, 0) / span) * HOUR
  };
}

/* ----------------------------------------------------- deciding --------------------------------------------------- */

const SYSTEM = `You live the lives of several people, companies and offices of one world, each for one moment. Nobody asked them anything: this is what happens to them, and what they do about it, by themselves. Each knows what stands in their own block, in <world> and in <news>, and nothing else.

lives: something came to a head for them today, and they acted. "Today it is about" says from which side it came; what it is grows out of who they are, what they were busy with before and what they really did lately. What they were busy with is further along by now, stuck, finished or dropped. What was for a certain day is settled once that day has passed, with the player or without: the baker who never got an answer about Christmas Eve sold the bread to others, and on the 28th he has something else on his mind.
happens: what it is, one sentence as concrete as a line in a diary: which thing, with whom, how much.
Then what they do about it: a decision others will notice today or in the next days, not a preparation, a review or a meeting about it. A shopkeeper raises the price of ice and hangs a rude sign on the door. A company cuts a price, slips a date and says so late, goes after the customers of a rival, buys somebody small, closes something nobody used, turns an offer down. A lab publishes a comparison that makes another lab look bad. An authority fines, refuses, licenses, summons, funds or opens an inquiry about computing, energy, trade, tax, data, competition, roads and permits, always as an office; politicians by name, elections, parties and wars are not among it. Small things count as much as big ones, and hardly any of it has to do with the player, one person among billions.

heard: they have just heard something. Whether they do anything about it is up to them; many shrug.

They are not nice by profession. Who feels cheated, ignored or threatened stalls, lowballs, plays one against the other, hires people away, warns others, leaks, complains to an authority, or says nothing and waits until it hurts; there is always something in their block that made them do it. Who is content has other things to do than to say so.
What they really posted and what was really in the news has happened: they go on from there and neither repeat nor contradict it. What is new is of a size they can afford. Real people in the news stay news: nobody puts words or acts in their mouths. While a message to the player is unanswered, they do not send another unless it is worth it to them. None of them knows what the others decide in this round.

does: the id of a power they have. What a power does to the player is about the player and nobody else in their life, and rests on what stands in their block about the two of them: only a crook claims a debt, a job or a promise that is not there. own_idea is for everything that is not listed, and most of life is not.
text and amount: as the power asks; finished words, real names, no placeholders.
hours: when they do it, 0 to 72.
others: when somebody else, not the player, has gained or lost with them by this. change is -20 to 20.
comesBack: what they put off or wait for, with the days until then, or null.
remembers: what they will keep in mind about the player from now on, one short sentence, or null. feeling: how that shifts what they feel about the player, -15 to 15.`;

const one = (refs: string[]) => z.enum(refs as [string, ...string[]]);

type Deed = { does: string; text: string | null; amount: number | null; hours: number; because: string };
interface Turn {
  who: string;
  happens?: string;
  deeds: Deed[];
  others: { name: string; change: number; why: string }[];
  comesBack: { days: number; what: string } | null;
  remembers?: string | null;
  feeling?: number;
}
interface Answer {
  lives?: (Omit<Turn, 'deeds'> & Deed)[];
  heard?: Turn[];
}

function Round(lives: string[], heard: string[], powers: string[]): z.ZodType<Answer> {
  const deed = {
    does: one(powers),
    text: z.string().nullable(),
    amount: z.number().nullable(),
    hours: z.number().describe('0 to 72'),
    because: z.string().describe('a few words')
  };
  const after = {
    others: z.array(z.object({ name: z.string(), change: z.number(), why: z.string() })).describe('0 to 2'),
    comesBack: z.object({ days: z.number(), what: z.string() }).nullable()
  };
  const own = z.object({
    lives: z
      .array(z.object({ who: one(lives), happens: z.string().describe('under 30 words'), ...deed, ...after }))
      .describe(`one for each of ${lives.join(', ')}`)
  });
  const told = z.object({
    heard: z
      .array(
        z.object({
          who: one(heard),
          deeds: z.array(z.object(deed)).describe('0 to 2'),
          ...after,
          remembers: z.string().nullable(),
          feeling: z.number().describe('-15 to 15')
        })
      )
      .describe(`one for each of ${heard.join(', ')}`)
  });
  return !heard.length ? own : !lives.length ? told : own.extend(told.shape);
}

interface Invited {
  actor: Actor;
  heard: string[];
  because?: Id;
  /** Where the day comes from, for those who did not hear anything. */
  fate?: string;
}

interface Seat extends Invited {
  ref: string;
  knew: string[];
  powers: Power[];
}

/** Whether somebody has a reason to turn to the player at all: they have met, or what they heard is about them. */
const knowsOfPlayer = (actor: Actor, heard: string[]): boolean =>
  actor.relation.familiarity >= 3 || actor.relation.notes.length > 0 || heard.some(isAboutPlayer);

const feeling = (mood: number): string =>
  mood <= -50 ? 'hates' : mood < -10 ? 'is at odds with' : mood > 50 ? 'relies on' : 'gets on with';

async function seat(
  { actor, heard, because, fate }: Invited,
  index: number,
  at: Ms
): Promise<Seat & { block: string }> {
  const ref = `p${index + 1}`;
  const facts = await dossier(actor.id);
  const file = customerFile(actor);
  const knew = recall({ actorId: actor.id, about: heard.join(' '), limit: heard.length ? 8 : 5, at });
  const met = knowsOfPlayer(actor, [...heard, ...knew]);
  const powers = powersOf(actor, 'alone').filter(
    ({ id, toPlayer }) =>
      (!toPlayer || met) &&
      // A house that has something on its hands does something about it. What it says about that comes afterwards.
      !(id === 'post_on_x' && actor.kind === 'org' && fate && fate !== FUNNY)
  );
  const busy = agency.get().busy[actor.id];
  const silence = unanswered(actor);
  const ties = tiesOf(actor.id).slice(0, 4);
  const post = activeEmployees().find(({ actorId }) => actorId === actor.id);
  const work = post && clock.now() - at < DAY ? tryService('workforce')?.mindOf(post.id) : '';
  const block = [
    `<${ref}>`,
    actorCard(actor),
    `Local time: ${localTime(homeOf(actor), at).text}`,
    facts,
    work && `As staff of the player's company, ${work}`,
    file && `The player in its own system:\n${file}`,
    busy && `Busy with (${inHomeTime(busy.at, { month: 'short', day: 'numeric' })}): ${busy.text}`,
    ties.length > 0 &&
      `Others:\n${ties.map(({ other, mood, why }) => `- ${feeling(mood)} ${other.name}: ${why}`).join('\n')}`,
    knew.length > 0 && `Knows:\n${knew.join('\n')}`,
    silence !== null &&
      `The last message between them and the player is their own, ${silence < 48 ? `${Math.round(silence)} hours` : `${Math.round(silence / 24)} days`} old. Whether it asked for anything, the lines above say.`,
    isAnswering(actor) && 'Has the player\u2019s last mail and answers it in its own time.',
    controls(actor.id) && `${standing(actor.id)} This is what its people do between orders.`,
    heard.length > 0 && `JUST HEARD:\n${heard.map((line) => `- ${line}`).join('\n')}`,
    fate && `Today it is about: ${fate}`,
    `Can: ${powers.map(({ id }) => id).join(', ')}`,
    `</${ref}>`
  ]
    .filter(Boolean)
    .join('\n');
  return { ref, actor, heard, because, fate, knew, powers, block };
}

/** Descriptions once for everybody who shares them; what differs from person to person is said per person. */
function powerList(seats: Seat[]): string {
  const said = new Map<string, Map<string, string[]>>();
  for (const { ref, powers } of seats)
    for (const { id, what } of powers) {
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

/** Who heard something goes first, but the rest of the world never stands still for the player. */
const HEARD = 3;
const OTHERS = 3;
const ROUND = 5;

/** One round: several minds, one call. Returns false when nobody could be asked. */
async function round(at: Ms, why: string, random: Rng): Promise<boolean> {
  const stirred = dueStirs(at, HEARD);
  const ids = new Set(stirred.map(({ actorId }) => actorId));
  const cast: Invited[] = [
    ...stirred.map(({ actorId, about, because }) => ({
      actor: getActor(actorId) as Actor,
      heard: about,
      because
    })),
    ...pickSome(
      candidates(at).filter(({ key }) => !ids.has(key)),
      Math.min(OTHERS, ROUND - stirred.length),
      random
    ).map((actor) => ({ actor, heard: [], fate: fateOf(actor, orgOf(actor)?.sector, random) }))
  ].filter(({ actor }) => hasWill(actor));
  if (!cast.length) return false;

  const [news, seats] = await Promise.all([
    newsOf(at),
    Promise.all(cast.map((invited, i) => seat(invited, i, at)))
  ]);
  const powerIds = [...new Set(seats.flatMap(({ powers }) => powers.map(({ id }) => id)))];
  const refsOf = (wanted: (who: Seat) => boolean): string[] => seats.filter(wanted).map(({ ref }) => ref);
  const before = spentTodayUsd();
  const answer = await brain.json({
    task: 'agency.beat',
    lane: 'ambient',
    system: SYSTEM,
    prompt: [
      worldBrief({ at }),
      news.length > 0 &&
        `<news>\nReally in the papers:\n${news.map((title) => `- ${title}`).join('\n')}\n</news>`,
      `<powers>\n${powerList(seats)}\n</powers>`,
      ...seats.map(({ block }) => block)
    ]
      .filter(Boolean)
      .join('\n'),
    schema: Round(
      refsOf(({ fate }) => !!fate),
      refsOf(({ fate }) => !fate),
      powerIds
    )
  });
  const turns: Turn[] = [
    ...(answer.lives ?? []).map((life) => ({ ...life, deeds: [life] })),
    ...(answer.heard ?? [])
  ];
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
    cast: seats.map(({ actor, heard, knew, powers }) => ({
      actorId: actor.id,
      name: actor.name,
      heard,
      knew,
      could: powers.map(({ id }) => id)
    })),
    deeds: []
  };
  const answered = new Set<string>();
  for (const turn of turns) {
    const who = seats.find(({ ref }) => ref === turn.who);
    if (!who || answered.has(turn.who)) continue;
    answered.add(turn.who);
    const { actor, powers } = who;
    const seen = log.cast.find(({ actorId }) => actorId === actor.id);
    if (turn.happens?.trim()) {
      const text = turn.happens.trim().slice(0, 240);
      agency.set((s) => void (s.busy[actor.id] = { text, at }));
      if (seen) seen.now = text;
    }
    if (turn.remembers?.trim()) {
      noteAbout(actor.id, turn.remembers.trim().slice(0, 240), clamp(turn.feeling ?? 0, -15, 15), 0, at);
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
      if (!powers.some(({ id }) => id === does)) continue;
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
        ...(who.because && { cause: who.because }),
        // Never two things in the same second: the world is not a queue being emptied.
        // What answers the news of the hour keeps to the pace the player has chosen, like every other answer.
        at:
          at +
          (who.because ? paced(clamp(hours, 0, 72) * HOUR) : clamp(hours, 0, 72) * HOUR) +
          random.float(0.2, 9) * MINUTE,
        status: 'waiting'
      };
      log.deeds.push(deed);
      schedule(
        'agency.act',
        {
          deedId: deed.id,
          actorId: actor.id,
          powerId: does,
          args,
          because: [turn.happens?.trim(), deed.because].filter(Boolean).join(' '),
          ...(who.because && { cause: who.because }),
          askedAt: Date.now()
        },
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
  const { caughtUpTo } = agency.get();
  // A device whose clock was put back does not stand still until it has caught up.
  const start = caughtUpTo > to ? from : Math.max(from, caughtUpTo);
  const { activity } = settings.get();
  const affordable = (shareUsd() - spentTodayUsd()) / (agency.get().beatUsd || FIRST_GUESS_USD);
  // Whoever comes back wants to play today as well.
  const most = Math.max(0, Math.floor(affordable / 8));
  const moments = missedMoments(start, to, roundsFor(to - start, activity, most));
  // Skipping an hour is no way around what everybody concerned has to say about something big.
  const heard = firstHeat(to);
  const hot = heard && Math.min(to, Math.max(start, heard) + MINUTE);
  if (
    hot &&
    affordable >= 1 &&
    ![...agency.get().missed, ...moments].some((at) => at >= hot && at - hot < HOUR)
  )
    moments.push(hot);
  agency.set((s) => {
    // A skipped week arrives in many short pieces, and is still one absence.
    const since = Math.min(start, s.missed[0] ?? start);
    s.missed = thinOut(
      [...s.missed, ...moments],
      Math.max(moments.length, roundsFor(to - since, activity, most))
    );
    s.caughtUpTo = to;
    const later = to + chaos.float(0.1, 0.4) * HOUR;
    // Somebody who skips ten minutes three times has not put off what was about to be decided.
    s.nextBeatAt = moments.length || !s.nextBeatAt ? later : Math.max(to, Math.min(s.nextBeatAt, later));
  });
  nextMissed();
}

/** One after the other: what a round leads to has happened before the next one begins. */
function nextMissed(): void {
  const [at] = agency.get().missed;
  if (at) schedule('agency.beat', {}, { at, key: 'agency:missed' });
}

/* ------------------------------------------------------- doing ---------------------------------------------------- */

/** What was put off longer than this has been overtaken by events. */
const TOO_LATE = 3 * DAY;

async function carryOut(
  payload: { deedId: Id; actorId: Id; powerId: string; args: AbilityArgs; because: string; cause?: Id },
  at: Ms
): Promise<void> {
  const { deedId, actorId, powerId, args, because, cause } = payload;
  if (powerId === OWN_IDEA) {
    const outcome = await movedBy(actorId, cause, () =>
      enact(actorId, args.text ?? '', { because, lane: 'ambient', at })
    );
    if (!outcome) return logDeed(deedId, { status: 'dropped', outcome: 'Nothing new came of it.' });
    logDeed(deedId, { status: outcome.happened ? 'done' : 'failed', outcome: outcome.text });
    // What nobody outside can know does not show up as something everybody can follow back.
    if (outcome.happened && outcome.public) led(cause, actorId, outcome.text, at);
    if (outcome.happened && outcome.public)
      sayLater({ actorId, did: outcome.text, because, importance: outcome.importance ?? 0.2, at });
    return;
  }
  const result = await movedBy(actorId, cause, () => perform(actorId, powerId, args, at));
  if ('refused' in result) return logDeed(deedId, { status: 'dropped', outcome: result.refused });
  logDeed(deedId, { status: 'done', outcome: result.done || undefined });
  if (result.public || isToPlayer(actorId, powerId))
    led(cause, actorId, result.done || (args.text ?? ''), at);
  if (result.done && result.public && !result.announces)
    sayLater({ actorId, did: result.done, because, importance: 0.25, at });
}

/** What an idea about a customer was meant for may be done by the time its turn comes. */
const settledSince = (actorId: Id, since: Ms): boolean =>
  !!fileOf(actorId)?.log.some(({ at, by }) => by === 'them' && at > since + MINUTE);

/** The player got it, so the player may know why. */
const isToPlayer = (actorId: Id, powerId: string): boolean => {
  const actor = getActor(actorId);
  return (
    !!actor &&
    powersOf(actor).some(({ id, toPlayer }) => id === powerId && (toPlayer || /_(player|owner)$/.test(id)))
  );
};

export const startBeats = (): Unsubscribe[] => [
  bus.on('world.caughtUp', nextMissed),
  onTask('agency.beat', async () => {
    const [at] = agency.get().missed;
    // While time is being skipped only a few get to think. The rest follows when it runs again.
    if (!at || (!clock.speed() && !brainAvailable('ambient'))) return;
    const skipping = !clock.speed();
    agency.set((s) => void s.missed.shift());
    const lived = await runBeat(at, 'while the world was closed');
    // Others were quicker with the few questions a skip may ask: this one is asked as soon as time runs again.
    if (!lived && skipping && currentPace(clock.now())) {
      agency.set((s) => void s.missed.unshift(at));
      if (!clock.speed()) return;
    }
    nextMissed();
  }),
  bus.on('world.skipping', ({ from, to }) => missed(from, to)),
  bus.on('world.skipped', ({ at }) => {
    // Stopped on the way: what was meant for later has not been missed, and the world does not hold its breath until then.
    for (const task of pendingTasks('agency.beat')) if (task.at > at) cancelTask(task.id);
    agency.set((s) => {
      s.missed = s.missed.filter((moment) => moment <= at);
      s.caughtUpTo = Math.min(s.caughtUpTo, at);
      s.nextBeatAt = Math.min(s.nextBeatAt, at + chaos.float(0.1, 0.4) * HOUR);
    });
  }),
  onTask('agency.act', (payload, task) =>
    inLine(async () => {
      const age = Math.min(waitedFor(task), Date.now() - (payload.askedAt ?? 0));
      if (age > TOO_LATE && payload.powerId === OWN_IDEA)
        return logDeed(payload.deedId, { status: 'dropped', outcome: 'It was too late for that.' });
      // A quote for a customer who has signed in the meantime would contradict the contract.
      if (
        payload.powerId === OWN_IDEA &&
        isAboutPlayer(`${payload.args.text ?? ''} ${payload.because}`) &&
        settledSince(payload.actorId, task.since ?? task.at)
      )
        return logDeed(payload.deedId, {
          status: 'dropped',
          outcome: 'Settled with the customer meanwhile.'
        });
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
