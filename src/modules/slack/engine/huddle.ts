import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { getActor } from '@/world/actors';
import {
  agentSpeaker,
  askForMicrophone,
  canSpeak,
  earState,
  heardOf,
  holdFloor,
  hush,
  inRoom,
  joinRoom,
  leaveRoom,
  openMicrophone,
  peopleIn,
  say as sayAloud,
  speakable,
  speakerOf,
  unlockVoices
} from '@/world/voice';
import { change as changeMessage, post } from './messages';
import { userOf } from './people';
import {
  companyBlock,
  factBlock,
  factsOf,
  personLine,
  placeOf,
  speakersIn,
  transcript,
  whoOf
} from './prompt';
import { talkSoon } from './talk';
import { channelOf, live, wsOf } from './state';
import { ME } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Speaker, Spoken } from '@/world/voice';
import type { Huddle, HuddleLine } from './state';
import type { UserId } from './types';

/* A huddle: one talks, the others hear it and answer aloud. The room of the voice engine is called 'slack'. */

const ROOM = 'slack';
const edit = (recipe: (huddle: Huddle) => void): void =>
  live.set((s) => {
    if (s.huddle) recipe(s.huddle);
  });
const soundOf = (id: UserId): Speaker => {
  const actor = getActor(id);
  return actor ? speakerOf(actor) : agentSpeaker(id);
};
const others = (ids: UserId[]): Speaker[] => ids.filter((id) => id !== ME).map(soundOf);

export const speakingAt = (lines: readonly HuddleLine[], now: Ms): UserId | undefined =>
  lines.find(({ at, endsAt }) => at <= now && now < endsAt)?.by;
const spokenMs = (text: string): Ms =>
  clamp((text.split(/\s+/).length / 2.7) * SECOND + 400, 900, 16 * SECOND);

const SYSTEM = `You write what people say out loud in a huddle, the voice call of a company's Slack, as live captions. It is spontaneous speech: half sentences, "wait", "yeah no", people picking up each other's words, short turns. No stage directions, no emoji, no formatting, nothing that sounds written.
Only people from <people> speak, by handle, each in their own way, with their own job, opinion and mood towards the boss. They react to exactly what the boss said last. They object, ask back, talk over each other, and promise only what they would really do. Everybody sees who speaks: nobody says their own name or opens with a greeting to themselves. They use only the facts given for anything that could be checked, and never say that something is done which nobody did.
Nobody talks about how the training of a model goes, about scores of models in tests, or about how many people use a model.
"joins" are those who come into the huddle now: whoever the boss calls and who has time; one or two more in a channel when it concerns them. "leaves" are those who have to go. When nobody has time, nobody joins and nobody speaks.`;

let round = 0;
let asked = 0;
let silences = 0;
let heard = new Set<Id>();
let aloud: { id: Id; spoken: Spoken; heard: number } | null = null;

function silence(): void {
  aloud = null;
  holdFloor(false);
  if (inRoom(ROOM)) hush();
}

/** The line ends at `end`, and everybody after it moves along: real voices are slower or faster than the plan. */
function endLine(id: Id, end: Ms): void {
  edit((h) => {
    const at = h.lines.findIndex((line) => line.id === id);
    if (at < 0) return;
    const shift = end - h.lines[at].endsAt;
    h.lines = h.lines.map((line, i) =>
      i < at
        ? line
        : i === at
          ? { ...line, endsAt: end }
          : { ...line, at: line.at + shift, endsAt: line.endsAt + shift }
    );
  });
}

/** The player begins to talk: whoever is speaking stops where they are. */
function giveWay(): void {
  const now = clock.now();
  const cut = aloud;
  edit((h) => {
    h.lines = h.lines
      .filter(({ at }) => at <= now)
      .map((line) => {
        if (line.endsAt <= now) return line;
        const said = cut?.id === line.id ? heardOf(line.text, cut.heard) : line.text;
        return { ...line, endsAt: now, text: said.length < line.text.length ? `${said} …`.trim() : said };
      });
    h.thinking = false;
  });
  silence();
  round++;
  asked = now;
}

/** The player says something, or types it. */
export function speak(text: string): void {
  const { huddle } = live.get();
  const words = text.trim().slice(0, 600);
  if (!huddle || !words) return;
  giveWay();
  silences = 0;
  const now = clock.now();
  edit((h) => {
    h.lines.push({ id: newId('hl'), by: ME, text: words, at: now, endsAt: now + 400 });
    h.problem = undefined;
  });
  void think();
}

