import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { withoutRole } from '@/world/player';
import {
  agentSpeaker,
  askForMicrophone,
  canSpeak,
  earState,
  heardOf,
  hush,
  inRoom,
  isAway,
  joinRoom,
  leaveRoom,
  openMicrophone,
  peopleIn,
  say,
  speakable,
  speakerOf,
  unlockVoices
} from '@/world/voice';
import {
  accountById,
  accountOfActor,
  castLine,
  isMine,
  myId,
  personOf,
  peopleKnown,
  pickCast,
  postingBlock,
  setBusy,
  setTrouble,
  useMyId
} from '../../engine';
import { troubleText } from '../../engine/brain-trouble';
import { poisson } from '../../engine/impact';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Speaker } from '@/world/voice';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.space.hand': { spaceId: Id };
    'x.space.join': { spaceId: Id; byId: Id };
  }
}

export interface SpaceLine {
  at: Ms;
  by: Id;
  text: string;
}
export interface Space {
  id: Id;
  title: string;
  /** Account ids. */
  hostId: Id;
  speakerIds: Id[];
  /** How many listen at its best moment. */
  audience: number;
  startedAt: Ms;
  endsAt: Ms;
  /** Lines may lie a minute ahead: they are said when their time comes. */
  lines: SpaceLine[];
  hand?: 'asked' | 'up' | 'passed';
}
export const spaces = createSlice('x.spaces', () => ({
  byId: {} as Record<Id, Space>,
  foundAt: 0,
  /** The one the player is in. */
  joined: null as Id | null,
  /** Captions only. */
  silent: false,
  /** On the stage, but with the microphone closed. */
  muted: false
}));

export const spaceOf = (id: Id | null | undefined): Space | undefined =>
  id ? spaces.get().byId[id] : undefined;
export const isLive = (space: Space, now = clock.now()): boolean =>
  space.startedAt <= now && now < space.endsAt;
export function useSpaces(now: Ms): Space[] {
  const byId = spaces.use((s) => s.byId);
  return Object.values(byId)
    .filter((s) => isLive(s, now))
    .sort((a, b) => b.audience - a.audience);
}
export function useMySpace(): Space | undefined {
  const id = useMyId();
  return spaces.use((s) => ({ v: s.joined && id ? s.byId[s.joined] : undefined })).v;
}
const edit = (id: Id, change: (space: Space) => void): void =>
  spaces.set((s) => {
    if (s.byId[id]) change(s.byId[id]);
  });

/** People come in during the first minutes and slip out towards the end. */
export function listenersAt({ audience, startedAt, endsAt }: Space, now: Ms): number {
  const come = 1 - Math.exp(-(now - startedAt) / (6 * MINUTE));
  const left = clamp((endsAt - now) / (8 * MINUTE), 0.35, 1);
  return Math.max(0, Math.round(audience * come * left));
}
/** How long a sentence takes to say, with the breath after it. */
export const speakingTime = (text: string): Ms => clamp(text.length * 62, 1200, 16_000) + 700;

const TALK_SYSTEM = `You write what is said in a live audio room on X (a Space), as a transcript. Spoken language: people think aloud, disagree, laugh, interrupt, ask each other. Concrete and about the subject; every speaker sounds like themselves. No greetings after the start, no summaries, nobody thanks everybody.
A line is what one person says before somebody else talks: 1 to 3 sentences.`;
const FIND_SYSTEM = `You write which live audio rooms (Spaces) are on right now on X. Titles are what real hosts type: short, specific, lower case or loud, sometimes with an emoji, never a slogan.`;

