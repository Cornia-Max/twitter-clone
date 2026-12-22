import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { followSpeed, holdTime } from '@/kernel/time';
import { onTheSide } from '@/world/lookup';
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
import type { Speaker, Spoken } from '@/world/voice';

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

const soundOf = (id: UserId): Speaker => {
  const actor = actorOf(id);
  return actor ? speakerOf(actor) : agentSpeaker(id);
};
const others = (ids: UserId[]): Speaker[] => ids.filter((id) => id !== myId()).map(soundOf);

/** Opens the loudspeaker and the microphone. Both need the tap that leads here. */
function listenAndTalk(): void {
  const { voice } = live.get();
  if (!voice) return;
  followSpeed();
  unlockVoices();
  if (!voice.muted) askForMicrophone();
  joinRoom({
    id: 'discord',
    people: others(voice.memberIds),
    open: !voice.muted && voice.call !== 'ringing',
    hear: { onSpeech: giveWay, onTurn: speak }
  });
}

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
  listenAndTalk();
  startLoop();
}
export function leaveVoice(): void {
  const { voice } = live.get();
  if (!voice) return;
  stopLoop();
  leaveRoom('discord');
  live.set((s) => void (s.voice = null));
  followSpeed();
}
/** Also works before joining: the choice is taken along. */
function setMic(muted: boolean, deafened: boolean): void {
  // What was being said when the player mutes themselves has still been heard.
  if (muted) openMicrophone('discord', false);
  live.set((s) => {
    s.mic = { muted, deafened };
    if (s.voice) Object.assign(s.voice, s.mic);
  });
  if (!muted && live.get().voice && live.get().voice?.call !== 'ringing') {
    askForMicrophone();
    openMicrophone('discord', true);
  }
  if (deafened) silence();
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

async function nextLines(state: VoiceState, wanted: () => boolean): Promise<void> {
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
      // Nobody in a conversation waits for a page to load: what they look up now they know in their next words.
      onTheSide({
        who: { name: server?.name ?? 'Friends on Discord', about: placeText(channel, server).slice(0, 400) },
        talk: state.channelId,
        transcript: state.lines.slice(-6).map(({ userId, text }) => ({
          from: userId === myId() ? ('player' as const) : ('other' as const),
          name: userOf(userId).username,
          text
        }))
      }),
      `<said>\n${said || '(the player just joined)'}\n</said>`
    ].join('\n'),
    schema: z.object({
      lines: z
        .array(z.object({ by: z.enum([...byHandle.keys()] as [string, ...string[]]), text: z.string() }))
        .describe('3 to 8 turns')
    })
  });
  // The player has begun to talk meanwhile.
  if (!wanted()) return;
  say(
    state.channelId,
    lines.flatMap(({ by, text }) =>
      byHandle.get(by) && text.trim()
        ? [{ userId: byHandle.get(by) as string, text: text.trim().slice(0, 400) }]
        : []
    )
  );
}

/* The clock lays out who speaks when. Real voices are slower or faster than that, so the one who is speaking decides when
   the next one begins. */
let aloud: { id: Id; spoken: Spoken; heard: number } | null = null;

function silence(): void {
  aloud = null;
  holdFloor(false);
  if (inRoom('discord')) hush();
}
/** The line `id` ends at `end`, and everybody after it moves along. */
function endLine(id: Id, end: Ms): void {
  change((voice) => {
    const at = voice.lines.findIndex((line) => line.id === id);
    if (at < 0) return;
    const shift = end - voice.lines[at].endsAt;
    voice.lines = voice.lines.map((line, i) =>
      i < at
        ? line
        : i === at
          ? { ...line, endsAt: end }
          : { ...line, at: line.at + shift, endsAt: line.endsAt + shift }
    );
  });
}

/** The player begins to talk: whoever is speaking stops where they are, and those who were about to talk let them. */
function giveWay(): void {
  const now = clock.now();
  const cut = aloud;
  change((v) => {
    v.lines = v.lines
      .filter(({ at }) => at <= now)
      .map((line) => {
        if (line.endsAt <= now) return line;
        const said = cut?.id === line.id ? heardOf(line.text, cut.heard) : line.text;
        return { ...line, endsAt: now, text: said.length < line.text.length ? `${said} —`.trim() : said };
      });
  });
  silence();
  round++;
  asked = now;
  change((v) => void (v.thinking = false));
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
  giveWay();
  silences = 0;
  // They were about to hang up, but there is something more to say.
  if (voice.call === 'connected') cancelTask('discord:call');
  const now = clock.now();
  change((v) => {
    // It has been said already, or typed.
    v.lines.push({ id: newId('vl'), userId: myId(), text: words, at: now, endsAt: now + 400 });
    v.problem = undefined;
  });
  void think();
}

