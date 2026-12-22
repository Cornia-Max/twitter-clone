import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { factsFor } from './facts';
import { othersIn } from './dms';
import { clyde, receive } from './messages';
import { actorOf, employeeOf, isAround, keepActor, onShift, userOf } from './people';
import { personLine, placeText, playerHandle, transcriptOf } from './prompt';
import { channelsOf } from './servers';
import { channelOf, live, me, myId, serverOf } from './state';
import type { Channel, Server, UserId } from './types';
import type { VoiceLine, VoiceState } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

const SLOT = 25 * MINUTE;

/** Who hangs out where in a server's voice channels right now. A pure function of the time, so it needs no storage. */
export function voiceMap(server: Server, now: Ms): Map<Id, UserId[]> {
  const rooms = channelsOf(server.id).filter(({ kind }) => kind === 'voice');
  const map = new Map<Id, UserId[]>(rooms.map(({ id }) => [id, []]));
  if (!rooms.length) return map;
  for (const id of Object.keys(server.members)) {
    if (id === myId() || !isAround(id, now)) continue;
    const actor = actorOf(id);
    if (!actor?.simulatable) continue;
    // Everybody comes and goes at their own minute.
    const slot = Math.floor((now + (hash(id) % SLOT)) / SLOT);
    const dice = (hash(`${id}:${slot}`) % 1000) / 1000;
    const likely = employeeOf(id)
      ? onShift(actor, now)
        ? 0.14
        : 0.02
      : server.kind === 'public'
        ? 0.2
        : 0.06;
    if (dice > likely * (0.6 + actor.traits.activity)) continue;
    const room =
      rooms[hash(`${server.id}:room:${Math.floor(now / (3 * HOUR))}:${hash(id) % 3}`) % rooms.length];
    const inside = map.get(room.id) ?? [];
    if (inside.length < Math.min(room.userLimit || 7, 7)) map.set(room.id, [...inside, id]);
  }
  return map;
}
export const occupantsOf = (channelId: Id, now: Ms): UserId[] => {
  const server = serverOf(channelOf(channelId)?.serverId);
  return server ? (voiceMap(server, now).get(channelId) ?? []) : [];
};

const change = (recipe: (voice: VoiceState) => void): void =>
  live.set((s) => {
    if (s.voice) recipe(s.voice);
  });

export function joinVoice(channelId: Id): void {
  if (live.get().voice?.channelId === channelId) return;
  leaveVoice();
  const now = clock.now();
  live.set((s) => {
    s.voice = {
      channelId,
      since: now,
      ...s.mic,
      memberIds: occupantsOf(channelId, now),
      lines: [],
      thinking: false
    };
  });
  startLoop();
}
export function leaveVoice(): void {
  const { voice } = live.get();
  if (!voice) return;
  stopLoop();
  globalThis.speechSynthesis?.cancel();
  live.set((s) => void (s.voice = null));
}
/** Also works before joining: the choice is taken along. */
function setMic(muted: boolean, deafened: boolean): void {
  live.set((s) => {
    s.mic = { muted, deafened };
    if (s.voice) Object.assign(s.voice, s.mic);
  });
  if (deafened) globalThis.speechSynthesis?.cancel();
}
export function toggleMute(): void {
  const { muted, deafened } = live.get().mic;
  // Unmuting also undeafens, as in the client.
  setMic(!muted, muted ? false : deafened);
}
export function toggleDeafen(): void {
  const { deafened } = live.get().mic;
  setMic(!deafened, !deafened);
}

/** Who is talking at this moment. */
export const speakingAt = (lines: readonly VoiceLine[], now: Ms): UserId | undefined =>
  lines.find(({ at, endsAt }) => at <= now && now < endsAt)?.userId;

export const spokenMs = (text: string): Ms =>
  clamp((text.split(/\s+/).length / 2.7) * SECOND + 400, 900, 16 * SECOND);

/** Lays lines after each other with the small gaps of real talk. */
export function layOut(lines: { userId: UserId; text: string }[], from: Ms): VoiceLine[] {
  let at = from;
  return lines.map(({ userId, text }) => {
    const start = at;
    at = start + spokenMs(text) + 250;
    return { id: newId('vl'), userId, text, at: start, endsAt: at - 250 };
  });
}

const VOICE_SYSTEM = `You write what people say out loud in a Discord voice channel, as live captions. It is spontaneous speech: half sentences, "wait", "yeah no", people picking up each other's words, short turns, now and then one longer thought. No stage directions, no emoji, no formatting, nothing that sounds written.
Only people from <people> speak, by handle, each in their own way and with what they know. They talk about what is going on in this server, their work or their day, and use only the facts given for anything that could be checked.
The player is in the channel. When the player said something, someone reacts to exactly that. When the player only listens, they talk among themselves; after a while someone may ask the player something. If one person is alone with the player, they talk with the player or leave comfortable silence.`;