async function think(): Promise<void> {
  const { huddle } = live.get();
  if (!huddle || (huddle.thinking && huddle.lines.at(-1)?.by !== ME)) return;
  const own = ++round;
  edit((h) => void (h.thinking = true));
  asked = clock.now();
  try {
    await turn(huddle, () => own === round && live.get().huddle?.messageId === huddle.messageId);
  } catch (error) {
    if (own === round) edit((h) => void (h.problem = error instanceof BrainError ? error.problem : 'error'));
  } finally {
    if (own === round) edit((h) => void (h.thinking = false));
  }
}

async function turn(state: Huddle, wanted: () => boolean): Promise<void> {
  const ws = wsOf(state.ws);
  const channel = channelOf(state.channelId);
  if (!ws || !channel) return;
  const now = clock.now();
  const inside = state.people.filter((id) => id !== ME);
  const could =
    channel.kind === 'dm' ? channel.members : speakersIn(ws, channel, { now, limit: 7, about: inside });
  const people = [...new Set([...inside, ...could])].filter((id) => userOf(ws, id).active).slice(0, 8);
  if (!people.length) return;
  const byHandle = new Map(people.map((id) => [userOf(ws, id).handle, id]));
  const handles = z.enum([...byHandle.keys()] as [string, ...string[]]);
  const said = state.lines
    .slice(-20)
    .map(({ by, text }) => `${whoOf(ws, by)}: ${text}`)
    .join('\n');
  const answer = await brain.json({
    task: 'slack.huddle',
    lane: 'live',
    system: SYSTEM,
    maxTokens: 1400,
    prompt: [
      companyBlock(ws, now, state.lines.findLast(({ by }) => by === ME)?.text),
      factBlock(factsOf(ws, now)),
      `<place>\n${placeOf(ws, channel)}\nIn the huddle: ${inside.map((id) => userOf(ws, id).handle).join(', ') || 'only the boss, who has just started it'}\n</place>`,
      `<people>\n${people.map((id) => personLine(ws, id, now)).join('\n')}\n</people>`,
      `<written_before>\n${transcript(ws, channel, { byNumber: new Map(), next: 1 }, { count: 10 })}\n</written_before>`,
      `<said>\n${said || '(nobody has said anything yet)'}${silences ? '\n(silence for a while, the line is open)' : ''}\n</said>`
    ].join('\n'),
    schema: z.object({
      joins: z.array(handles).describe('0 to 3'),
      lines: z
        .array(z.object({ by: handles, text: z.string() }))
        .describe('0 to 5 turns, by those who are in the huddle or join'),
      leaves: z.array(handles).describe('usually empty')
    })
  });
  if (!wanted()) return;
  const joins = answer.joins.flatMap((h) => byHandle.get(h) ?? []);
  const leaves = answer.leaves.flatMap((h) => byHandle.get(h) ?? []);
  edit((h) => {
    h.people = [...new Set([...h.people, ...joins])];
    let at = Math.max(clock.now() + 400, (h.lines.at(-1)?.endsAt ?? 0) + 300);
    for (const { by, text } of answer.lines.slice(0, 6)) {
      const id = byHandle.get(by);
      if (!id || !text.trim() || !h.people.includes(id)) continue;
      const endsAt = at + spokenMs(text);
      h.lines.push({ id: newId('hl'), by: id, text: text.trim().slice(0, 500), at, endsAt });
      at = endsAt + 250;
    }
    h.lines = h.lines.slice(-80);
    h.people = h.people.filter((id) => !leaves.includes(id));
  });
  const people2 = live.get().huddle?.people;
  if (people2) {
    peopleIn(ROOM, others(people2));
    keep();
  }
}

/** What was said stays with the message, for those who read it later. */
function keep(ended = false): void {
  const { huddle } = live.get();
  const ws = wsOf(huddle?.ws);
  if (!huddle || !ws) return;
  changeMessage(huddle.channelId, huddle.messageId, (m) => {
    m.huddle = {
      people: [...new Set([...(m.huddle?.people ?? []), ...huddle.people])],
      ...(ended && { endedAt: clock.now() })
    };
    m.text = huddle.lines
      .filter(({ at }) => at <= clock.now())
      .map(({ by, text }) => `${userOf(ws, by).name}: ${text}`)
      .join('\n')
      .slice(-1800);
  });
}

