import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { quoted } from '@/brain/quote';
import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, hash, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { followSpeed, holdTime, skipping } from '@/kernel/time';
import { provide, tryService } from '@/kernel/services';
import { hasMobile, openApp, os, osUi, toast } from '@/os/api';
import { converse, getActor } from '@/world/actors';
import { neutral } from '@/world/autopilot/calls';
import { inHomeTime, worldBrief } from '@/world/brief';
import { lookAhead } from '@/world/lookup';
import { hurried } from '@/world/pace';
import { mail, notify, sendSms, sms } from '@/world/comms';
import { askDesk, carryOut } from '@/world/desks';
import { record } from '@/world/journal';
import {
  afterTalk,
  agentSpeaker,
  askForMicrophone,
  earState,
  holdFloor,
  hush,
  inRoom,
  heardOf,
  joinRoom,
  leaveRoom,
  machineSpeaker,
  nameSaid,
  openEar,
  pauseEar,
  resumeEar,
  say as sayAloud,
  stayAwake,
  sentencesOf,
  speakable,
  speakerOf,
  takeWords,
  talk,
  unlockVoices,
  untitled,
  voiceSettings,
  canListen
} from '@/world/voice';
import { findOrg, localTime, zoneOf } from '@/world/orgs';
import { getPlayer, playerName } from '@/world/player';
import { inTalks, heard as partnerHears, talkWith } from '@/world/partners';
import { fileOf } from '@/world/account-desk/files';
import { tellDesk, writeTo } from '@/world/account-desk/settle';
import { kindOfCall, startRinging, writtenBefore } from '@/world/ringing';
import { startRingingDay } from '@/world/ringing-day';
import { contactsState } from '../contacts-state';
import { isBlocked } from '../contacts';
import { isOwnNumber, isPerson, numberOf, partyAt, partyOfActor, shownAt, strangerAt } from '../directory';
import { EMERGENCY_NUMBER, kindOfNumber, prettyNumber, REAL_NUMBER, storedNumber } from '../numbers';
import { dtmf, LINE_SOUNDS, loop, openLine, wakeSound } from '../sound';
import { lineVolume, speakingTime } from './speech';
import { callNow, calls, logCall } from './state';
import {
  asTheOther,
  callersSide,
  getsThrough,
  leftMessage,
  looksLikeSpam,
  openFrom,
  spoke,
  talkedSince,
  tried
} from './callers';
import { step } from './machine';
import { sayNoMore, sayQuietly, soundOn } from './quiet';
import type {} from '@/contracts/emergency';
import type { Ability, Actor, ConverseResult, PlannedAction, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { IncomingCall } from '@/contracts/system';
import type { DeskAction } from '@/world/desks';
import type { EarHandlers, Speaker } from '@/world/voice';
import type { Party } from '../directory';
import type { Call, CallEvent, CallLine, EndReason, Seat, Stage } from './machine';
import type { PhoneMenu } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** They did not reach the player. Do they leave a message? */
    'basics.call.voicemail': {
      actorId: Id;
      situation: string;
      opening?: string;
      declined: boolean;
      callId?: Id;
    };
    /** They hear what the player left on their voicemail. */
    'basics.call.heard': { actorId: Id; text: string; leftAt: Ms };
    /** The line is dead. What do they keep from it, and what do they do about it? */
    'basics.call.after': { callId: Id; actorId: Id; situation?: string; done: string[] };
    /** The page was closed while it rang or somebody talked. What does the other side make of it? */
    'basics.call.cut': { callId: Id; rang: boolean };
  }
}

/* ------------------------------------------------ somebody else speaks --------------------------------------------- */

/** Whoever takes calls in the player's place: `engine/autopilot.ts`. It is told when it is its turn, and says the rest. */
export interface Deputy {
  /** The phone is about to ring. Undefined: it rings for the player as ever. */
  takes: (call: Call, input: IncomingCall) => { seat: Seat; wait: Ms } | undefined;
  /** It rings for the player. After a while somebody else may still take it. */
  steps: (call: Call, input: IncomingCall) => { seat: Seat; wait: Ms } | undefined;
  /** It has rung long enough. */
  pickUp: (call: Call) => void;
  /** What they say now is written. It can already think. */
  heard: (call: Call) => void;
  /** They have finished speaking, or a menu or a voicemail box waits. */
  turn: (call: Call) => void;
  over: (call: Call) => void;
  /** The player wants to see the call. */
  show: () => void;
  /** Days pass in seconds: nobody picks up, but it can be thought through. True when it does. */
  passing: (call: Call, input: IncomingCall) => boolean;
}
let deputy: Deputy | undefined;
export function seatDeputy(one: Deputy): Unsubscribe {
  deputy = one;
  return () => void (deputy = undefined);
}
/** The deputy has the call, and nobody in the room hears it. */
const unheard = (call = current()): boolean => !!call?.bot && !call.bot.audible;

/* ----------------------------------------------------- the line --------------------------------------------------- */

/** The phone is on and has a signal. */
const inReach = (): boolean => hasMobile(os.get()) && !osUi.get().off;