const CALL_SYSTEM = `Someone gets a voice call from the player on Discord. Decide as that person whether they pick up, given how they know the player, what they are doing and what time it is where they live. If they do, write what they say, as live captions of spontaneous speech: short, no formatting, no stage directions.
If words of the player are given, react to exactly those. ends is true when the call is over after these words because they have to go or everything is said.`;

async function nextLines(state: VoiceState): Promise<void> {
  const channel = channelOf(state.channelId);
  if (!channel) return;
  const now = clock.now();
  const server = serverOf(channel.serverId);
  const people = state.memberIds.flatMap((id) => (id === myId() ? [] : (actorOf(id) ?? [])));
  if (!people.length) return;
  const byHandle = new Map(people.map((actor) => [userOf(actor.id).username, actor.id]));
  const said = state.lines
    .slice(-16)
    .map(
      ({ userId, text }) =>
        `${userId === myId() ? `${playerHandle()} (player)` : userOf(userId).username}: ${text}`
    )
    .join('\n');
  const { lines } = await brain.json({
    task: 'discord.voice',
    lane: state.lines.at(-1)?.userId === myId() ? 'react' : 'ambient',
    system: VOICE_SYSTEM,
    maxTokens: 1500,
    prompt: [
      factsFor(server, now),
      `<place>\n${placeText(channel, server)}\nIt is a voice channel. In it: ${[...byHandle.keys()].join(', ')} and the player${state.muted ? ' (muted)' : ''}.\n</place>`,
      `<people>\n${people.map((actor) => personLine(actor, server, now)).join('\n')}\n</people>`,
      `<said>\n${said || '(the player just joined)'}\n</said>`
    ].join('\n'),
    schema: z.object({
      lines: z
        .array(z.object({ by: z.enum([...byHandle.keys()] as [string, ...string[]]), text: z.string() }))
        .describe('3 to 8 turns')
    })
  });
  say(
    state.channelId,
    lines.flatMap(({ by, text }) =>
      byHandle.get(by) && text.trim()
        ? [{ userId: byHandle.get(by) as string, text: text.trim().slice(0, 400) }]
        : []
    )
  );
}

/** Appends lines, unless the player left in the meantime. */
function say(channelId: Id, lines: { userId: UserId; text: string }[]): void {
  change((voice) => {
    if (voice.channelId !== channelId) return;
    const from = Math.max(clock.now() + 500, (voice.lines.at(-1)?.endsAt ?? 0) + 350);
    voice.lines = [...voice.lines, ...layOut(lines, from)].slice(-60);
  });
}

/** The player says something. Whoever was about to talk lets them. */
export function speak(text: string): void {
  const { voice } = live.get();
  const words = text.trim().slice(0, 500);
  if (!voice || voice.muted || !words) return;
  const now = clock.now();
  change((v) => {
    v.lines = v.lines
      .filter(({ at }) => at <= now)
      .map((line) => ({ ...line, endsAt: Math.min(line.endsAt, now) }));
    v.lines.push({
      id: newId('vl'),
      userId: myId(),
      text: words,
      at: now,
      endsAt: now + Math.min(spokenMs(words), 5 * SECOND)
    });
    v.problem = undefined;
  });
  void think();
}

let round = 0;
let heard = new Set<Id>();
let asked = 0;

async function think(): Promise<void> {
  const { voice } = live.get();
  if (!voice || voice.call === 'ringing') return;
  if (!voice.memberIds.some((id) => id !== myId())) return;
  const mineLast = voice.lines.at(-1)?.userId === myId();
  if (voice.thinking && !mineLast) return;
  const own = ++round;
  change((v) => void (v.thinking = true));
  asked = clock.now();
  try {
    if (voice.call) await callTurn(voice);
    else await nextLines(voice);
  } catch (error) {
    if (own === round)
      change((v) => void (v.problem = error instanceof BrainError ? error.problem : 'error'));
  } finally {
    if (own === round) change((v) => void (v.thinking = false));
  }
}

function speakAloud(line: VoiceLine): void {
  const synth = globalThis.speechSynthesis;
  if (!synth || !me().speech || live.get().voice?.deafened || line.userId === myId()) return;
  const words = new SpeechSynthesisUtterance(line.text);
  const voices = synth.getVoices().filter(({ lang }) => lang.startsWith('en'));
  words.voice = voices[hash(line.userId) % Math.max(1, voices.length)] ?? null;
  words.pitch = 0.75 + (hash(`pitch:${line.userId}`) % 60) / 100;
  synth.speak(words);
}