function speakAloud(line: HuddleLine): void {
  if (line.by === ME || !canSpeak() || !inRoom(ROOM)) return;
  const text = speakable(line.text);
  if (!text) return;
  const mine = { id: line.id, heard: 0 } as NonNullable<typeof aloud>;
  aloud = mine;
  holdFloor(!!live.get().huddle?.lines.some(({ at }) => at > line.at));
  mine.spoken = sayAloud({
    text,
    who: soundOf(line.by),
    onProgress: (chars) => void (mine.heard = chars),
    onEnd: () => {
      if (aloud !== mine) return;
      aloud = null;
      const now = clock.now();
      endLine(line.id, now);
      holdFloor(!!live.get().huddle?.lines.some(({ at }) => at > now));
    }
  });
}

let timer: ReturnType<typeof setInterval> | undefined;
function startLoop(): void {
  clearInterval(timer);
  heard = new Set();
  asked = silences = 0;
  timer = setInterval(() => {
    const { huddle } = live.get();
    if (!huddle) return clearInterval(timer);
    const now = clock.now();
    if (aloud && !inRoom(ROOM)) aloud = null;
    const slow = aloud && huddle.lines.find(({ id }) => id === aloud?.id);
    if (slow && slow.endsAt < now + 900) endLine(slow.id, now + 1500);
    for (const line of live.get().huddle?.lines ?? [])
      if (line.at <= now && !heard.has(line.id)) {
        heard.add(line.id);
        speakAloud(line);
      }
    const quiet = now - (huddle.lines.at(-1)?.endsAt ?? huddle.since);
    const most = (['on', 'waiting'].includes(earState.get().status) ? 12 : 45) * (silences + 1) * SECOND;
    if (
      huddle.people.length > 1 &&
      !huddle.thinking &&
      !huddle.problem &&
      quiet > most &&
      silences < 2 &&
      now - asked > 12 * SECOND &&
      inRoom(ROOM) &&
      !earState.get().words &&
      !document.hidden &&
      brainAvailable('live')
    ) {
      silences++;
      void think();
    }
  }, 500);
}

export function startHuddle(channelId: Id): void {
  const channel = channelOf(channelId);
  if (!channel || live.get().huddle?.channelId === channelId) return;
  endHuddle();
  const message = post({
    channelId,
    by: ME,
    kind: 'huddle',
    text: '',
    huddle: { people: [ME] },
    provenance: 'player'
  });
  live.set((s) => {
    s.huddle = {
      ws: channel.ws,
      channelId,
      messageId: message.id,
      since: clock.now(),
      people: [ME],
      muted: false,
      lines: [],
      thinking: false
    };
  });
  // Loudspeaker and microphone need the tap that leads here.
  unlockVoices();
  askForMicrophone();
  joinRoom({ id: ROOM, people: [], open: true, hear: { onSpeech: giveWay, onTurn: speak } });
  startLoop();
  void think();
}

export function toggleMute(): void {
  const muted = !live.get().huddle?.muted;
  if (!muted) askForMicrophone();
  openMicrophone(ROOM, !muted);
  edit((h) => void (h.muted = muted));
}
export function retryHuddle(): void {
  edit((h) => void (h.problem = undefined));
  void think();
}

export function endHuddle(): void {
  const { huddle } = live.get();
  if (!huddle) return;
  keep(true);
  round++;
  clearInterval(timer);
  silence();
  leaveRoom(ROOM);
  live.set((s) => void (s.huddle = null));
  const mine = huddle.lines.filter(({ by }) => by === ME).length;
  const channel = channelOf(huddle.channelId);
  if (!mine || huddle.people.length < 2 || !channel) return;
  const cause =
    'The huddle has just ended. What was said in it stands above. Whoever promised to do something goes and does it now (with the entry that makes it happen); otherwise nobody writes anything.';
  if (channel.kind === 'dm')
    schedule(
      'slack.dm',
      { channelId: channel.id, happened: cause },
      { in: 6 * SECOND, key: `slack:dm:${channel.id}` }
    );
  else talkSoon(channel.id, cause, { about: huddle.people.filter((id) => id !== ME), within: MINUTE / 3 });
}

export const startHuddles = (): Unsubscribe[] => [endHuddle];