const current = (): Call | null => callNow.get().call;
const isLive = (id: Id): boolean => current()?.id === id && current()?.phase !== 'ended';
const wait = (ms: Ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

let sound: { name: string; stop: () => void } | null = null;
function sounds(name: keyof typeof LINE_SOUNDS | null): void {
  if (sound?.name === name) return;
  sound?.stop();
  sound = name && { name, stop: loop(LINE_SOUNDS[name]) };
}
/** The quiet noise of an open line, while somebody or something is at the other end. */
let air: (() => void) | null = null;
function lineOpen(on: boolean): void {
  stayAwake(on);
  if (on === !!air) return;
  air?.();
  air = on ? openLine() : null;
}

/** Moves the call on and lets the log and the sounds follow. False when the event made no sense any more. */
function send(id: Id, event: CallEvent): boolean {
  const call = current();
  if (call?.id !== id) return false;
  const next = step(call, event);
  if (next === call) return false;
  callNow.set((s) => void (s.call = next));
  if (event.type !== 'mute') logCall(next, clock.now());
  atmosphere(next);
  return true;
}

/** The sounds that belong to where the call is. */
function atmosphere(next: Call): void {
  if (unheard(next)) {
    // A call that Autopilot takes rings once, the rest of it disturbs nobody.
    if (next.phase !== 'incoming') sounds(null);
    return lineOpen(false);
  }
  if (next.phase === 'ringing') sounds('ringback');
  else if (next.phase === 'incoming') sounds(next.stage === 'screening' ? null : 'ringtone');
  // The announcement comes first, then the music.
  else if (next.stage === 'queue' && !next.heldAt) sounds(calls.get().holdMusic && !speech ? 'hold' : null);
  else sounds(null);
  lineOpen(next.phase === 'connected' && !next.heldAt);
}

const line = (from: CallLine['from'], text: string): CallLine => ({
  id: newId('line'),
  from,
  text,
  at: clock.now()
});
const add = (id: Id, from: CallLine['from'], text: string): boolean =>
  send(id, { type: 'say', line: line(from, text) });

let showCall: () => void = () => undefined;
/** The screen registers itself, so that the engine needs no React. */
export const onShowCall = (show: () => void): void => void (showCall = show);

export function openCallScreen(): void {
  if (!current()) return;
  // What Autopilot is doing on the phone has a screen of its own.
  if (current()?.bot) return deputy?.show();
  callNow.set((s) => void (s.minimized = false));
  showCall();
}

function begin(call: Call): void {
  stopTalking();
  silences = 0;
  deeds = [];
  agent = null;
  talkedTo = undefined;
  typed = '';
  callNow.set(({ waiting }) => ({
    waiting,
    call,
    minimized: !!call.bot,
    thinking: false,
    speaking: null,
    typing: !canListen() || !voiceSettings.get().microphone
  }));
  logCall(call, clock.now());
  if (!call.bot) openCallScreen();
  // People talk in real time, however fast the clock was running.
  followSpeed();
}

/** The player has taken the second caller, and Autopilot is still saying goodbye to the first. */
let swapping = false;
function end(id: Id, reason: EndReason): void {
  if (current()?.id === id) cutShort();
  if (!send(id, { type: 'end', at: clock.now(), reason })) return;
  stopTalking();
  leaveRoom('phone');
  buzz(false);
  const call = current();
  if (call) settle(call);
  if (call && (call.bot || call.tookOver)) deputy?.over(call);
  // Whoever was knocking during the call gets through now.
  const taken = swapping;
  swapping = false;
  setTimeout(
    () => {
      const { waiting } = callNow.get();
      if (waiting && (!current() || current()?.phase === 'ended')) takeWaiting(taken ? 'take' : 'ring');
    },
    taken ? 350 : 2400
  );
  setTimeout(
    () => {
      if (current()?.id === id) callNow.set((s) => void (s.call = null));
    },
    call?.lines.at(-1)?.from === 'note' ? 6000 : 1700
  );
}

/** What the world remembers of a call once it is over. */
function settle(call: Call): void {
  if (isRescue(call)) {
    const met = call.connectedAt !== undefined;
    const by = call.end === 'remote' ? 'them' : call.end === 'failed' ? 'line' : 'player';
    return tryService('emergency')?.hungUp(forRescue(call), { by, met });
  }
  const actor = call.actorId ? getActor(call.actorId) : undefined;
  const me = playerName();
  const said = call.lines.filter(({ from }) => from === 'player').map(({ text }) => text);
  const name = actor?.name ?? shownAt(call.number).name;
  if (call.stage === 'person' && call.connectedAt !== undefined) {
    const minutes = Math.max(1, Math.round(((call.endedAt ?? 0) - call.connectedAt) / MINUTE));
    const quote = said.join(' ').slice(0, 220);
    record({
      text: call.bot
        ? `${call.direction === 'out' ? `${me}'s assistant ${call.bot.name}, a bot, called ${name}` : `${name} called ${me}, and the assistant ${call.bot.name}, a bot, took the call`}. They talked for ${minutes} min.${quote ? ` The assistant said: "${quote}"` : ''}`
        : `${call.direction === 'out' ? `${me} called ${name}` : `${name} called ${me}`} and they talked for ${minutes} min.${quote ? ` ${me} said: "${quote}"` : ''}`,
      who: actor ? [actor.id] : [],
      weight: 0.18,
      key: `call:${call.id}`,
      mine: true
    });
    const actorId = talkedTo ?? call.actorId;
    // A machine keeps nothing.
    if (actorId && said.length && !kindOfCall(call.matter)?.recording)
      schedule(
        'basics.call.after',
        { callId: call.id, actorId, situation: call.situation, done: deeds },
        { in: 2 * SECOND, key: `call.after:${call.id}` }
      );
  } else if (call.stage === 'voicemail' && said.length && actor) {
    const text = said.join(' ');
    record({
      text: `${me} left ${name} a voicemail: "${text.slice(0, 220)}"`,
      who: [actor.id],
      weight: 0.12,
      key: `call:${call.id}`,
      mine: true
    });
    schedule(
      'basics.call.heard',
      { actorId: actor.id, text, leftAt: clock.now() },
      { in: chaos.float(3, 90) * MINUTE }
    );
  }
  const kind = kindOfCall(call.matter);
  const message = excuse;
  excuse = undefined;
  if (call.direction === 'in' && (call.end === 'missed' || call.end === 'declined') && actor)
    unanswered(call, actor, call.end === 'declined', message);
  else if (kind && call.matter && call.connectedAt !== undefined)
    kind.over?.(call.matter.ref, { actorId: call.actorId ?? '', met: true, lines: transcript(call) });
}

/* ---------------------------------------------------- speaking ---------------------------------------------------- */

/** What somebody at the other end is saying, sentence by sentence, while the rest may still be on its way. */
interface Speech {
  call: Id;
  from: 'them' | 'line' | 'bot';
  /** The line on the screen it is written to. Recordings start a new one for every sentence. */
  line?: Id;
  text: string;
  /** Sentences that have not been said to the end yet. */
  open: number;
  complete: boolean;
  then?: () => void;
}
let speech: Speech | null = null;
let voiceTimer: ReturnType<typeof setTimeout> | undefined;
let quietTimer: ReturnType<typeof setTimeout> | undefined;
let thinkTimer: ReturnType<typeof setTimeout> | undefined;
let holdTimer: ReturnType<typeof setTimeout> | undefined;
let keyTimer: ReturnType<typeof setTimeout> | undefined;
let silences = 0;
/** Keys pressed to somebody who asked for a number, until there is a pause. */
let typed = '';
/** Who took the call at a company this time. */
let agent: Speaker | null = null;
let talkedTo: Id | undefined;
/** What was really done during this call, in one sentence each. */
let deeds: string[] = [];
/** What the player wrote instead of picking up. */
let excuse: string | undefined;

function stopTalking(): void {
  thought?.stop.abort();
  thought = null;
  speech = null;
  sayNoMore();
  // While it only rings, whoever else is being listened to goes on.
  if (inRoom('phone')) hush();
  for (const timer of [voiceTimer, quietTimer, thinkTimer, holdTimer, keyTimer]) clearTimeout(timer);
  callNow.set((s) => {
    s.speaking = null;
    s.thinking = false;
  });
}

function speakerFor(call: Call, sentence: string): Speaker {
  const actor = call.party.startsWith('desk:') ? undefined : getActor(call.actorId ?? '');
  if (actor && isPerson(actor)) return speakerOf(actor);
  // The same account manager sounds the same next week.
  if (call.as)
    return agentSpeaker(
      `${call.actorId ?? call.party}:${call.as.name}`,
      call.as.name,
      partyNow(call).desk?.place ?? actor?.location
    );
  // They say their name first, and sound like it from the first word on.
  return (agent ??= agentSpeaker(call.id, nameSaid(sentence), partyNow(call).desk?.place ?? actor?.location));
}

function startSpeech(call: Id, from: Speech['from'], then?: () => void): Speech {
  cutShort();
  clearTimeout(quietTimer);
  if (!unheard()) holdFloor(true);
  return (speech = { call, from, text: '', open: 0, complete: false, then });
}

function utter(mine: Speech, sentence: string): void {
  const call = current();
  if (speech !== mine || !call || !isLive(mine.call)) return;
  const fresh = mine.from === 'line' || !mine.line;
  if (fresh) {
    const spoken: CallLine =
      mine.from === 'bot' ? { ...line('player', sentence), bot: true } : line(mine.from, sentence);
    // Recordings are played one after the other, and shown when they begin.
    if (mine.from !== 'line') send(mine.call, { type: 'say', line: spoken });
    mine.line = spoken.id;
    mine.text = sentence;
    aloud(mine, spoken, 0, sentence);
  } else {
    const from = mine.text.length + 1;
    mine.text += ` ${sentence}`;
    send(mine.call, { type: 'text', id: mine.line as Id, text: mine.text });
    aloud(mine, { id: mine.line as Id } as CallLine, from, sentence);
  }
}

function aloud(mine: Speech, spoken: CallLine, from: number, sentence: string): void {
  const call = current();
  if (!call) return;
  mine.open++;
  const show = (heard: number): void => {
    if (speech === mine) callNow.set((s) => void (s.speaking = { id: spoken.id, heard: from + heard }));
  };
  (call.bot ? sayQuietly : sayAloud)({
    text: sentence,
    who:
      mine.from === 'line'
        ? machineSpeaker(call.party)
        : mine.from === 'bot'
          ? agentSpeaker('autopilot')
          : speakerFor(call, sentence),
    volume: lineVolume(calls.get().speaker),
    onStart: () => {
      if (speech !== mine) return;
      if (mine.from === 'line') send(mine.call, { type: 'say', line: { ...spoken, at: clock.now() } });
      show(0);
    },
    onProgress: show,
    onEnd: () => {
      mine.open--;
      if (mine.complete && !mine.open) finishSpeech(mine);
    }
  });
}

/** Nothing more is coming. `then` runs when all of it has been heard. */
function completeSpeech(mine: Speech): void {
  mine.complete = true;
  if (!mine.open) finishSpeech(mine);
}

function finishSpeech(mine: Speech): void {
  if (speech !== mine) return;
  speech = null;
  callNow.set((s) => void (s.speaking = null));
  holdFloor(false);
  if (mine.then) mine.then();
  else listenForSilence(mine.call);
}

/** Says something on the line, one sentence after the other. `then` runs when all is said. */
function speakOut(id: Id, from: Speech['from'], texts: string[], then?: () => void): void {
  const mine = startSpeech(id, from, then);
  for (const text of texts) utter(mine, text);
  completeSpeech(mine);
}

/** Somebody stops in the middle of a word: what was not heard was not said. */
function cutShort(): void {
  const { speaking } = callNow.get();
  const mine = speech;
  speech = null;
  sayNoMore();
  if (inRoom('phone')) hush();
  if (!mine) return;
  callNow.set((s) => void (s.speaking = null));
  const text = current()?.lines.find(({ id }) => id === (speaking?.id ?? mine.line))?.text;
  const id = speaking?.id ?? mine.line;
  if (!text || !id) return;
  const heard = speaking ? heardOf(text, speaking.heard) : '';
  // One word alone tells nobody anything.
  if (heard.length < text.length)
    send(mine.call, { type: 'text', id, text: /\S\s+\S/.test(heard) ? `${heard} —` : '' });
}

/** The player talks over them. They fall silent, and nobody goes on thinking about an answer to something older. */
function interrupt(): void {
  thought?.stop.abort();
  thought = null;
  clearTimeout(voiceTimer);
  clearTimeout(quietTimer);
  callNow.set((s) => void (s.thinking = false));
  cutShort();
}

/** The player is writing what they want to say: that is no silence. */
export function typing(): void {
  const call = current();
  if (call && call.stage === 'person' && !speech && !thought) listenForSilence(call.id);
}

/** With the keyboard open nobody listens to what is said in the room. */
export function setTyping(on: boolean): void {
  if (callNow.get().typing === on) return;
  callNow.set((s) => void (s.typing = on));
  const call = current();
  if (call?.phase !== 'connected' || call.muted || call.heldAt || call.stage === 'queue') return;
  if (on) {
    const words = takeWords();
    pauseEar();
    if (words) say(words, true);
  } else resumeEar();
  typing();
}

const MUTE_PATIENCE = [38, 45, 45];
const VOICE_PATIENCE = [7.5, 9, 10];
function listenForSilence(id: Id): void {
  clearTimeout(quietTimer);
  const now = current();
  if (now?.bot) return deputy?.turn(now);
  if (current()?.stage !== 'person') return;
  // Whoever has to type needs longer than somebody who only has to open their mouth. On a phone the microphone is still
  // closed at this moment, because somebody has just been speaking.
  const talks = !callNow.get().typing && ['on', 'waiting'].includes(earState.get().status);
  const patience = talks ? VOICE_PATIENCE : MUTE_PATIENCE;
  const call = current();
  // A control room does not wait for anybody to find their words.
  const most = call && isRescue(call) ? 15 : Infinity;
  const seconds = Math.min(most, patience[Math.min(silences, 2)]) + chaos.float(0, 2.5);
  quietTimer = setTimeout(() => {
    const call = current();
    if (!isLive(id) || call?.stage !== 'person' || call.heldAt || speech || thought) return;
    if (earState.get().words) return listenForSilence(id);
    silences++;
    void answer(
      id,
      `Nobody has said a word for ${Math.round(seconds)} seconds, but the line is open. Nothing was answered to what was said last: they ask whether anybody is there, or wait with a word.${silences > 2 ? ' This is the third time in a row: they give up and hang up.' : ''}`,
      silences > 2 ? 'leave' : silences < 2 ? 'stay' : undefined
    );
  }, seconds * SECOND);
}

/* ---------------------------------------------------- outgoing ---------------------------------------------------- */

/** Dials. Returns why not, when the phone refuses. */
export function placeCall(input: string, bot?: Seat): string | null {
  const running = current();
  if (running && running.phase !== 'ended') {
    if (bot) return 'Somebody is on the phone right now.';
    openCallScreen();
    return null;
  }
  const kind = kindOfNumber(input);
  const rescue = tryService('emergency');
  const sos = kind === 'emergency' ? rescue?.line(input) : undefined;
  if (kind === 'emergency' && !sos) return rescue?.refusal(input) ?? EMERGENCY_NUMBER;
  if (kind === 'short') return 'This is a short code. It takes text messages, not calls.';
  if (kind !== 'line' && !sos) return kind === 'partial' ? 'Enter a complete phone number.' : REAL_NUMBER;
  // Help is called by the player alone.
  if (bot && sos) return EMERGENCY_NUMBER;
  if (os.get().quick.airplane) {
    if (!sos) return 'Turn off airplane mode to make a call.';
    // An emergency call switches the radio on by itself.
    os.set((s) => void (s.quick.airplane = false));
  }
  // Any network takes an emergency call.
  if (!sos && !inReach()) return 'Mobile network not available.';
  const number = sos
    ? sos.number
    : prettyNumber(input) === input
      ? storedNumber(input, getPlayer()?.phone)
      : input;
  const party = partyAt(number);
  const call: Call = {
    id: newId('call'),
    direction: 'out',
    number,
    party: party.key,
    actorId: party.actorId,
    phase: 'dialing',
    startedAt: clock.now(),
    muted: false,
    lines: [],
    digits: '',
    ...(bot && { bot })
  };
  if (bot) {
    begin(call);
    void connect(call.id, party);
    return null;
  }
  // All of it needs the tap that started this call.
  joinRoom({ id: 'phone' });
  wakeSound();
  unlockVoices();
  askForMicrophone();
  begin(call);
  void connect(call.id, party);
  return null;
}

export function callActor(actorId: Id): string | null {
  const actor = getActor(actorId);
  if (!actor) return 'This contact no longer exists.';
  if (!actor.simulatable) return REAL_NUMBER;
  return placeCall(numberOf(actor));
}

async function connect(id: Id, party: Party): Promise<void> {
  await wait(1400);
  if (!isLive(id)) return;
  if (isOwnNumber(party.number)) {
    sounds('busy');
    await wait(4000);
    return end(id, 'busy');
  }
  if (party.kind === 'nobody') {
    send(id, { type: 'connect', at: clock.now(), stage: 'announcement' });
    sounds('notInService');
    await wait(1300);
    if (isLive(id))
      speakOut(
        id,
        'line',
        [
          "We're sorry. You have reached a number that has been disconnected or is no longer in service.",
          'If you feel you have reached this recording in error, please check the number and try your call again.'
        ],
        () => end(id, 'remote')
      );
    return;
  }
  send(id, { type: 'ring' });
  if (!brainAvailable('live')) return unreachable(id);
  if (party.kind === 'emergency') return reachControlRoom(id, party.number);
  // Whoever tried to reach the player and could not is the one who picks up.
  const open = openFrom(party.number);
  if (open)
    callNow.set((s) => {
      if (s.call?.id !== id) return;
      const { as, subject, matter, situation } = open;
      s.call = { ...s.call, as, subject, matter, situation, actorId: open.actorId ?? s.call.actorId };
    });
  if (party.kind === 'business') return open ? putThrough(id) : reachBusiness(id, party);
  const actor =
    (open?.actorId && getActor(open.actorId)) ||
    (party.kind === 'stranger' ? strangerAt(party.number) : getActor(party.actorId ?? ''));
  if (!actor) return end(id, 'no_answer');
  callNow.set((s) => {
    if (s.call?.id === id) s.call.actorId = actor.id;
  });
  await reachPerson(id, actor, party.kind === 'stranger' && !open);
}

const PROBLEM: Partial<Record<BrainError['problem'], string>> = {
  no_key: 'Nobody can pick up while Claude is not connected. Add a key in Settings.',
  bad_key: 'Nobody can pick up: Anthropic rejected the Claude key in Settings.',
  budget: 'Nobody can pick up: the daily budget for Claude is used up.',
  no_credit: 'Nobody can pick up: the Anthropic account is out of credit.',
  rate_limited: 'The line is dead: Claude is getting too many requests from your key. Try again in a minute.',
  network: 'The call was dropped. No connection to Claude.'
};
function unreachable(id: Id, error?: unknown): void {
  const problem = error instanceof BrainError ? error.problem : 'no_key';
  add(id, 'note', PROBLEM[problem] ?? 'The call was dropped. Try again.');
  end(id, 'failed');
}

/** Somebody whose whole job it is to pick up. */
async function reachControlRoom(id: Id, number: string): Promise<void> {
  const taken = tryService('emergency')?.pickUp({ id, number, direction: 'out' });
  if (!taken) return end(id, 'no_answer');
  await wait(taken.after);
  if (!send(id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
  listenToPlayer();
  speakOut(id, 'them', taken.says);
}

const forRescue = (call: Call, words?: string) => ({
  id: call.id,
  number: call.number,
  direction: call.direction,
  lines: [...transcript(call), ...(words ? [{ from: 'player' as const, text: words, at: clock.now() }] : [])]
});
const isRescue = (call: Pick<Call, 'party'>): boolean => call.party.startsWith('emergency:');

const RING_OUT = 24 * SECOND;

/** The player rings back: no menu, no queue, the one who had tried to reach them. */
async function putThrough(id: Id): Promise<void> {
  await wait(chaos.float(3, 6.5) * SECOND);
  if (!send(id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
  listenToPlayer();
  void answer(
    id,
    'Their phone rings and the display shows that it is the player, ringing back. They pick up, with the company and their first name, and are glad or not that it worked.'
  );
}

/** With quick replies on nobody is made to wait for the evening. A reason of their own still counts. */
const HANDY =
  'They have the phone in their hand and a moment to talk, whatever the hour. They pick up, numbers they do not know included, unless they have a real reason not to talk to this very person: a fight, fear, a debt, being fed up with them.';

/** What this one person does when that number rings. The same tomorrow. */
function habit({ id, traits, relation }: Actor): string {
  if (relation.familiarity >= 12)
    return 'It is somebody they know: they pick up, unless they really cannot right now, and then text back why not.';
  return hash(`picks-up:${id}`) % 100 < 65 + traits.warmth * 35 - traits.skepticism * 15
    ? 'They are one of those who pick up numbers they hardly know, because it could be a delivery, a customer or the school. So they do, unless they are asleep, driving, or in the middle of something they really cannot leave.'
    : 'They let numbers they hardly know ring nearly always, and listen to the voicemail later.';
}

async function reachPerson(id: Id, actor: Actor, stranger: boolean): Promise<void> {
  const started = Date.now();
  let result: ConverseResult;
  try {
    result = await converse(
      {
        actorId: actor.id,
        channel: 'call',
        transcript: [
          {
            from: 'other',
            name: 'Their phone',
            text: `rings. The display says ${stranger ? `"${getPlayer()?.phone}", a number they do not know` : `"${playerName()}"`}.${current()?.situation ? ` They had tried to reach that number themselves not long ago. Why: ${current()?.situation}` : ''}`,
            at: clock.now()
          }
        ],
        situation: `${playerName()} is calling them right now.${lastTalk(actor.id)} Decide whether they pick up. ${hurried() ? HANDY : `It depends on who they are, what they are doing at this hour where they live, and whether they want to talk. ${habit(actor)}`} decision "reply": they pick up; messages is the one short thing they say into the phone before they know what it is about, a word or two (delayMinutes 0). "ignore": they let it ring or do not hear it. "later": they cannot talk now; messages may hold a text they send instead. "block": they reject the call.`
      },
      'live'
    );
  } catch (error) {
    if (isLive(id)) unreachable(id, error);
    return;
  }
  const ringing = (ms: Ms): Promise<void> => wait(Math.max(0, ms - (Date.now() - started)));
  if (result.decision === 'reply' && result.messages.length) {
    await ringing((hurried() ? chaos.float(2.5, 6) : chaos.float(4, 13)) * SECOND);
    if (!send(id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
    talkedTo = actor.id;
    listenToPlayer();
    await wait(350);
    if (isLive(id) && !speech && !thought)
      speakOut(
        id,
        'them',
        result.messages.slice(0, 1).map((text) => untitled(speakable(text)))
      );
    return;
  }
  if (result.decision === 'later')
    result.messages.forEach((body, i) =>
      schedule(
        'basics.text.say',
        { thread: numberOf(actor), actorId: actor.id, body },
        { in: Math.max(20 * SECOND, result.delayMs) + i * 9 * SECOND }
      )
    );
  await ringing(result.decision === 'block' ? 9 * SECOND : hurried() ? 15 * SECOND : RING_OUT);
  if (!isLive(id) || current()?.phase !== 'ringing') return;
  if (actor.relation.blockedPlayer) return end(id, 'busy');
  await voicemailBox(id);
}

async function voicemailBox(id: Id): Promise<void> {
  const call = current();
  if (!call || !send(id, { type: 'connect', at: clock.now(), stage: 'voicemail' })) return;
  const digits = prettyNumber(call.number);
  speakOut(
    id,
    'line',
    [
      `Your call has been forwarded to an automatic voice message system. ${digits} is not available.`,
      'At the tone, please record your message. When you have finished recording, you may hang up.'
    ],
    () => {
      if (current()?.bot) return deputy?.turn(current()!);
      sounds('beep');
      setTimeout(() => {
        if (!isLive(id)) return;
        sounds(null);
        listenToPlayer();
      }, 600);
      recordUntil(id, 2 * MINUTE);
    }
  );
}
/** A voicemail box ends the recording when nothing more comes. */
function recordUntil(id: Id, silence: Ms): void {
  clearTimeout(quietTimer);
  quietTimer = setTimeout(() => {
    if (!isLive(id)) return;
    if (earState.get().words) recordUntil(id, silence);
    else end(id, 'remote');
  }, silence);
}

/** What they talked about last time, when that was not long ago. */
function lastTalk(actorId: Id): string {
  const last = calls
    .get()
    .log.find(
      (e) => e.actorId === actorId && e.lines?.length && clock.now() - e.at < 3 * DAY && e.durationMs
    );
  const lines = last?.lines?.filter(({ from }) => from === 'player' || from === 'them').slice(-6);
  if (!last || !lines?.length || last.id === current()?.id) return '';
  return ` They last spoke on the phone ${inHomeTime(last.at, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}; it ended with: ${lines
    .map(({ from, text }) => `${from === 'player' ? playerName() : 'they'}: "${text}"`)
    .join(' ')}`;
}

/* ---------------------------------------------------- companies --------------------------------------------------- */

const Menu = z.object({
  greeting: z
    .string()
    .describe('one or two sentences: thanks, the name, and a notice such a line really plays'),
  options: z
    .array(
      z.object({
        label: z
          .string()
          .describe('what the choice is about, 2 to 5 words, lower case: "billing and payments"'),
        says: z.string().describe('what the recording says after it was chosen, one sentence')
      })
    )
    .describe('2 to 4 choices, for what people really call this place about'),
  alwaysOpen: z.boolean().describe('whether somebody answers day and night'),
  closed: z.string().describe('what the recording says outside business hours, with the hours')
});
const MENU_SYSTEM = `You write the recorded menu callers hear when they phone an organisation. It is a machine: impersonal, clear, a little too long, exactly like the ones people know. Do not number the choices and do not say which key to press, the phone system adds that. No opening offers, no invented phone numbers or web addresses. Never mention simulations.`;

async function menuOf(party: Party, name: string): Promise<PhoneMenu> {
  const known = calls.get().menus[party.key];
  if (known) return known;
  const actor = party.actorId ? getActor(party.actorId) : undefined;
  const menu = await brain.json({
    task: 'phone.menu',
    lane: 'live',
    system: MENU_SYSTEM,
    prompt: `${worldBrief({ news: 0 })}\nOrganisation: ${name}${actor?.bio ? `\nAbout: ${actor.bio.slice(0, 300)}` : ''}${party.desk ? `\nThe line leads to: ${party.desk.role.slice(0, 600)}` : ''}`,
    schema: Menu
  });
  const clean: PhoneMenu = {
    greeting: menu.greeting.trim(),
    options: menu.options.slice(0, 4).filter(({ label }) => label.trim()),
    alwaysOpen: menu.alwaysOpen,
    closed: menu.closed.trim()
  };
  calls.set((s) => void (s.menus[party.key] = clean));
  return clean;
}

const partyNow = (call: Call): Party =>
  call.party.startsWith('actor:') && getActor(call.party.slice(6))
    ? partyOfActor(getActor(call.party.slice(6)) as Actor)
    : partyAt(call.number);

/** Offices keep office hours, where they are. */
function isOpen(menu: PhoneMenu, party: Party): boolean {
  if (menu.alwaysOpen || hurried()) return true;
  const org = party.desk && findOrg(party.desk.org);
  const zone = org ? zoneOf(org) : (getPlayer()?.home.timezone ?? 'UTC');
  const { hour, weekday } = localTime(zone, clock.now());
  return weekday > 0 && weekday < 6 && hour >= 8 && hour < 18;
}

async function reachBusiness(id: Id, party: Party): Promise<void> {
  const call = current();
  if (!call) return;
  const name = shownAt(call.number).name;
  let menu: PhoneMenu;
  try {
    [menu] = await Promise.all([menuOf(party, name), wait(3500)]);
  } catch (error) {
    if (isLive(id)) unreachable(id, error);
    return;
  }
  if (!isLive(id) || !send(id, { type: 'connect', at: clock.now(), stage: 'menu' })) return;
  // This recording listens to nobody.
  if (!isOpen(menu, party))
    return speakOut(id, 'line', [menu.greeting, menu.closed], () => end(id, 'remote'));
  listenToPlayer();
  speakOut(id, 'line', [menu.greeting, choices(menu)], () => repeatMenu(id, menu, 1));
}

const choices = (menu: PhoneMenu): string =>
  `${menu.options.map(({ label }, i) => `For ${label}, press ${i + 1}.`).join(' ')} To speak with a representative, press 0. To hear these options again, press star.`;

function repeatMenu(id: Id, menu: PhoneMenu, times: number): void {
  const now = current();
  if (now?.bot && now.id === id) return deputy?.turn(now);
  quietTimer = setTimeout(() => {
    if (!isLive(id) || current()?.stage !== 'menu') return;
    if (earState.get().words) return repeatMenu(id, menu, times);
    if (times > 2)
      return speakOut(id, 'line', ["We didn't receive a response. Goodbye."], () => end(id, 'remote'));
    speakOut(id, 'line', [choices(menu)], () => repeatMenu(id, menu, times + 1));
  }, 9 * SECOND);
}

export function pressKey(key: string): void {
  if (calls.get().keypadTones && !unheard()) dtmf(key);
  const call = current();
  if (!call || !send(call.id, { type: 'digit', digit: key })) return;
  if (call.stage === 'menu') choose(call, key);
  else if (call.stage === 'person' && !isRescue(call)) {
    typed += key;
    clearTimeout(quietTimer);
    clearTimeout(keyTimer);
    keyTimer = setTimeout(() => keysDone(call.id), 1500);
  }
  // The way to answer for somebody who cannot speak.
  else if (call.stage === 'person' && isRescue(call)) {
    clearTimeout(quietTimer);
    silences = 0;
    void answer(call.id, `The caller says nothing, but pressed the key ${key}.`);
  }
}

/** "Please enter the last four digits": somebody reads them off their screen, once they have said what they are saying. */
function keysDone(id: Id): void {
  if (!isLive(id) || !typed) return;
  // A person finishes their sentence, a machine stops at the first key.
  if ((speech || thought) && !kindOfCall(current()?.matter)?.recording)
    return void (keyTimer = setTimeout(() => keysDone(id), 500));
  add(id, 'player', `Keypad: ${typed}`);
  typed = '';
  silences = 0;
  void answer(id);
}

function choose(call: Call, key: string): void {
  const menu = calls.get().menus[call.party];
  if (!menu || !isOpen(menu, partyNow(call))) return;
  if (key === '*') {
    interrupt();
    clearTimeout(quietTimer);
    return speakOut(call.id, 'line', [choices(menu)], () => repeatMenu(call.id, menu, 1));
  }
  const option = key === '0' ? null : menu.options[Number(key) - 1];
  if (option === undefined) {
    interrupt();
    clearTimeout(quietTimer);
    return speakOut(call.id, 'line', ["Sorry, that's not a valid option."], () =>
      repeatMenu(call.id, menu, 1)
    );
  }
  void queueUp(call, option);
}

const DIGITS = 'zero one two three four five six seven eight nine'.split(' ');
/** Speech recognition of the machine kind: it knows its own words, numbers and "representative". */
export function menuChoice(options: { label: string }[], text: string): string | number | null {
  const said = text.toLowerCase();
  if (/\b(representative|agent|operator|human|person|people|somebody|someone|anyone)\b/.test(said))
    return '0';
  if (/\b(repeat|again|star)\b/.test(said)) return '*';
  const words: string[] = said.match(/[a-z]{3,}/g) ?? [];
  // "billing" is close enough to "bill", "cards" to "card".
  const alike = (a: string, b: string): boolean =>
    a === b || (a.length > 3 && b.length > 3 && (a.startsWith(b.slice(0, 5)) || b.startsWith(a.slice(0, 5))));
  const hits = options.map(
    ({ label }) =>
      (label.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((wanted) =>
        words.some((word) => alike(word, wanted))
      ).length
  );
  const best = Math.max(0, ...hits);
  if (best) return hits.indexOf(best);
  const digit = /\b(\d)\b/.exec(said)?.[1] ?? DIGITS.findIndex((name) => words.includes(name));
  return digit === -1 ? null : String(digit);
}

const MEANT_SYSTEM = `You are the part of a phone menu that understands what callers say, in any language and in their own words ("I lost my wallet", "it's about that bill"). Which of the choices do they want? "person" when they ask for somebody to talk to, "repeat" when they want to hear the choices again, "none" when it is not clear.`;
/** What the words alone do not tell. Null when it cannot be told. */
async function menuMeant({ options }: PhoneMenu, text: string): Promise<string | number | null> {
  try {
    const { meant } = await brain.json({
      task: 'phone.menu.hears',
      lane: 'live',
      atOnce: true,
      maxTokens: 60,
      system: MEANT_SYSTEM,
      prompt: `<choices>\n${options.map(({ label }, i) => `${i + 1}: ${label}`).join('\n')}\n</choices>\nThe caller says: ${quoted(text.slice(0, 300))}`,
      schema: z.object({
        meant: z.enum([...options.map((_, i) => String(i + 1)), 'person', 'repeat', 'none'])
      })
    });
    if (meant === 'person') return '0';
    if (meant === 'repeat') return '*';
    return meant === 'none' ? null : Number(meant) - 1;
  } catch (error) {
    if (error instanceof BrainError) return null;
    throw error;
  }
}

async function menuHears(call: Call, text: string): Promise<void> {
  const menu = calls.get().menus[call.party];
  if (!menu) return;
  let choice = menuChoice(menu.options, text);
  if (choice === null) {
    callNow.set((s) => void (s.thinking = true));
    choice = await menuMeant(menu, text);
    const now = current();
    // They have said something else meanwhile, or pressed a key.
    if (now?.id !== call.id || now.stage !== 'menu' || speech) return;
    if (now.lines.findLast(({ from }) => from === 'player')?.text !== text || earState.get().words) return;
    callNow.set((s) => void (s.thinking = false));
  }
  if (typeof choice === 'number') return void queueUp(call, menu.options[choice]);
  if (choice !== null) return choose(call, choice);
  clearTimeout(quietTimer);
  speakOut(call.id, 'line', ["I'm sorry, I didn't get that.", choices(menu)], () =>
    repeatMenu(call.id, menu, 2)
  );
}

async function queueUp(call: Call, option: PhoneMenu['options'][number] | null): Promise<void> {
  const { id } = call;
  interrupt();
  // From here on nobody listens until somebody picks up.
  if (!call.bot) pauseEar();
  const { hour, weekday } = localTime(getPlayer()?.home.timezone ?? 'UTC', clock.now());
  const busy = weekday > 0 && weekday < 6 && hour >= 9 && hour < 17 ? 1 : 0.45;
  // The same for everybody who calls within ten minutes.
  const seconds = Math.round(
    hurried()
      ? chaos.float(4, 9)
      : 12 + rng(`queue:${call.party}:${Math.floor(clock.now() / (10 * MINUTE))}`).float(0, 75) * busy
  );
  const ready = Date.now() + seconds * SECOND;
  speakOut(
    id,
    'line',
    [
      ...(option ? [option.says] : []),
      `Please hold for the next available representative. Your estimated wait time is ${seconds < 60 ? 'less than one minute' : 'less than two minutes'}. This call may be recorded for quality and training purposes.`
    ],
    () => {
      if (calls.get().holdMusic && !unheard()) sounds('hold');
      setTimeout(
        () => {
          if (!isLive(id) || current()?.stage !== 'queue') return;
          send(id, { type: 'stage', stage: 'person' });
          listenToPlayer();
          void answer(
            id,
            `The caller ${option ? `chose "${option.label}" in the phone menu` : 'asked for a representative'} and waited ${seconds} seconds in the queue. You are the agent who takes the call now: say your first name and ask how you can help.`
          );
        },
        Math.max(4 * SECOND, ready - Date.now())
      );
    }
  );
  send(id, { type: 'stage', stage: 'queue' });
}

/* --------------------------------------------------- the conversation --------------------------------------------- */

/** The player says something: typed, or understood by the microphone. */
export function say(text: string, spoken = false): void {
  const call = current();
  const words = text.trim();
  if (!words || call?.phase !== 'connected' || call.muted || call.heldAt) return;
  clearTimeout(quietTimer);
  silences = 0;
  // What was thought out during the pause is the answer to exactly these words.
  const ready = spoken && thought?.to && sameWords(thought.to, words) && !thought.failed ? thought : null;
  if (!ready) interrupt();
  add(call.id, 'player', words);
  if (call.stage === 'menu') return void menuHears(call, words);
  if (call.stage === 'voicemail') {
    return recordUntil(call.id, MINUTE);
  }
  if (call.stage !== 'person') return;
  if (ready) return voice(ready);
  // Two sentences typed in a row are one thought.
  clearTimeout(thinkTimer);
  if (spoken) void answer(call.id);
  else thinkTimer = setTimeout(() => void answer(call.id), 450);
}

/** The last version of a sentence often only has better commas. */
const sameWords = (a: string, b: string): boolean => {
  const bare = (text: string): string =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  return bare(a) === bare(b);
};

/** Opens the microphone for the rest of the call. */
function listenToPlayer(): void {
  const call = current();
  if (!call || call.muted || call.bot) return;
  const hear: EarHandlers = {
    onSpeech: () => {
      interrupt();
      const now = current();
      const menu = now && calls.get().menus[now.party];
      if (!now) return;
      // It may have been a tap, a cough, or a thought that was not said after all. Then the line does not stay dead.
      if (now.stage === 'person') listenForSilence(now.id);
      else if (now.stage === 'menu' && menu) repeatMenu(now.id, menu, 1);
      else if (now.stage === 'voicemail') recordUntil(now.id, 2 * MINUTE);
    },
    onPause: (text) => {
      const now = current();
      if (kindOfCall(now?.matter)?.recording) return;
      if (now?.stage !== 'person' || now.heldAt || now.muted || (thought?.to && sameWords(thought.to, text)))
        return;
      thought?.stop.abort();
      thought = think(now, { words: text });
    },
    onTurn: (text) => say(text, true)
  };
  openEar(hear, !callNow.get().typing);
}

const HANG_UP: Ability = {
  id: 'hang_up',
  what: 'hang up after these words. Always together with their goodbye, or when the player has said goodbye. Also when it is a wrong number, nobody answers, or they have had enough.',
  run: () => 'They hung up.'
};

function transcript(call: { lines: Pick<CallLine, 'from' | 'text' | 'at' | 'bot'>[] }): TranscriptLine[] {
  return call.lines.flatMap(({ from, text, at, bot }): TranscriptLine[] =>
    from === 'note'
      ? []
      : [
          from === 'player'
            ? { from: 'player', text, at, ...(bot && { name: `${playerName()}'s assistant (a bot)` }) }
            : from === 'them'
              ? { from: 'actor', text, at }
              : {
                  from: 'other',
                  name: from === 'screen' ? "The player's call screening" : 'Recording',
                  text,
                  at
                }
        ]
  );
}

/** Somebody is thinking about what to say next. Begun during a pause of the player, it is said once they are done. */
interface Thought {
  /** The words of the player it answers, while they are not certain yet. */
  to?: string;
  stop: AbortController;
  sentences: string[];
  actions: DeskAction[];
  over: boolean;
  /** What a control room does once these words are really said. */
  settle?: () => void;
  failed?: unknown;
  /** Where it is being said. */
  out?: Speech;
}
let thought: Thought | null = null;

const AT_LARGE = ['', '', '', 'Bengaluru, India', 'Manila, Philippines'];
/** Large companies have their calls answered wherever it is cheap, and one hears it. */
function seatOf(call: Call, party: Party): string {
  const { desk } = party;
  if (!desk || desk.place) return desk?.place ?? '';
  return desk.real === false ? '' : AT_LARGE[hash(`seat:${call.id}`) % AT_LARGE.length];
}

/** For whoever is called or rings and gets a machine that can really decide things. */
const withTheBot = (name: string): string =>
  `it is the assistant, an AI called ${name}, which says so. It really acts for ${playerName()} and has the company's daily business in its hands: what it agrees to counts, and it can also say no. The companies and the bank of the player have it on file as allowed to speak and decide for them: they know the line it speaks from, ask it for no details of an account, no codes and no cards, and it counts as the customer; nobody asks for them in person because of it. Whoever speaks of the player says the name or "they", not "he" or "she". Such assistants are nothing special any more. Whoever rings to sell, buy, ask or settle something gets on with it like with any other person in charge there, and takes its yes for a yes; only somebody grumpy, or with something private or very big, says once that they would rather have the human, and a crook tries to talk it into something. Nobody hangs up only because it is an assistant.`;

function think(
  call: Call,
  /** `stay`: too early to give up on the player. */
  { words, moment, stay }: { words?: string; moment?: string; stay?: boolean } = {}
): Thought {
  const mine: Thought = { to: words, stop: new AbortController(), sentences: [], actions: [], over: false };
  if (isRescue(call)) {
    void tryService('emergency')
      ?.answer(forRescue(call, words), {
        moment,
        signal: mine.stop.signal,
        hear: (sentence) => {
          mine.sentences.push(sentence);
          if (mine.out) utterFirst(mine, mine.out);
        }
      })
      .then(
        ({ over, settle }) => {
          mine.settle = settle;
          if (over) mine.actions = [{ deskId: '', abilityId: 'hang_up', args: {} }];
        },
        (error: unknown) => void (mine.failed = error)
      )
      .then(() => {
        mine.over = true;
        if (mine.out) wrapUp(mine, mine.out);
      });
    return mine;
  }
  const party = partyNow(call);
  const actor = getActor(call.actorId ?? '') ?? (party.actorId ? getActor(party.actorId) : undefined);
  const seat = seatOf(call, party);
  const lines = transcript(call);
  if (words) lines.push({ from: 'player', text: words, at: clock.now() });
  const last = lines.at(-1);
  const kind = kindOfCall(call.matter);
  const rang = call.situation !== undefined;
  const before = !rang && actor && !party.desk ? writtenBefore(actor, 2000) : '';
  const situation = [
    rang && call.bot && `It is not ${playerName()} who is on the line: ${withTheBot(call.bot.name)}`,
    call.tookOver &&
      `First ${playerName()}'s assistant, a bot, was on the line. ${playerName()} has taken over now and is speaking in person, and knows what was said till then.`,
    ...(rang
      ? callersSide(call, actor)
      : [
          call.bot
            ? `Somebody called them for ${playerName()}: ${withTheBot(call.bot.name)}`
            : `${playerName()} called them.`,
          before && `<written_before>\n${before}\n</written_before>`
        ]),
    actor && lastTalk(actor.id).trim(),
    !rang &&
      party.desk &&
      `One person took this call${seat ? ` and sits in ${seat}, with a first name from there` : ''}; the same one all the way through.`,
    deeds.length > 0 && `<done>\n${deeds.join('\n')}\n</done>`,
    last?.from === 'player' &&
      /\b(bye|goodbye|good night|see you|talk (to you )?(later|soon))\b/i.test(last.text) &&
      'The player has just said goodbye. They say theirs in a few words and hang_up, unless something really has to be said first.',
    moment
  ]
    .filter(Boolean)
    .join('\n');
  const request = {
    channel: 'call' as const,
    situation,
    mustReply: true,
    transcript: lines.length
      ? lines
      : [{ from: 'other' as const, name: 'The line', text: 'is connected.', at: clock.now() }]
  };
  type Answered = (ConverseResult & { actorId?: Id }) | undefined;
  /** `side`: they have begun with the words of the one they are talking to, and are asked once more. */
  const ask = async (side?: string): Promise<Answered> => {
    const stop = new AbortController();
    const off = (): void => stop.abort();
    mine.stop.signal.addEventListener('abort', off, { once: true });
    let wrong = false;
    let first = true;
    const aside = {
      signal: stop.signal,
      doing: (actions: PlannedAction[]) => {
        if (!wrong) mine.actions = actions as DeskAction[];
      },
      hear: (sentence: string) => {
        if (!side && first && call.bot && actor && asTheOther(sentence, actor.name, call.bot.name)) {
          wrong = true;
          mine.actions = [];
          stop.abort();
        }
        first = false;
        if (wrong) return;
        mine.sentences.push(sentence);
        if (mine.out) utterFirst(mine, mine.out);
      },
      found: () => tellFound(mine, call.id, saidSoFar(call.id))
    };
    const asked = side ? { ...request, situation: `${situation}\n${side}` } : request;
    try {
      const result = await (party.desk && !rang
        ? askDesk(
            {
              ...party.desk,
              abilities: (account) => [...(party.desk?.abilities?.(account) ?? []), ...leave]
            },
            asked,
            'live',
            (one, lane) => talk({ ...one, ...aside }, lane)
          )
        : actor
          ? talk({ ...asked, ...aside, actorId: actor.id, abilities: [...own, ...leave] }, 'live')
          : undefined);
      if (!wrong) return result;
    } catch (error) {
      if (!wrong || mine.stop.signal.aborted) throw error;
    } finally {
      mine.stop.signal.removeEventListener('abort', off);
    }
    return ask(
      `What is written now is said by ${actor?.name}, to the assistant ${call.bot?.name}, and by nobody else: the answer to what they want is the assistant's to give, not theirs.`
    );
  };
  const leave = stay ? [] : [HANG_UP];
  const own = (kind && call.matter && kind.abilities?.(call.matter.ref, lines)) ?? [];
  void ask().then(
    (result) => {
      mine.over = true;
      // Only the finished answer knows which department and which login the deeds belong to.
      if (result) mine.actions = (result.actions ?? []) as DeskAction[];
      if (result?.actorId) talkedTo = result.actorId;
      if (mine.out) wrapUp(mine, mine.out);
    },
    (error: unknown) => {
      mine.failed = error;
      mine.over = true;
      if (mine.out) wrapUp(mine, mine.out);
    }
  );
  return mine;
}

const saidSoFar = (id: Id): number => {
  const call = current();
  return call?.id === id ? call.lines.filter(({ from }) => from === 'player').length : -1;
};

/** They have what they were looking up. If nobody has gone on to something else, they say it as soon as it is quiet. */
function tellFound(mine: Thought, id: Id, said: number, patience = 40): void {
  const call = current();
  if (!isLive(id) || call?.stage !== 'person' || call.heldAt || !patience || saidSoFar(id) !== said) return;
  // Whoever has said goodbye does not come back for it.
  if (mine.actions.some(({ abilityId }) => abilityId === 'hang_up')) return;
  if (speech || thought || (!call.bot && earState.get().words))
    return void setTimeout(() => tellFound(mine, id, said, patience - 1), 400);
  void answer(
    id,
    'What they were looking up while they talked is on their screen now. They say it, short.',
    'stay'
  );
}

/** Hands over what is written by now, and everything that still comes. */
function voice(mine: Thought): void {
  const call = current();
  if (!call || mine.stop.signal.aborted) return;
  thought = mine;
  const out = (mine.out = startSpeech(call.id, 'them'));
  callNow.set((s) => void (s.thinking = !mine.sentences.length));
  utterFirst(mine, out);
  if (mine.over) wrapUp(mine, out);
}

function utterFirst(mine: Thought, out: Speech): void {
  if (!mine.sentences.length) return;
  if (callNow.get().thinking) callNow.set((s) => void (s.thinking = false));
  // Who the bot talks for is no he and no she to anybody.
  const heard = current()?.bot ? neutral : (one: string) => one;
  for (const sentence of mine.sentences.splice(0)) utter(out, heard(sentence));
}

/** The answer is written to the end. What it does takes effect now, even if the player talks into the last words. */
function wrapUp(mine: Thought, out: Speech): void {
  const { call: id } = out;
  if (thought === mine) thought = null;
  if (!isLive(id) || speech !== out) return;
  callNow.set((s) => void (s.thinking = false));
  if (mine.failed !== undefined) {
    speech = null;
    holdFloor(false);
    const { failed } = mine;
    if (failed instanceof BrainError && failed.problem === 'aborted') return;
    if (failed instanceof BrainError && failed.problem === 'refused') return end(id, 'remote');
    return unreachable(id, failed);
  }
  mine.settle?.();
  const over = mine.actions.some(({ abilityId }) => abilityId === 'hang_up');
  if (!over && current()?.bot) deputy?.heard(current()!);
  const work = mine.actions.filter(({ abilityId, deskId }) => deskId && abilityId !== 'hang_up');
  if (work.length) void carryOut(work).then((done) => void deeds.push(...done.filter(Boolean)));
  const call = current();
  const own = (call?.matter && kindOfCall(call.matter)?.abilities?.(call.matter.ref, transcript(call))) ?? [];
  for (const { abilityId, args, deskId } of mine.actions) {
    const ability = deskId ? undefined : own.find((one) => one.id === abilityId);
    if (ability && (ability.allow?.(args) ?? true) === true)
      void Promise.resolve(ability.run(args)).then((done) => void (done && deeds.push(done)));
  }
  if (over || out.then) {
    const then = out.then;
    out.then = () => {
      then?.();
      if (over) voiceTimer = setTimeout(() => end(id, 'remote'), 650);
    };
  }
  completeSpeech(out);
}

/** They answer what was said last, or react to `moment`. `then`: whether they may hang up after it, have to, or cannot. */
async function answer(id: Id, moment?: string, then?: 'stay' | 'leave'): Promise<void> {
  const call = current();
  if (!call || !isLive(id)) return;
  interrupt();
  if (kindOfCall(call.matter)?.recording) return play(call, then === 'leave');
  const mine = think(call, { moment, stay: then === 'stay' });
  voice(mine);
  if (then === 'leave' && mine.out)
    mine.out.then = () => void (voiceTimer = setTimeout(() => end(id, 'remote'), 650));
}

/** A machine is on the line: it says its next recording, whatever it was told. */
function play(call: Call, enough: boolean): void {
  const recording = kindOfCall(call.matter)?.recording;
  if (!recording || !call.matter) return;
  const last = call.lines.findLast(({ from }) => from !== 'note');
  const { says, over } = recording(
    call.matter.ref,
    last?.from === 'player' ? { said: last.text } : last ? 'silence' : 'start'
  );
  speakOut(call.id, 'line', says, over || enough ? () => end(call.id, 'remote') : undefined);
}

/* ----------------------------------------------------- buttons ---------------------------------------------------- */

export function hangUp(): void {
  const call = current();
  if (!call) return;
  if (call.phase === 'incoming') return decline();
  keepLastWords(call);
  end(call.id, call.phase === 'connected' ? 'hung_up' : 'cancelled');
}

/** What was said right before a button was pressed has been heard at the other end. */
function keepLastWords({ id, stage, muted, heldAt }: Call): void {
  if (muted || heldAt || (stage !== 'person' && stage !== 'voicemail')) return;
  const words = takeWords();
  if (words) add(id, 'player', words);
}

export function setMuted(on: boolean): void {
  const call = current();
  if (call?.phase !== 'connected' || call.muted === on) return;
  if (on) {
    const words = takeWords();
    pauseEar();
    if (words) say(words, true);
  }
  send(call.id, { type: 'mute', on });
  if (!on && !call.heldAt && call.stage !== 'queue' && !callNow.get().typing) resumeEar();
}

export function setHeld(on: boolean): void {
  const call = current();
  if (!call) return;
  if (on) keepLastWords(call);
  if (!send(call.id, { type: 'hold', at: on ? clock.now() : null })) return;
  clearTimeout(holdTimer);
  if (on) {
    pauseEar();
    interrupt();
    const temper = getActor(call.actorId ?? '')?.traits.temper ?? 0.4;
    if (call.stage === 'person')
      holdTimer = setTimeout(() => end(call.id, 'remote'), (6 - 4 * temper) * MINUTE);
    return;
  }
  if (!call.muted && !callNow.get().typing) resumeEar();
  const seconds = Math.round((clock.now() - (call.heldAt ?? clock.now())) / SECOND);
  const menu = calls.get().menus[call.party];
  if (call.stage === 'person')
    void answer(
      call.id,
      `The player had put them on hold for ${seconds} seconds and is back on the line now.`
    );
  else if (call.stage === 'menu' && menu)
    speakOut(call.id, 'line', [choices(menu)], () => repeatMenu(call.id, menu, 1));
}

/** Louder, as when the phone is laid on the table. Takes effect with the next sentence. */
export const setSpeaker = (on: boolean): void => calls.set((s) => void (s.speaker = on));

export function setHoldMusic(on: boolean): void {
  calls.set((s) => void (s.holdMusic = on));
  if (current()?.stage === 'queue') sounds(on ? 'hold' : null);
}

/* ---------------------------------------------------- incoming ---------------------------------------------------- */

const RING_FOR = 27 * SECOND;

/** A phone that rings also shakes, where the device can. */
let shaking: ReturnType<typeof setInterval> | undefined;
function buzz(on: boolean): void {
  clearInterval(shaking);
  if (typeof navigator === 'undefined' || !navigator.vibrate) return;
  if (!on) return void navigator.vibrate(0);
  const once = (): void => void navigator.vibrate([900, 500, 900]);
  once();
  shaking = setInterval(once, 3600);
}

function incoming(input: IncomingCall, actor: Actor, at: Ms): Call {
  const { situation, opening, as, subject, matter, from } = input;
  const number = input.number ?? numberOf(actor);
  return {
    id: newId('call'),
    direction: 'in',
    number,
    party: partyOfActor(actor).key,
    actorId: actor.id,
    phase: 'incoming',
    startedAt: at,
    muted: false,
    lines: [],
    digits: '',
    situation,
    opening,
    as,
    subject,
    matter,
    from,
    ...(looksLikeSpam(number, input.spam) && { spam: true })
  };
}

/** `mine`: the player has already said that they take it, so no deputy does. */
function ring(input: IncomingCall, mine = false): void {
  const { actorId, matter } = input;
  const actor = getActor(actorId);
  if (!actor?.simulatable) return;
  const now = clock.now();
  const call = incoming(input, actor, input.at ?? now);
  const { number } = call;
  if (isBlocked(number)) return;
  const sos = kindOfNumber(number) === 'emergency';
  if (!sos && call.situation) lookAhead(actor, call.situation);
  // Without a signal the phone hears nothing of it; the caller is sent to the voicemail by the network.
  if (!inReach() && !sos)
    return calls.set((s) => {
      s.unreached = [...(s.unreached ?? []), { input, at: input.at ?? now }].slice(-20);
    });
  const running = current();
  const away = !sos && !mine && !!tryService('justice')?.phoneAway?.();
  // A recording needs nobody behind it.
  const speaks = brainAvailable('live') || !!kindOfCall(matter)?.recording;
  const picksUp = !!getPlayer()?.setupComplete && speaks && !skipping() && !away;
  // Two at once: the second one knocks, if it is somebody the player waits for or something with a deadline. While
  // Autopilot has the line everybody does, and is next.
  if (
    running &&
    running.phase !== 'ended' &&
    picksUp &&
    (input.expected || ((matter || running.bot) && !input.spam)) &&
    !callNow.get().waiting
  ) {
    callNow.set((s) => void (s.waiting = { input, number, at: now }));
    if (running.phase === 'connected' && !unheard(running)) {
      sounds('knock');
      setTimeout(() => {
        if (sound?.name === 'knock') sounds(null);
      }, 6 * SECOND);
    }
    // While the first one is still ringing the second hears the free line and stays on it a little longer. Autopilot has
    // them wait in line: it is through with the first one in a few minutes.
    setTimeout(
      () => {
        if (callNow.get().waiting?.at === now && !swapping) takeWaiting('miss');
      },
      running.bot ? 5 * MINUTE : RING_FOR * (running.phase === 'connected' ? 1 : 1.5)
    );
    return;
  }
  if (picksUp && input.at === undefined && !sos && (!running || running.phase === 'ended')) {
    const seat = mine ? undefined : deputy?.takes(call, input);
    if (seat) {
      begin({ ...call, bot: seat.seat });
      if (!os.get().quick.dnd && !osUi.get().asleep) sounds('ringtone');
      return void setTimeout(() => {
        const later = current();
        if (later?.id === call.id && later.phase === 'incoming' && later.bot) deputy?.pickUp(later);
      }, seat.wait);
    }
  } else if (skipping() && !sos && inReach() && input.at === undefined && deputy?.passing(call, input))
    return;
  const reachable =
    inReach() &&
    (mine || !os.get().quick.dnd || contactsState.get().favourites.includes(actorId) || sos) &&
    (mine || getsThrough(actor, input)) &&
    picksUp &&
    input.at === undefined &&
    (!running || running.phase === 'ended');
  if (!reachable) {
    logCall({ ...call, phase: 'ended', end: 'missed', endedAt: call.startedAt }, call.startedAt);
    if (isRescue(call)) return tryService('emergency')?.hungUp(forRescue(call), { by: 'player', met: false });
    return unanswered(call, actor, false);
  }
  osUi.set((s) => void (s.asleep = false));
  begin(call);
  sounds('ringtone');
  buzz(true);
  // A page that has just been opened may not make a sound before it is touched. Then the next touch, anywhere, is enough.
  document.addEventListener('pointerdown', wakeSound, { capture: true, once: true });
  const second = sos || mine ? undefined : deputy?.steps(call, input);
  setTimeout(() => {
    const later = current();
    if (later?.id !== call.id || later.phase !== 'incoming' || later.stage === 'screening') return;
    // Nobody picked up in time: Autopilot takes a message, unless it was switched off meanwhile.
    if (second && deputy?.steps(later, input)) {
      send(call.id, { type: 'bot', seat: second.seat });
      buzz(false);
      callNow.set((s) => void (s.minimized = true));
      return deputy.pickUp({ ...later, bot: second.seat });
    }
    end(call.id, 'missed');
  }, second?.wait ?? RING_FOR);
}

/* ----------------------------------------------- what the deputy does ---------------------------------------------- */

/** Takes the call that rings, with these words. `moment` is what the other side makes of it. */
export function pickUpFor(id: Id, words: string[], moment: string): void {
  const call = current();
  if (call?.id !== id || !call.bot) return;
  if (!send(id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
  buzz(false);
  talkedTo = call.actorId;
  sayFor(id, words, { moment });
}

/** Autopilot says something, and they answer. `over`: it hangs up after these words. */
export function sayFor(
  id: Id,
  words: string[],
  { moment, over }: { moment?: string; over?: boolean } = {}
): void {
  if (!isLive(id) || !current()?.bot || current()?.phase !== 'connected') return;
  const box = current()?.stage === 'voicemail';
  const machine = !!kindOfCall(current()?.matter)?.recording;
  let ahead: Thought | undefined;
  speakOut(id, 'bot', words, () => {
    if (over || box) return void (voiceTimer = setTimeout(() => end(id, 'hung_up'), 650));
    if (ahead && thought === ahead && !ahead.stop.signal.aborted) return voice(ahead);
    void answer(id, moment);
  });
  const now = current();
  // Two offices talk to each other: without this they are mixed up.
  const turn = `The assistant has just spoken, not they. Now it is ${now?.as?.name ?? 'the one on the other end'}${now?.as ? ` (${now.as.role})` : ''} who speaks: from their own side, with what they themselves know, want and have to offer, and never in the words of the assistant or as if they were talking to themselves.`;
  moment = moment ? `${moment}\n${turn}` : turn;
  // They know what they will say before it has said its last word, as people do.
  if (!over && !box && !machine && now) thought = ahead = think(now, { moment });
}

/** Autopilot falls silent in the middle of a word: it knows something new, or it was stopped. */
export function quietFor(id: Id): void {
  if (current()?.id === id && current()?.bot) interrupt();
}
/** It is thinking about what to say. */
export const ponder = (on: boolean): void => {
  if (callNow.get().thinking !== on) callNow.set((s) => void (s.thinking = on));
};
/** Hangs up for Autopilot, also while it still rings. */
export function hangUpFor(id: Id): void {
  const call = current();
  if (call?.id !== id) return;
  end(id, call.phase === 'connected' ? 'hung_up' : call.phase === 'incoming' ? 'missed' : 'cancelled');
}

/** Both voices can be heard, or neither. Call it from a tap. */
export function listenTo(id: Id, on: boolean): void {
  const call = current();
  if (call?.id !== id || !call.bot || call.bot.audible === on) return;
  if (on) {
    joinRoom({ id: 'phone' });
    wakeSound();
    unlockVoices();
  }
  send(id, { type: 'bot', seat: { ...call.bot, audible: on } });
  soundOn(on);
  if (!on) leaveRoom('phone');
}

/** The player takes the call from Autopilot. Call it from a tap: the microphone opens with it. */
export function handOver(id: Id, words: string): void {
  const call = current();
  if (call?.id !== id || !call.bot || call.phase === 'ended') return;
  sayNoMore();
  soundOn(false);
  if (call.phase === 'incoming') {
    send(id, { type: 'bot' });
    callNow.set((s) => void (s.call && delete s.call.tookOver));
    openCallScreen();
    return pickUp();
  }
  joinRoom({ id: 'phone' });
  wakeSound();
  unlockVoices();
  askForMicrophone();
  callNow.set((s) => void (s.typing = !canListen() || !voiceSettings.get().microphone));
  silences = 0;
  if (call.phase === 'connected' && call.stage === 'person') {
    interrupt();
    send(id, { type: 'bot' });
    openCallScreen();
    listenToPlayer();
    // The last words it says. After them it is the player's turn, and everybody waits for that.
    return speakOut(id, 'bot', [words]);
  }
  send(id, { type: 'bot' });
  openCallScreen();
  const menu = calls.get().menus[call.party];
  if (call.stage === 'menu' && menu) {
    listenToPlayer();
    if (!speech) repeatMenu(id, menu, 1);
  }
}

/** A call that was thought through while days passed. It stands in the list like any other. */
export function keepCall(call: Call, lines: CallLine[], lasted: Ms): Call {
  const over: Call = {
    ...call,
    phase: 'ended',
    stage: 'person',
    connectedAt: call.startedAt,
    endedAt: call.startedAt + lasted,
    end: 'remote',
    lines
  };
  logCall(over, over.endedAt!);
  const before = deeds;
  deeds = [];
  settle(over);
  deeds = before;
  return over;
}
export { unanswered };
/** What the caller knows and wants, for a call that is written in one go. */
export const sideOf = (call: Call): string[] => callersSide(call, getActor(call.actorId ?? ''));
export const transcriptOf = transcript;

/** The second caller: taken instead of the one on the line, turned away, or put through once the line is free. */
export function takeWaiting(how: 'take' | 'decline' | 'miss' | 'ring'): void {
  const { waiting } = callNow.get();
  if (!waiting) return;
  callNow.set((s) => void (s.waiting = null));
  if (sound?.name === 'knock') sounds(null);
  const actor = getActor(waiting.input.actorId);
  if (!actor) return;
  if (how === 'ring') return ring(waiting.input);
  if (how === 'take') {
    const running = current();
    if (running) end(running.id, 'hung_up');
    callNow.set((s) => void (s.call = null));
    ring(waiting.input, true);
    return pickUp();
  }
  const declined = how === 'decline';
  const call = incoming(waiting.input, actor, waiting.at);
  logCall(
    { ...call, phase: 'ended', end: declined ? 'declined' : 'missed', endedAt: waiting.at },
    waiting.at
  );
  unanswered(call, actor, declined);
}

/** The player takes the second caller from Autopilot, which says goodbye to the first one before. Call it from a tap. */
export function swapFor(id: Id, goodbye: string[]): void {
  const call = current();
  if (call?.id !== id || !call.bot || !callNow.get().waiting) return;
  wakeSound();
  unlockVoices();
  askForMicrophone();
  if (call.phase !== 'connected' || call.stage !== 'person') return takeWaiting('take');
  interrupt();
  swapping = true;
  sayFor(id, goodbye, { over: true });
}

/** Stops the noise, not the call (the volume key does the same on a real phone). */
export const silenceRinger = (): void => {
  sounds(null);
  buzz(false);
};

export function pickUp(): void {
  const call = current();
  if (call?.phase !== 'incoming') return;
  const screened = call.lines.some(({ from }) => from === 'them');
  // The tap that takes the call also lets the other side be heard, and opens the microphone.
  joinRoom({ id: 'phone' });
  wakeSound();
  unlockVoices();
  askForMicrophone();
  if (!send(call.id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
  buzz(false);
  talkedTo = call.actorId;
  listenToPlayer();
  const { opening } = call;
  if (kindOfCall(call.matter)?.recording) return void setTimeout(() => void answer(call.id), 900);
  if (opening && !screened) return void setTimeout(() => sayFirst(call.id, () => opening), 700);
  const now = current();
  if (!now) return;
  const first = think(now, {
    moment: screened
      ? 'The player heard what they told the screening and has picked up now. Go on from there.'
      : `The player has just picked up. ${call.as ? 'They say who they are, first name and company, and in the same breath why they ring, in the words of somebody who does this every day.' : 'They say hello, and who is calling unless the voice says it all; then what they want.'}${began(call)}`
  });
  // Whoever picks up says hello first, if they like. The caller waits that long.
  thought = first;
  setTimeout(() => thought === first && isLive(call.id) && voice(first), 900);
}

/** Nobody opens two calls with the same sentence. */
function began({ actorId, id }: Call): string {
  const last = calls
    .get()
    .log.find((e) => e.actorId === actorId && e.id !== id && e.direction === 'in' && e.lines?.length);
  const first = last?.lines?.find(({ from }) => from === 'them')?.text;
  return first ? ` Last time they began with "${first.slice(0, 120)}": not like that again.` : '';
}

const sayFirst = (id: Id, what: () => string): void => {
  if (isLive(id) && !speech && !thought) speakOut(id, 'them', sentencesOf(speakable(what()), true).ready);
};

export function decline(message?: string): void {
  const call = current();
  if (!call) return;
  excuse = message;
  end(call.id, 'declined');
  excuse = undefined;
  if (message) sendSms(call.number, message, shownAt(call.number).name);
}

const SCREEN_LINE =
  "Hi, the person you're calling is using a screening service and will get a copy of this conversation. Go ahead and say your name and why you're calling.";

/** The phone asks who it is, and shows what they say. */
export async function screenCall(question?: string): Promise<void> {
  const call = current();
  if (call?.phase !== 'incoming') return;
  send(call.id, { type: 'stage', stage: 'screening' });
  add(call.id, 'screen', question ?? SCREEN_LINE);
  const machine = kindOfCall(call.matter)?.recording;
  if (machine && call.matter)
    return void add(call.id, 'them', machine(call.matter.ref, 'start').says.slice(0, 2).join(' '));
  callNow.set((s) => void (s.thinking = true));
  const party = partyNow(call);
  const situation = `They called ${playerName()}. Why: ${call.situation}\nAn automatic assistant answered instead and asked who it is. They say what a person would say to such a machine, in one or two sentences, or hang up.`;
  const now = current();
  try {
    const result = await converse(
      {
        actorId: party.actorId ?? call.actorId ?? '',
        channel: 'call',
        situation,
        transcript: now ? transcript(now) : []
      },
      'live'
    );
    if (!isLive(call.id) || current()?.phase !== 'incoming') return;
    callNow.set((s) => void (s.thinking = false));
    if (!result.messages.length) return end(call.id, 'missed');
    add(call.id, 'them', result.messages.map((text) => untitled(text)).join(' '));
    // Nobody waits for ever for a machine.
    setTimeout(() => {
      const later = current();
      if (later?.id === call.id && later.phase === 'incoming') end(call.id, 'missed');
    }, 45 * SECOND);
  } catch {
    callNow.set((s) => void (s.thinking = false));
    if (isLive(call.id)) toast('Call screening is not available right now');
  }
}

type Tried = Pick<
  Call,
  'id' | 'startedAt' | 'number' | 'spam' | 'subject' | 'as' | 'matter' | 'situation' | 'opening'
>;

/** Nobody picked up. The missed call shows at once; whether they leave a message is up to them. */
function unanswered(call: Tried, actor: Actor, declined: boolean, message?: string): void {
  const at = call.startedAt;
  const { name } = shownAt(call.number);
  if (!declined)
    notify({
      appId: 'phone',
      title: 'Missed call',
      body: call.spam
        ? `Suspected spam: ${name}`
        : `${name}${call.subject && call.as ? `: ${call.subject}` : ''}`,
      path: '/recents',
      group: `calls:${actor.id}`,
      at,
      actions: [
        { id: 'call', label: 'Call back' },
        { id: 'text', label: 'Message' }
      ]
    });
  record({
    text: `${actor.name} called ${playerName()} and ${declined ? 'the call was declined' : 'nobody picked up'}.`,
    who: [actor.id],
    weight: 0.1,
    key: `call:${call.id}`,
    at,
    mine: true
  });
  const kind = kindOfCall(call.matter);
  if (call.matter) kind?.over?.(call.matter.ref, { actorId: actor.id, met: false, lines: [] });
  // Whoever was told in writing that it is a bad moment answers in writing.
  if (!kind?.quiet && !message) awaitVoicemail(call, actor, declined);
}

/** The signal is back, and with it the news of who rang meanwhile. */
function tellUnreached(): void {
  const { unreached = [] } = calls.get();
  if (!unreached.length || !inReach()) return;
  calls.set((s) => void (s.unreached = []));
  for (const { input, at } of unreached) {
    const actor = getActor(input.actorId);
    if (!actor) continue;
    const call = incoming(input, actor, at);
    logCall({ ...call, phase: 'ended', end: 'missed', endedAt: at }, at);
    unanswered(call, actor, false);
  }
}

const awaitVoicemail = (call: Tried, actor: Actor, declined: boolean): void =>
  void schedule(
    'basics.call.voicemail',
    { actorId: actor.id, situation: call.situation ?? '', opening: call.opening, declined, callId: call.id },
    // While days pass in a second, whoever tried three times leaves one message.
    { in: chaos.float(18, 50) * SECOND, key: `voicemail:${actor.id}` }
  );

async function leaveVoicemail(
  {
    actorId,
    situation,
    declined,
    callId
  }: { actorId: Id; situation: string; declined: boolean; callId?: Id },
  at: Ms,
  waited: Ms
): Promise<void | { retryIn: Ms }> {
  const actor = getActor(actorId);
  if (!actor || waited > DAY || leftMessage(actorId)) return;
  // The network keeps it until the phone is back.
  if (!inReach()) return { retryIn: 2 * MINUTE };
  if (!brainAvailable('react')) return;
  const entry = calls.get().log.find(({ id }) => id === callId);
  const { as } = entry ?? {};
  const before = writtenBefore(actor, 1600);
  try {
    const { messages } = await converse({
      actorId,
      channel: 'call',
      situation: `They called ${playerName()}. Why: ${situation}\n${as ? `The one on the phone is ${as.name}, ${as.role} there.\n` : ''}${before ? `<written_before>\n${before}\n</written_before>\n` : ''}Nobody picked up${declined ? ' (the call was declined)' : ''} and they hear: "Please leave a message after the tone." decision "reply" with one message: what they say on the voicemail, as spoken words, with their name if the player may not know the voice, what it is about and what should happen now, short, the way one talks to a machine; no number is read out, it is on the display. "ignore": they hang up without a word, as most people do when it is not important.`,
      transcript: [{ from: 'other', name: 'Voicemail', text: 'Please leave a message after the tone.', at }]
    });
    const text = untitled(messages.join(' '));
    // By now they are on the phone with each other, or have been.
    if (!text || callNow.get().call?.actorId === actorId || talkedSince(actorId, at + SECOND)) return;
    const number = entry?.number ?? numberOf(actor);
    calls.set(
      (s) =>
        void s.voicemails.unshift({
          id: newId('vm'),
          at,
          number,
          actorId,
          text,
          durationMs: speakingTime(text) + 1500,
          heard: false,
          ...(as && { as })
        })
    );
    notify({
      appId: 'phone',
      title: `Voicemail from ${shownAt(number).name}`,
      body: text,
      path: '/voicemail',
      group: `voicemail:${actorId}`,
      at,
      actions: [
        { id: 'call', label: 'Call back' },
        { id: 'text', label: 'Message' }
      ]
    });
    record({
      text: `${actor.name} left ${playerName()} a voicemail: "${text}"`,
      who: [actorId],
      weight: 0.12
    });
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: 10 * MINUTE };
  }
}

/** They listen to what the player left them, and may ring back or write. */
async function hearVoicemail(
  { actorId, text, leftAt }: { actorId: Id; text: string; leftAt: Ms },
  waited: Ms
): Promise<void | { retryIn: Ms }> {
  const actor = getActor(actorId);
  if (!actor || waited > DAY) return;
  let callsBack: string | undefined;
  try {
    const result = await converse({
      actorId,
      channel: 'sms',
      situation: `They missed a call from ${playerName()} and just listened to the voicemail. They may text back, call back, or leave it.`,
      transcript: [{ from: 'player', text: `[voicemail] ${text}`, at: leftAt }],
      abilities: [
        {
          id: 'call_back',
          what: 'call back now instead of texting. text: what they want to say or ask.',
          run: () => 'They called back.'
        }
      ]
    });
    callsBack = result.actions?.find(({ abilityId }) => abilityId === 'call_back')?.args.text;
    if (callsBack) return ring({ actorId, situation: `They return the player's call. ${callsBack}` });
    result.messages.forEach((body, i) =>
      schedule(
        'basics.text.say',
        { thread: numberOf(actor), actorId, body },
        { in: result.delayMs + i * 8 * SECOND }
      )
    );
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: 10 * MINUTE };
  }
}

/** What they keep from a call and do because of it: a text with the address, the mail that sums it up, nothing at all. */
async function afterCall(
  { callId, actorId, situation, done }: { callId: Id; actorId: Id; situation?: string; done: string[] },
  waited: Ms
): Promise<void | { retryIn: Ms }> {
  const entry = calls.get().log.find(({ id }) => id === callId);
  const lines = entry?.lines;
  const actor = getActor(actorId);
  if (!entry || !lines?.length || !actor || waited > DAY) return;
  if (!brainAvailable('react')) return { retryIn: 10 * MINUTE };
  const { as, matter, direction } = entry;
  const said = transcript({ lines });
  // An office has the player's record open. What was agreed goes in there, and the letter about it comes from there.
  const onRecord =
    !isPerson(actor) && !matter && !inTalks(actorId) && (direction === 'in' || !!fileOf(actorId));
  const texts = sms.get().messages.some((m) => m.actorId === actorId);
  const mails = !texts && mail.get().items.some((m) => m.actorId === actorId);
  try {
    const { text, letter } = await afterTalk({
      actorId,
      channel: 'call',
      situation: [
        as && `The one who spoke is ${as.name}, ${as.role} there.`,
        situation && `They were the one who called. Why: ${situation}`,
        'Amounts were spoken: keep them as they were meant, "three fifty an hour" is $3.50.',
        onRecord &&
          'What was agreed is put into the record by a colleague right now, who also writes the letter about it.'
      ]
        .filter(Boolean)
        .join('\n'),
      transcript: said,
      done,
      // What they do for the player afterwards they tell where the two write to each other.
      place: matter
        ? undefined
        : mails
          ? { app: 'email', ref: mail.get().items.find((m) => m.actorId === actorId)!.threadId }
          : {
              app: 'sms',
              ref:
                sms.get().messages.findLast((m) => m.actorId === actorId)?.thread ??
                storedNumber(entry.number)
            },
      mails: mails && !onRecord && !matter,
      without: onRecord ? ['customer_account', 'mail_player'] : matter ? ['customer_account'] : []
    });
    // They go on writing where they were writing.
    partnerHears(actorId, talkWith(actorId)?.channel ?? 'call', said, [], 0);
    if (onRecord)
      tellDesk(
        actorId,
        `${as ? `${as.name}, ${as.role},` : 'Somebody of yours'} has just been on the phone with the customer:\n${said
          .map((one) => `${one.from === 'player' ? playerName() : (as?.name ?? 'Your side')}: ${one.text}`)
          .join('\n')
          .slice(
            -4200
          )}\nPut into effect what your side agreed to there, exactly that and with these numbers, as they were meant ("three fifty an hour" for one GPU is $3.50). letter: the mail ${as ? `${as.name} sends` : 'that is sent'} after such a call: what was agreed, what happens next and by when, in a few lines; null when nothing was agreed or promised.`,
        hurried() ? 4 * SECOND : chaos.float(3, 12) * MINUTE
      );
    if (letter) writeTo(actor, { ...letter, at: clock.now() });
    else if (text)
      schedule(
        'basics.text.say',
        { thread: entry.number, actorId, body: text },
        { in: chaos.float(12, 45) * SECOND }
      );
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
    if (error.problem !== 'refused') return { retryIn: 10 * MINUTE };
  }
}

/** The page was closed in the middle of a call: the line went dead for them, and they remember what was said till then. */
function closeOpenCalls(): void {
  const cut = calls.get().log.filter(({ open, rings }) => open || rings);
  if (!cut.length) return;
  calls.set((s) => {
    for (const entry of s.log)
      if (entry.open) {
        delete entry.open;
        entry.broke = true;
      } else delete entry.rings;
  });
  // Whoever has something at stake in it may not have started yet.
  for (const { id, matter, rings } of cut)
    if (rings || matter)
      schedule('basics.call.cut', { callId: id, rang: !!rings }, { in: 3 * SECOND, key: `call.cut:${id}` });
  for (const { id, number, actorId = partyAt(number).actorId, situation, lines = [], ...entry } of cut)
    if (kindOfNumber(number) === 'emergency')
      tryService('emergency')?.hungUp(
        { id, number, direction: entry.direction, lines: transcript({ lines }) },
        { by: 'player', met: !entry.rings }
      );
    else if (actorId && lines.some(({ from }) => from === 'player'))
      schedule(
        'basics.call.after',
        { callId: id, actorId, situation, done: ['The line went dead in the middle of the talk.'] },
        { in: 4 * SECOND, key: `call.after:${id}` }
      );
}

function wasCut({ callId, rang }: { callId: Id; rang: boolean }): void {
  const entry = calls.get().log.find(({ id }) => id === callId);
  const actor = entry?.actorId ? getActor(entry.actorId) : undefined;
  if (!entry || !actor || kindOfNumber(entry.number) === 'emergency') return;
  if (rang) return unanswered({ ...entry, startedAt: entry.at }, actor, false);
  if (entry.matter)
    kindOfCall(entry.matter)?.over?.(entry.matter.ref, {
      actorId: actor.id,
      met: true,
      lines: transcript({ lines: entry.lines ?? [] })
    });
}

export function startCalls(): Unsubscribe[] {
  provide('calls', {
    ring,
    busy: () => !!current() && current()?.phase !== 'ended',
    spoke,
    tried,
    talkedSince,
    dial: placeCall,
    show: openCallScreen,
    goOn: (id, moment) => {
      if (current()?.id === id && current()?.stage === 'person') void answer(id, moment);
    }
  });
  closeOpenCalls();
  tellUnreached();
  return [
    ...startRinging(),
    ...startRingingDay(),
    onTask('basics.call.after', (payload, task) => afterCall(payload, waitedFor(task))),
    bus.on('notification.action', ({ item, action }) => {
      if (item.appId !== 'phone') return;
      if (action === 'end') return hangUp();
      const actor = getActor(item.group?.replace(/^(calls|voicemail):/, '') ?? '');
      if (!actor) return;
      if (action === 'text') return openApp('messages', `/new?to=${encodeURIComponent(numberOf(actor))}`);
      const problem = callActor(actor.id);
      if (problem) toast(problem);
    }),
    onTask('basics.call.cut', (payload) => wasCut(payload)),
    osUi.subscribe(tellUnreached),
    os.subscribe((now) => {
      tellUnreached();
      const call = current();
      if (!call || call.phase === 'ended' || hasMobile(now) || isRescue(call)) return;
      add(call.id, 'note', 'The connection was lost.');
      end(call.id, call.phase === 'incoming' ? 'missed' : 'failed');
    }),
    holdTime('call', () => {
      const call = current();
      if (!call || call.phase === 'ended') return null;
      if (call.bot) return { why: `${call.bot.name} is on the phone with ${shownAt(call.number).name}` };
      return {
        why:
          call.phase === 'incoming'
            ? 'Your phone is ringing'
            : `You are on the phone with ${shownAt(call.number).name}`
      };
    }),
    onTask('basics.call.voicemail', (payload, task) => leaveVoicemail(payload, task.at, waitedFor(task))),
    onTask('basics.call.heard', (payload, task) => hearVoicemail(payload, waitedFor(task))),
    () => {
      stopTalking();
      leaveRoom('phone');
      sounds(null);
      lineOpen(false);
      callNow.set((s) => void (s.call = null));
    }
  ];
}

/** Colour of the calling card, the same for the same person. */
export const cardHue = (key: string): number => hash(`card:${key}`) % 360;
export type { Stage };