let round = 0;
/** How often in a row nobody has said anything in a call. */
let silences = 0;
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
    if (voice.call) await callTurn(voice, () => own === round);
    else await nextLines(voice, () => own === round);
  } catch (error) {
    if (own === round)
      change((v) => void (v.problem = error instanceof BrainError ? error.problem : 'error'));
  } finally {
    if (own === round) change((v) => void (v.thinking = false));
  }
}

function speakAloud(line: VoiceLine): void {
  const { voice } = live.get();
  if (line.userId === myId() || !canSpeak() || me().quietVoice || voice?.deafened || !inRoom('discord'))
    return;
  const text = speakable(line.text);
  if (!text) return;
  const mine = { id: line.id, heard: 0 } as NonNullable<typeof aloud>;
  aloud = mine;
  // No gap in which a microphone that takes turns would open for half a second.
  holdFloor(!!voice?.lines.some(({ at }) => at > line.at));
  mine.spoken = sayAloud({
    text,
    who: soundOf(line.userId),
    onProgress: (chars) => void (mine.heard = chars),
    onEnd: () => {
      if (aloud !== mine) return;
      aloud = null;
      const now = clock.now();
      endLine(line.id, now);
      holdFloor(!!live.get().voice?.lines.some(({ at }) => at > now));
    }
  });
}

let timer: ReturnType<typeof setInterval> | undefined;
function startLoop(): void {
  stopLoop();
  heard = new Set();
  asked = silences = 0;
  timer = setInterval(() => {
    const { voice } = live.get();
    if (!voice) return stopLoop();
    const now = clock.now();
    // The voices were switched off, or a phone call has silenced them.
    if (aloud && (me().quietVoice || !inRoom('discord'))) aloud = null;
    // They are not done yet, whatever the clock says.
    const slow = aloud && voice.lines.find(({ id }) => id === aloud?.id);
    if (slow && slow.endsAt < now + 900) endLine(slow.id, now + 1500);
    for (const line of live.get().voice?.lines ?? [])
      if (line.at <= now && !heard.has(line.id)) {
        heard.add(line.id);
        speakAloud(line);
      }
    if (voice.call) {
      const quiet = now - (voice.lines.at(-1)?.endsAt ?? now);
      // Whoever types needs longer.
      const most = (['on', 'waiting'].includes(earState.get().status) ? 9 : 40) * (silences + 1) * SECOND;
      if (voice.call === 'connected' && !voice.thinking && !voice.problem && quiet > most && silences < 3)
        if (inRoom('discord') && !earState.get().words && !document.hidden) {
          silences++;
          void think();
        }
      return;
    }
    const inside = occupantsOf(voice.channelId, now);
    // Whoever is in the middle of a conversation stays a little longer.
    const talking = new Set(
      voice.lines.filter(({ endsAt }) => now - endsAt < 3 * MINUTE).map(({ userId }) => userId)
    );
    const next = [
      ...new Set([...voice.memberIds.filter((id) => talking.has(id) && id !== myId()), ...inside])
    ];
    if (next.join() !== voice.memberIds.join()) {
      change((v) => void (v.memberIds = next));
      peopleIn('discord', others(next));
    }
    const spokenLast = voice.lines.findLast(({ userId }) => userId === myId())?.at ?? voice.since;
    const quiet = now - (voice.lines.at(-1)?.endsAt ?? voice.since);
    // They keep talking while the player listens, with longer pauses the longer the player says nothing.
    const pause = clamp((now - spokenLast) / 12, 4 * SECOND, 90 * SECOND);
    if (
      next.length &&
      !voice.thinking &&
      // The player has gone to the phone, or is in the middle of a sentence.
      inRoom('discord') &&
      !earState.get().words &&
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
  listenAndTalk();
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

async function callTurn(state: VoiceState, wanted = (): boolean => true): Promise<void> {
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
            .join(
              '\n'
            )}${silences ? '\n(nobody has said a word for a while, but the line is open)' : ''}\n</said>`
    ].join('\n'),
    schema: z.object({
      answers: z.boolean(),
      lines: z.array(z.string()).describe('1 to 3 turns, empty if they do not pick up'),
      ends: z.boolean()
    })
  });
  const { voice } = live.get();
  if (voice?.channelId !== channel.id || voice.since !== state.since || !wanted()) return;
  if (ringing && !answers) return;
  if (ringing) {
    change((v) => void (v.call = 'connected'));
    if (!voice.muted) openMicrophone('discord', true);
  }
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
      if (voice?.channelId !== channelId) return;
      const left = voice.call === 'ringing' ? 0 : (voice.lines.at(-1)?.endsAt ?? 0) - clock.now();
      // Their voice is slower than planned: they are still saying goodbye.
      if (left > 0) return { retryIn: left + SECOND };
      hangUp();
    }),
    // People talk at the speed of people, however fast the days go by.
    holdTime('discord', () => (live.get().voice ? { why: 'You are in a voice channel on Discord' } : null)),
    leaveVoice
  ];
}