let timer: ReturnType<typeof setInterval> | undefined;
function startLoop(): void {
  stopLoop();
  heard = new Set();
  asked = 0;
  timer = setInterval(() => {
    const { voice } = live.get();
    if (!voice) return stopLoop();
    const now = clock.now();
    for (const line of voice.lines)
      if (line.at <= now && !heard.has(line.id)) {
        heard.add(line.id);
        speakAloud(line);
      }
    if (voice.call) return;
    const inside = occupantsOf(voice.channelId, now);
    // Whoever is in the middle of a conversation stays a little longer.
    const talking = new Set(
      voice.lines.filter(({ endsAt }) => now - endsAt < 3 * MINUTE).map(({ userId }) => userId)
    );
    const next = [
      ...new Set([...voice.memberIds.filter((id) => talking.has(id) && id !== myId()), ...inside])
    ];
    if (next.join() !== voice.memberIds.join()) change((v) => void (v.memberIds = next));
    const spokenLast = voice.lines.findLast(({ userId }) => userId === myId())?.at ?? voice.since;
    const quiet = now - (voice.lines.at(-1)?.endsAt ?? voice.since);
    // They keep talking while the player listens, with longer pauses the longer the player says nothing.
    const pause = clamp((now - spokenLast) / 12, 4 * SECOND, 90 * SECOND);
    if (
      next.length &&
      !voice.thinking &&
      !voice.problem &&
      quiet > pause &&
      now - asked > 15 * SECOND &&
      now - spokenLast < 25 * MINUTE &&
      !document.hidden &&
      brainAvailable('ambient')
    )
      void think();
  }, 700);
}
function stopLoop(): void {
  clearInterval(timer);
  timer = undefined;
}

/* ------------------------------------------------------- calls --------------------------------------------------- */

/** Rings a friend. They decide whether to pick up. */
export function call(channel: Channel): void {
  leaveVoice();
  live.set((s) => {
    s.voice = {
      channelId: channel.id,
      call: 'ringing',
      since: clock.now(),
      ...s.mic,
      memberIds: othersIn(channel),
      lines: [],
      thinking: false
    };
  });
  schedule('discord.call', { channelId: channel.id }, { in: 45 * SECOND, key: 'discord:call' });
  startLoop();
  const [callee] = othersIn(channel);
  if (!isAround(callee) || !brainAvailable('live')) {
    if (!brainAvailable('live'))
      clyde(
        channel.id,
        'Nobody can pick up: connect your Claude API key in Settings, or wait until today’s budget is back.'
      );
    return;
  }
  const voice = live.get().voice;
  if (voice)
    void callTurn(voice).catch((error: unknown) =>
      change((v) => void (v.problem = error instanceof BrainError ? error.problem : 'error'))
    );
}

async function callTurn(state: VoiceState): Promise<void> {
  const channel = channelOf(state.channelId);
  const [callee] = channel ? othersIn(channel) : [];
  const actor = callee ? keepActor(callee) : undefined;
  if (!channel || !actor?.simulatable) return;
  const now = clock.now();
  const ringing = state.call === 'ringing';
  const { answers, lines, ends } = await brain.json({
    task: 'discord.call',
    lane: 'live',
    system: CALL_SYSTEM,
    maxTokens: 700,
    prompt: [
      factsFor(undefined, now),
      `<you>\n${personLine(actor, undefined, now)}\n</you>`,
      `<recent_messages>\n${transcriptOf(channel, undefined, { count: 12 }).text}\n</recent_messages>`,
      ringing
        ? 'The phone rings.'
        : `<said>\n${state.lines
            .slice(-14)
            .map(({ userId, text }) => `${userId === myId() ? 'player' : 'you'}: ${text}`)
            .join('\n')}\n</said>`
    ].join('\n'),
    schema: z.object({
      answers: z.boolean(),
      lines: z.array(z.string()).describe('1 to 3 turns, empty if they do not pick up'),
      ends: z.boolean()
    })
  });
  const { voice } = live.get();
  if (voice?.channelId !== channel.id || voice.since !== state.since) return;
  if (ringing && !answers) return;
  if (ringing) change((v) => void (v.call = 'connected'));
  say(
    channel.id,
    lines
      .filter((text) => text.trim())
      .slice(0, 3)
      .map((text) => ({ userId: actor.id, text: text.trim() }))
  );
  if (ends) {
    const last = live.get().voice?.lines.at(-1)?.endsAt ?? now;
    schedule('discord.call', { channelId: channel.id }, { at: last + SECOND, key: 'discord:call' });
  }
}

export function hangUp(): void {
  const { voice } = live.get();
  if (!voice?.call) return leaveVoice();
  const minutes = Math.round((clock.now() - voice.since) / MINUTE);
  receive(
    {
      channelId: voice.channelId,
      authorId: myId(),
      kind: 'call',
      text:
        voice.call === 'ringing'
          ? ''
          : minutes < 1
            ? 'a few seconds'
            : `${minutes} minute${minutes === 1 ? '' : 's'}`,
      provenance: 'system'
    },
    { silent: true }
  );
  leaveVoice();
}

export function startVoice(): Unsubscribe[] {
  return [
    onTask('discord.call', ({ channelId }) => {
      const { voice } = live.get();
      if (
        voice?.channelId === channelId &&
        (voice.call === 'ringing' || (voice.lines.at(-1)?.endsAt ?? 0) <= clock.now())
      )
        hangUp();
    }),
    leaveVoice
  ];
}