/** Rooms that are on now. Asks Claude at most every two hours. */
export async function findSpaces(topics: string[]): Promise<void> {
  const now = clock.now();
  const on = Object.values(spaces.get().byId).filter((s) => isLive(s, now) && !isMine(s.hostId));
  if (on.length > 1 || now - spaces.get().foundAt < 10 * MINUTE) return;
  await peopleKnown();
  const people = pickCast({ text: topics.join(' '), count: 12, random: chaos }).filter((a) => !a.real);
  if (people.length < 4) return;
  setBusy('spaces', true);
  setTrouble('spaces');
  try {
    const cast = new Map(people.map((a) => [accountOfActor(a).handle, a]));
    const By = z.enum([...cast.keys()] as [string, ...string[]]);
    const { rooms } = await brain.json({
      task: 'x.spaces',
      lane: 'live',
      system: FIND_SYSTEM,
      prompt: `${worldBrief({ news: 4 })}\n<people>\n${[...cast].map(([handle, a]) => castLine(a, handle)).join('\n')}\n</people>\nWrite 4 rooms. Hosts and speakers fit the subject; nobody is in two rooms.`,
      schema: z.object({
        rooms: z
          .array(
            z.object({
              title: z.string(),
              host: By,
              speakers: z.array(By).describe('1 to 3 others'),
              listeners: z.number().describe('15 to 9000, mostly small')
            })
          )
          .describe('4 rooms')
      }),
      maxTokens: 1200
    });
    const taken = new Set<string>();
    const found: Space[] = [];
    for (const room of rooms.slice(0, 5)) {
      const names = [...new Set([room.host, ...room.speakers])].filter((h) => cast.has(h) && !taken.has(h));
      if (names[0] !== room.host || !room.title.trim()) continue;
      for (const name of names) taken.add(name);
      const [hostId, ...speakerIds] = names.slice(0, 4).map((h) => accountOfActor(cast.get(h) as Actor).id);
      const startedAt = now - chaos.float(3, 25) * MINUTE;
      found.push({
        id: newId('space'),
        title: room.title.trim().slice(0, 70),
        hostId,
        speakerIds: [...new Set(speakerIds)],
        audience: Math.round(clamp(room.listeners, 8, 12_000)),
        startedAt,
        endsAt: now + chaos.float(25, 80) * MINUTE,
        lines: []
      });
    }
    spaces.set((s) => {
      s.foundAt = now;
      for (const [id, space] of Object.entries(s.byId))
        if (now > space.endsAt + 12 * HOUR && s.joined !== id) delete s.byId[id];
      for (const space of found) s.byId[space.id] = space;
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    setTrouble('spaces', troubleText(error));
  } finally {
    setBusy('spaces', false);
  }
}

export function joinSpace(id: Id): void {
  if (spaces.get().joined === id) return;
  leaveSpace();
  spaces.set((s) => void (s.joined = id));
  sitDown(id);
}
const soundOf = (by: Id): Speaker => {
  const actor = getActor(accountById(by)?.actorId ?? by);
  return actor ? speakerOf(actor) : agentSpeaker(by);
};
const voicesOf = ({ hostId, speakerIds }: Space): Speaker[] =>
  [hostId, ...speakerIds].filter((by) => !isMine(by)).map(soundOf);
/** The host and whoever was called up may talk. */
export const onStage = (space: Space): boolean => isMine(space.hostId) || space.hand === 'up';

/** Everybody gets a voice of their own, and the player is heard as soon as they are on the stage. */
export function sitDown(id: Id): void {
  const space = spaceOf(id);
  if (!space) return;
  joinRoom({
    id: 'space',
    people: voicesOf(space),
    open: onStage(space) && !spaces.get().muted,
    hear: { onSpeech: () => giveWay(id), onTurn: (text) => speak(id, text) }
  });
}
/** X is closed: nobody listens to the player any more. They are back as soon as it is open again. */
export const stepOut = (): void => leaveRoom('space');
export function setMuted(on: boolean): void {
  if (!on) askForMicrophone();
  // Before the state changes: what was just being said still counts.
  openMicrophone('space', !on);
  spaces.set((s) => void (s.muted = on));
}
export function leaveSpace(): void {
  const space = spaceOf(spaces.get().joined);
  spaces.set((s) => void (s.joined = null));
  leaveRoom('space');
  if (!space) return;
  cancelTask(`x.space.hand:${space.id}`);
  if (isMine(space.hostId)) return endSpace(space.id);
  edit(space.id, (s) => {
    delete s.hand;
    s.speakerIds = s.speakerIds.filter((by) => !isMine(by));
  });
}
export function endSpace(id: Id): void {
  const now = clock.now();
  edit(id, (s) => {
    s.endsAt = Math.min(s.endsAt, now);
    s.lines = s.lines.filter(({ at }) => at <= now);
  });
}

/** Opens a room of the player's own. Whether anybody comes depends on who follows them. */
export function hostSpace(title: string): Space | string {
  const accountId = myId();
  const account = accountById(accountId);
  const name = title.trim();
  if (!accountId || !account) return 'Log in to X first.';
  if (postingBlock(accountId)) return 'Your account can’t host Spaces right now.';
  if (!name) return 'What do you want to talk about?';
  leaveSpace();
  const now = clock.now();
  const space: Space = {
    id: newId('space'),
    title: name.slice(0, 70),
    hostId: accountId,
    speakerIds: [],
    audience: poisson(1.5 + account.followers * 0.004, chaos),
    startedAt: now,
    endsAt: now + 4 * HOUR,
    lines: []
  };
  spaces.set((s) => {
    s.byId[space.id] = space;
    s.joined = space.id;
    s.muted = false;
  });
  // The tap that starts it opens the loudspeaker and the microphone.
  unlockVoices();
  askForMicrophone();
  sitDown(space.id);
  const guests = pickCast({
    text: name,
    count: Math.min(3, space.audience),
    preferFamiliar: true,
    random: chaos
  }).filter((a) => !a.real);
  for (const actor of guests)
    schedule(
      'x.space.join',
      { spaceId: space.id, byId: accountOfActor(actor).id },
      { in: chaos.float(20, 200) * SECOND }
    );
  return space;
}

/** Asks the host to speak. They let most people up in a small room and few in a big one. */
export function raiseHand(id: Id): void {
  const space = spaceOf(id);
  if (!space || space.hand === 'asked' || space.hand === 'up') return;
  unlockVoices();
  askForMicrophone();
  edit(id, (s) => void (s.hand = 'asked'));
  schedule('x.space.hand', { spaceId: id }, { in: chaos.float(6, 30) * SECOND, key: `x.space.hand:${id}` });
}
function answerHand(id: Id): void {
  const space = spaceOf(id);
  const me = myId();
  if (!space || !me || space.hand !== 'asked' || !isLive(space)) return;
  const up = chaos.chance(clamp(1.15 - Math.log10(space.audience + 10) * 0.25, 0.1, 0.95));
  edit(id, (s) => {
    s.hand = up ? 'up' : 'passed';
    if (up) s.speakerIds.push(me);
  });
  if (up && !spaces.get().muted) openMicrophone('space', true);
}

/** The player says something: whoever had a sentence ready takes it up instead. */
export function speak(id: Id, text: string): void {
  const space = spaceOf(id);
  const me = myId();
  const said = text.trim().slice(0, 500);
  if (!space || !me || !said || !isLive(space) || (space.hostId !== me && !space.speakerIds.includes(me)))
    return;
  giveWay(id);
  const now = clock.now();
  edit(id, (s) => void s.lines.push({ at: now, by: me, text: said }));
  for (const by of [space.hostId, ...space.speakerIds]) {
    const actor = !isMine(by) && getActor(accountById(by)?.actorId ?? by);
    if (actor) noteAbout(actor.id, null, 0.4, 1.5);
  }
  void keepTalking(id, true);
}

/** The line that is being said, and how much of it has been heard. */
let aloud: { at: Ms; heard: number } | null = null;
/** Counts how often the player took the floor: what others had thought out before that is stale. */
let turns = 0;

/** Everything after the line at `at` moves, so that the next one begins at `from`. */
function next(id: Id, at: Ms, from: Ms): void {
  edit(id, (s) => {
    const first = s.lines.find((line) => line.at > at);
    if (!first) return;
    const shift = from - first.at;
    for (const line of s.lines) if (line.at > at) line.at += shift;
  });
}
/** Real voices are slower than the clock that lays the lines out: whoever is speaking is let finish. */
export function waitForVoice(id: Id): void {
  if (aloud && (!inRoom('space') || spaces.get().silent)) aloud = null;
  if (!aloud) return;
  const now = clock.now();
  const { at } = aloud;
  const coming = spaceOf(id)?.lines.find((line) => line.at > at);
  if (coming && coming.at < now + 1500) next(id, at, now + 2500);
}
/** Reads a line out in the voice of its speaker. */
export function sayAloud(id: Id, { by, text, at }: SpaceLine): void {
  if (!canSpeak() || isMine(by) || spaces.get().silent || !inRoom('space')) return;
  const space = spaceOf(id);
  if (space) peopleIn('space', voicesOf(space));
  const mine = { at, heard: 0 };
  aloud = mine;
  say({
    text: speakable(text),
    who: soundOf(by),
    onProgress: (chars) => void (mine.heard = chars),
    onEnd: () => {
      if (aloud !== mine) return;
      aloud = null;
      next(id, at, clock.now() + 300);
    }
  });
}
/** The player begins to talk: whoever is speaking breaks off, and nobody goes on with what they had in mind. */
function giveWay(id: Id): void {
  const now = clock.now();
  const cut = aloud;
  aloud = null;
  turns++;
  if (inRoom('space')) hush();
  edit(id, (s) => {
    s.lines = s.lines
      .filter(({ at }) => at <= now)
      .map((line) => {
        const said = cut?.at === line.at ? heardOf(line.text, cut.heard) : line.text;
        return said.length < line.text.length ? { ...line, text: `${said} —`.trim() } : line;
      });
  });
}
export { hush };

const talking = new Set<Id>();
/** Writes the next minute or so when the room is about to fall silent. Only runs while the player listens. */
export async function keepTalking(id: Id, answered = false): Promise<void> {
  const space = spaceOf(id);
  const now = clock.now();
  if (!space || !isLive(space, now) || talking.has(id)) return;
  const last = space.lines.at(-1);
  if (last && last.at > now + 12 * SECOND) return;
  // The player is in the middle of a sentence, or on the phone.
  if (!answered && (earState.get().words || isAway('space'))) return;
  const turn = turns;
  const speakers = [space.hostId, ...space.speakerIds].filter((by) => !isMine(by));
  const people = speakers
    .map((by) => personOf(accountById(by)?.actorId ?? by))
    .filter((a) => !!a?.simulatable);
  if (!people.length) return;
  // In a room of the player's own the guests wait for something to answer.
  if (isMine(space.hostId) && !answered && (!last || !isMine(last.by))) return;
  talking.add(id);
  setBusy(`space:${id}`, true);
  setTrouble(`space:${id}`);
  try {
    const cast = new Map((people as Actor[]).map((a) => [accountOfActor(a).handle, a]));
    const me = accountById(myId());
    const count = answered || isMine(space.hostId) ? 4 : 10;
    const { lines } = await brain.json({
      task: 'x.space',
      lane: 'live',
      system: TALK_SYSTEM,
      prompt: `${worldBrief({ news: 3 })}\n<space title="${space.title}" host="@${accountById(space.hostId)?.handle}">\n${[...cast].map(([handle, a]) => castLine(a, handle)).join('\n')}${space.hand === 'up' || isMine(space.hostId) ? `\n@${me?.handle}: ${me?.name} (the player), ${me?.bio || 'no bio'}` : ''}\n</space>\n<said>\n${
        space.lines
          .slice(-16)
          .map(
            (l) =>
              `@${accountById(l.by)?.handle}${isMine(l.by) ? ' (the player)' : ''}: ${l.text.slice(0, 300)}`
          )
          .join('\n') || '(you join in the middle of the conversation)'
      }\n</said>\nWrite the next ${count} lines.${answered ? ' The player just spoke: the first line answers them.' : ''} Never write lines for the player.`,
      schema: z.object({
        lines: z
          .array(z.object({ by: z.enum([...cast.keys()] as [string, ...string[]]), text: z.string() }))
          .describe(`${count} lines`)
      }),
      maxTokens: 1500
    });
    if (turn !== turns) return;
    const start = Math.max(clock.now() + 400, last ? last.at + speakingTime(last.text) : 0);
    let at = start;
    edit(id, (s) => {
      for (const { by, text } of lines.slice(0, 14)) {
        const actor = cast.get(by);
        if (!actor || !text.trim()) continue;
        s.lines.push({ at, by: accountOfActor(actor).id, text: withoutRole(text.trim()).slice(0, 600) });
        at += speakingTime(text);
      }
      s.lines = s.lines.slice(-80);
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    setTrouble(`space:${id}`, troubleText(error));
  } finally {
    talking.delete(id);
    setBusy(`space:${id}`, false);
  }
  // Something the player said meanwhile is still unanswered.
  const after = spaceOf(id)
    ?.lines.filter(({ at }) => at <= clock.now())
    .at(-1);
  if (after && isMine(after.by) && after !== last && !spaceOf(id)?.lines.some((l) => l.at > clock.now()))
    void keepTalking(id, true);
}

export const startSpaces = (): Unsubscribe[] => [
  onTask('x.space.hand', ({ spaceId }) => answerHand(spaceId)),
  onTask('x.space.join', ({ spaceId, byId }) =>
    edit(spaceId, (s) => {
      if (isLive(s) && !s.speakerIds.includes(byId)) s.speakerIds.push(byId);
    })
  ),
  bus.on('account.signedOut', ({ service }) => {
    if (service === 'x') leaveSpace();
  })
];
