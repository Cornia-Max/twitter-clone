import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, hash, rng } from '@/kernel/rng';
import { onTask, schedule, waitedFor } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { os, osUi, toast } from '@/os/api';
import { converse, getActor } from '@/world/actors';
import { inHomeTime, worldBrief } from '@/world/brief';
import { hurried } from '@/world/pace';
import { notify, sendSms } from '@/world/comms';
import { askDesk, carryOut } from '@/world/desks';
import { record } from '@/world/journal';
import { findOrg, localTime, zoneOf } from '@/world/orgs';
import { getPlayer, playerName } from '@/world/player';
import { contactsState } from '../contacts-state';
import { isBlocked } from '../contacts';
import { isOwnNumber, numberOf, partyAt, partyOfActor, shownAt, strangerAt } from '../directory';
import { EMERGENCY_NUMBER, kindOfNumber, prettyNumber, REAL_NUMBER, storedNumber } from '../numbers';
import { dtmf, LINE_SOUNDS, loop } from '../sound';
import { speak, speakingTime } from './speech';
import { callNow, calls, logCall } from './state';
import { step } from './machine';
import type { Ability, Actor, ConverseResult, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { DeskAction } from '@/world/desks';
import type { Party } from '../directory';
import type { Call, CallEvent, CallLine, EndReason, Stage } from './machine';
import type { PhoneMenu } from './state';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** They did not reach the player. Do they leave a message? */
    'basics.call.voicemail': { actorId: Id; situation: string; opening?: string; declined: boolean };
    /** They hear what the player left on their voicemail. */
    'basics.call.heard': { actorId: Id; text: string; leftAt: Ms };
  }
}

/* ----------------------------------------------------- the line --------------------------------------------------- */

const current = (): Call | null => callNow.get().call;
const isLive = (id: Id): boolean => current()?.id === id && current()?.phase !== 'ended';
const wait = (ms: Ms): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

let sound: { name: string; stop: () => void } | null = null;
function sounds(name: keyof typeof LINE_SOUNDS | null): void {
  if (sound?.name === name) return;
  sound?.stop();
  sound = name && { name, stop: loop(LINE_SOUNDS[name]) };
}

/** Moves the call on and lets the log and the sounds follow. False when the event made no sense any more. */
function send(id: Id, event: CallEvent): boolean {
  const call = current();
  if (call?.id !== id) return false;
  const next = step(call, event);
  if (next === call) return false;
  callNow.set((s) => void (s.call = next));
  if (event.type !== 'mute') logCall(next, clock.now());
  if (next.phase === 'ringing') sounds('ringback');
  else if (next.phase === 'incoming') sounds(next.stage === 'screening' ? null : 'ringtone');
  else if (next.stage === 'queue' && !next.heldAt) sounds(calls.get().holdMusic ? 'hold' : null);
  else sounds(null);
  return true;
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
  callNow.set((s) => void (s.minimized = false));
  showCall();
}

function begin(call: Call): void {
  stopTalking();
  silences = 0;
  callNow.set(() => ({ call, minimized: false, thinking: false, speaking: null }));
  logCall(call, clock.now());
  openCallScreen();
}

function end(id: Id, reason: EndReason): void {
  if (!send(id, { type: 'end', at: clock.now(), reason })) return;
  stopTalking();
  const call = current();
  if (call) settle(call);
  setTimeout(
    () => {
      if (current()?.id === id) callNow.set((s) => void (s.call = null));
    },
    call?.lines.at(-1)?.from === 'note' ? 6000 : 1700
  );
}

/** What the world remembers of a call once it is over. */
function settle(call: Call): void {
  const actor = call.actorId ? getActor(call.actorId) : undefined;
  const me = playerName();
  const said = call.lines.filter(({ from }) => from === 'player').map(({ text }) => text);
  const name = actor?.name ?? shownAt(call.number).name;
  if (call.stage === 'person' && call.connectedAt !== undefined) {
    const minutes = Math.max(1, Math.round(((call.endedAt ?? 0) - call.connectedAt) / MINUTE));
    const quote = said.join(' ').slice(0, 220);
    record({
      text: `${call.direction === 'out' ? `${me} called ${name}` : `${name} called ${me}`} and they talked for ${minutes} min.${quote ? ` ${me} said: "${quote}"` : ''}`,
      who: actor ? [actor.id] : [],
      weight: 0.18,
      key: `call:${call.id}`,
      mine: true
    });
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
  if (call.direction === 'in' && (call.end === 'missed' || call.end === 'declined') && actor)
    unanswered(actor, call.situation ?? '', call.opening, call.end === 'declined', call.startedAt);
}

/* ---------------------------------------------------- speaking ---------------------------------------------------- */

/** Who is speaking for the line now, and what they still have to say. */
let queue: { from: 'them' | 'line'; text: string }[] = [];
let stopVoice: (() => void) | null = null;
let voiceTimer: ReturnType<typeof setTimeout> | undefined;
let quietTimer: ReturnType<typeof setTimeout> | undefined;
let thinkTimer: ReturnType<typeof setTimeout> | undefined;
let holdTimer: ReturnType<typeof setTimeout> | undefined;
let afterwards: (() => void) | null = null;
let silences = 0;

function stopTalking(): void {
  queue = [];
  afterwards = null;
  stopVoice?.();
  stopVoice = null;
  for (const timer of [voiceTimer, quietTimer, thinkTimer, holdTimer]) clearTimeout(timer);
  callNow.set((s) => {
    s.speaking = null;
    s.thinking = false;
  });
}

/** Says something on the line, one line after the other, at the pace of speech. `then` runs when all is said. */
function speakOut(id: Id, from: 'them' | 'line', texts: string[], then?: () => void): void {
  queue.push(...texts.map((text) => ({ from, text })));
  afterwards = then ?? null;
  if (!callNow.get().speaking) nextLine(id);
}

function nextLine(id: Id): void {
  if (!isLive(id) || current()?.heldAt) return;
  const next = queue.shift();
  if (!next) {
    callNow.set((s) => void (s.speaking = null));
    const then = afterwards;
    afterwards = null;
    if (then) then();
    else listenForSilence(id);
    return;
  }
  const spoken = line(next.from, next.text);
  const ms = speakingTime(next.text);
  send(id, { type: 'say', line: spoken });
  callNow.set((s) => void (s.speaking = { id: spoken.id, at: clock.now(), ms }));
  const done = (): void => {
    stopVoice = null;
    callNow.set((s) => void (s.speaking = null));
    voiceTimer = setTimeout(() => nextLine(id), 260);
  };
  if (calls.get().speaker && typeof speechSynthesis !== 'undefined')
    stopVoice = speak(next.text, current()?.party ?? '', done);
  else voiceTimer = setTimeout(done, ms);
}

/** The player talks over them: what was not heard yet was not said. */
function interrupt(): void {
  const { speaking, call } = callNow.get();
  queue = [];
  afterwards = null;
  clearTimeout(voiceTimer);
  stopVoice?.();
  stopVoice = null;
  if (!speaking || !call) return;
  callNow.set((s) => {
    s.speaking = null;
    const cut = s.call?.lines.find((l) => l.id === speaking.id);
    if (cut) cut.text = `${wordsSoFar(cut.text, speaking, clock.now())} —`;
  });
}

/** The part of a line that has been spoken by now. */
export function wordsSoFar(text: string, speaking: { at: Ms; ms: Ms }, now: Ms): string {
  const words = text.split(/(\s+)/);
  const share = clamp((now - speaking.at + 250) / speaking.ms, 0, 1);
  return words.slice(0, Math.max(1, Math.ceil(words.length * share))).join('');
}

function listenForSilence(id: Id): void {
  clearTimeout(quietTimer);
  quietTimer = setTimeout(() => {
    const call = current();
    if (!isLive(id) || call?.stage !== 'person' || call.heldAt) return;
    if (++silences > 2) return end(id, 'remote');
    void answer(id, 'The player has said nothing for about half a minute. The line is open.');
  }, 28 * SECOND);
}

/* ---------------------------------------------------- outgoing ---------------------------------------------------- */

/** Dials. Returns why not, when the phone refuses. */
export function placeCall(input: string): string | null {
  const running = current();
  if (running && running.phase !== 'ended') {
    openCallScreen();
    return null;
  }
  const kind = kindOfNumber(input);
  if (kind === 'emergency') return EMERGENCY_NUMBER;
  if (kind === 'short') return 'This is a short code. It takes text messages, not calls.';
  if (kind !== 'line') return kind === 'partial' ? 'Enter a complete phone number.' : REAL_NUMBER;
  if (os.get().quick.airplane) return 'Turn off airplane mode to make a call.';
  const number = prettyNumber(input) === input ? storedNumber(input, getPlayer()?.phone) : input;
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
    digits: ''
  };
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
  if (party.kind === 'business') return reachBusiness(id, party);
  const actor = party.kind === 'stranger' ? strangerAt(party.number) : getActor(party.actorId ?? '');
  if (!actor) return end(id, 'no_answer');
  callNow.set((s) => {
    if (s.call?.id === id) s.call.actorId = actor.id;
  });
  await reachPerson(id, actor, party.kind === 'stranger');
}

const PROBLEM: Partial<Record<BrainError['problem'], string>> = {
  no_key: 'Nobody can pick up while Claude is not connected. Add a key in Settings.',
  bad_key: 'Nobody can pick up: Anthropic rejected the Claude key in Settings.',
  budget: 'Nobody can pick up: the daily budget for Claude is used up.',
  no_credit: 'Nobody can pick up: the Anthropic account is out of credit.'
};
function unreachable(id: Id, error?: unknown): void {
  const problem = error instanceof BrainError ? error.problem : 'no_key';
  const text = !brainAvailable('live') || PROBLEM[problem] ? PROBLEM[problem] : undefined;
  add(id, 'note', text ?? 'The call was dropped. No connection to Claude.');
  end(id, 'failed');
}

const RING_OUT = 24 * SECOND;

/** What this one person does when that number rings. The same tomorrow. */
function habit({ id, traits, relation }: Actor): string {
  if (relation.familiarity >= 12)
    return 'It is somebody they know well enough: mostly they do pick up, or text back why not.';
  return hash(`picks-up:${id}`) % 100 < 35 + traits.warmth * 40 - traits.skepticism * 10
    ? 'They do pick up numbers they hardly know when they are awake: it could be a delivery, a customer or the school.'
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
            text: `rings. The display says ${stranger ? `"${getPlayer()?.phone}", a number they do not know` : `"${playerName()}"`}.`,
            at: clock.now()
          }
        ],
        situation: `${playerName()} is calling them right now.${lastTalk(actor.id)} Decide whether they pick up, by who they are, what they are doing at this hour where they live, and whether they want to talk. ${habit(actor)} decision "reply": they pick up; messages is the one short thing they say when answering a phone (delayMinutes 0). "ignore": they let it ring or do not hear it. "later": they cannot talk now; messages may hold a text they send instead. "block": they reject the call.`
      },
      'live'
    );
  } catch (error) {
    if (isLive(id)) unreachable(id, error);
    return;
  }
  const ringing = (ms: Ms): Promise<void> => wait(Math.max(0, ms - (Date.now() - started)));
  if (result.decision === 'reply' && result.messages.length) {
    await ringing(chaos.float(4, 13) * SECOND);
    if (!send(id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
    await wait(350);
    return speakOut(id, 'them', result.messages.slice(0, 1));
  }
  if (result.decision === 'later')
    result.messages.forEach((body, i) =>
      schedule(
        'basics.text.say',
        { thread: numberOf(actor), actorId: actor.id, body },
        { in: Math.max(20 * SECOND, result.delayMs) + i * 9 * SECOND }
      )
    );
  await ringing(result.decision === 'block' ? 9 * SECOND : RING_OUT);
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
      sounds('beep');
      setTimeout(() => isLive(id) && sounds(null), 600);
      quietTimer = setTimeout(() => isLive(id) && end(id, 'remote'), 2 * MINUTE);
    }
  );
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
  if (!isOpen(menu, party))
    return speakOut(id, 'line', [menu.greeting, menu.closed], () => end(id, 'remote'));
  speakOut(id, 'line', [menu.greeting, choices(menu)], () => repeatMenu(id, menu, 1));
}

const choices = (menu: PhoneMenu): string =>
  `${menu.options.map(({ label }, i) => `For ${label}, press ${i + 1}.`).join(' ')} To speak with a representative, press 0. To hear these options again, press star.`;

function repeatMenu(id: Id, menu: PhoneMenu, times: number): void {
  quietTimer = setTimeout(() => {
    if (!isLive(id) || current()?.stage !== 'menu') return;
    if (times > 2)
      return speakOut(id, 'line', ["We didn't receive a response. Goodbye."], () => end(id, 'remote'));
    speakOut(id, 'line', [choices(menu)], () => repeatMenu(id, menu, times + 1));
  }, 9 * SECOND);
}

export function pressKey(key: string): void {
  if (calls.get().keypadTones) dtmf(key);
  const call = current();
  if (!call || !send(call.id, { type: 'digit', digit: key }) || call.stage !== 'menu') return;
  const menu = calls.get().menus[call.party];
  if (!menu) return;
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

/** Speech recognition of the machine kind: it knows its own words and "representative". */
function menuHears(call: Call, text: string): void {
  const menu = calls.get().menus[call.party];
  if (!menu) return;
  const words = new Set(text.toLowerCase().match(/[a-z]{3,}/g) ?? []);
  const spoken = /\b(representative|agent|operator|human|person|somebody|someone|zero)\b/i.test(text);
  const digit = /\b([0-9])\b/.exec(text)?.[1];
  if (digit) return pressKey(digit);
  if (spoken) return void queueUp(call, null);
  const hits = menu.options.map(
    ({ label }) =>
      label
        .toLowerCase()
        .match(/[a-z]{4,}/g)
        ?.filter((word) => words.has(word)).length ?? 0
  );
  const best = Math.max(0, ...hits);
  if (best) return void queueUp(call, menu.options[hits.indexOf(best)]);
  clearTimeout(quietTimer);
  speakOut(call.id, 'line', ["I'm sorry, I didn't get that.", choices(menu)], () =>
    repeatMenu(call.id, menu, 2)
  );
}

async function queueUp(call: Call, option: PhoneMenu['options'][number] | null): Promise<void> {
  const { id } = call;
  interrupt();
  clearTimeout(quietTimer);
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
      send(id, { type: 'stage', stage: 'queue' });
      setTimeout(
        () => {
          if (!isLive(id) || current()?.stage !== 'queue') return;
          send(id, { type: 'stage', stage: 'person' });
          void answer(
            id,
            `The caller ${option ? `chose "${option.label}" in the phone menu` : 'asked for a representative'} and waited ${seconds} seconds in the queue. You are the agent who takes the call now: say your first name and ask how you can help.`
          );
        },
        Math.max(4 * SECOND, ready - Date.now())
      );
    }
  );
}

/* --------------------------------------------------- the conversation --------------------------------------------- */

/** The player says something. */
export function say(text: string): void {
  const call = current();
  const words = text.trim();
  if (!words || call?.phase !== 'connected' || call.muted || call.heldAt) return;
  clearTimeout(quietTimer);
  silences = 0;
  interrupt();
  add(call.id, 'player', words);
  if (call.stage === 'menu') return menuHears(call, words);
  if (call.stage === 'voicemail') {
    quietTimer = setTimeout(() => isLive(call.id) && end(call.id, 'remote'), MINUTE);
    return;
  }
  if (call.stage !== 'person') return;
  // Two sentences typed in a row are one thought.
  clearTimeout(thinkTimer);
  thinkTimer = setTimeout(() => void answer(call.id), 650);
}

const HANG_UP: Ability = {
  id: 'hang_up',
  what: 'hang up after these words, when everything is said, they said goodbye, it is a wrong number, or they have had enough.',
  run: () => 'They hung up.'
};

function transcript(call: Call): TranscriptLine[] {
  return call.lines.flatMap(({ from, text, at }): TranscriptLine[] =>
    from === 'note'
      ? []
      : [
          from === 'player'
            ? { from: 'player', text, at }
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

async function answer(id: Id, moment?: string): Promise<void> {
  const call = current();
  if (!call || !isLive(id)) return;
  const heard = call.lines.length;
  callNow.set((s) => void (s.thinking = true));
  const party = partyNow(call);
  const actor = getActor(call.actorId ?? '') ?? (party.actorId ? getActor(party.actorId) : undefined);
  const situation = [
    call.direction === 'in'
      ? `They called ${playerName()}. Why: ${call.situation}`
      : `${playerName()} called them.${actor ? lastTalk(actor.id) : ''}`,
    'This is live speech: usually one message of one or two short sentences, the way people talk on the phone, with no stage directions, lists, links or emoji. Say goodbye before hanging up, unless they are fed up.',
    moment
  ]
    .filter(Boolean)
    .join('\n');
  const lines = transcript(call);
  const request = {
    channel: 'call' as const,
    situation,
    mustReply: true,
    transcript: lines.length
      ? lines
      : [{ from: 'other' as const, name: 'The line', text: 'is connected.', at: clock.now() }]
  };
  try {
    const result = party.desk
      ? await askDesk(
          {
            ...party.desk,
            abilities: (account) => [...(party.desk?.abilities?.(account) ?? []), HANG_UP]
          },
          request,
          'live'
        )
      : actor && (await converse({ ...request, actorId: actor.id, abilities: [HANG_UP] }, 'live'));
    if (!isLive(id)) return;
    callNow.set((s) => void (s.thinking = false));
    if (!result?.messages.length) return end(id, 'remote');
    // The player went on talking in the meantime: this answer would be to something old.
    const latest = current()?.lines ?? [];
    if (latest.slice(heard).some(({ from }) => from === 'player')) return void answer(id);
    const over =
      result.actions?.some(({ abilityId }) => abilityId === 'hang_up') || result.decision === 'block';
    const deeds = party.desk
      ? ((result.actions ?? []) as DeskAction[]).filter(({ abilityId }) => abilityId !== 'hang_up')
      : [];
    if (deeds.length) void carryOut(deeds);
    const say = (): void =>
      speakOut(
        id,
        'them',
        result.messages,
        over ? () => (voiceTimer = setTimeout(() => end(id, 'remote'), 700)) : undefined
      );
    if (current()?.heldAt) queue.push(...result.messages.map((text) => ({ from: 'them' as const, text })));
    else say();
  } catch (error) {
    if (!isLive(id)) return;
    callNow.set((s) => void (s.thinking = false));
    if (error instanceof BrainError && error.problem === 'refused') return end(id, 'remote');
    unreachable(id, error);
  }
}

/* ----------------------------------------------------- buttons ---------------------------------------------------- */

export function hangUp(): void {
  const call = current();
  if (!call) return;
  if (call.phase === 'incoming') return decline();
  end(call.id, call.phase === 'connected' ? 'hung_up' : 'cancelled');
}

export function setMuted(on: boolean): void {
  const call = current();
  if (call) send(call.id, { type: 'mute', on });
}

export function setHeld(on: boolean): void {
  const call = current();
  if (!call || !send(call.id, { type: 'hold', at: on ? clock.now() : null })) return;
  clearTimeout(holdTimer);
  if (on) {
    const waiting = queue;
    const { speaking } = callNow.get();
    interrupt();
    if (speaking) clearTimeout(voiceTimer);
    queue = waiting;
    clearTimeout(quietTimer);
    const temper = getActor(call.actorId ?? '')?.traits.temper ?? 0.4;
    if (call.stage === 'person')
      holdTimer = setTimeout(() => end(call.id, 'remote'), (6 - 4 * temper) * MINUTE);
    return;
  }
  const seconds = Math.round((clock.now() - (call.heldAt ?? clock.now())) / SECOND);
  if (queue.length) nextLine(call.id);
  else if (call.stage === 'person')
    void answer(
      call.id,
      `The player had put them on hold for ${seconds} seconds and is back on the line now.`
    );
}

export function setSpeaker(on: boolean): void {
  calls.set((s) => void (s.speaker = on));
  if (!on && stopVoice) {
    stopVoice();
    stopVoice = null;
    const { speaking, call } = callNow.get();
    if (!speaking || !call) return;
    const left = Math.max(300, speaking.at + speaking.ms - clock.now());
    voiceTimer = setTimeout(() => {
      callNow.set((s) => void (s.speaking = null));
      nextLine(call.id);
    }, left);
  }
}

export function setHoldMusic(on: boolean): void {
  calls.set((s) => void (s.holdMusic = on));
  if (current()?.stage === 'queue') sounds(on ? 'hold' : null);
}

/* ---------------------------------------------------- incoming ---------------------------------------------------- */

const RING_FOR = 27 * SECOND;

function ring({ actorId, situation, opening }: { actorId: Id; situation: string; opening?: string }): void {
  const actor = getActor(actorId);
  if (!actor?.simulatable) return;
  const number = numberOf(actor);
  if (isBlocked(number)) return;
  const { quick } = os.get();
  const starred = contactsState.get().favourites.includes(actorId);
  const reachable =
    !quick.airplane &&
    (!quick.dnd || starred) &&
    !osUi.get().off &&
    getPlayer()?.setupComplete &&
    brainAvailable('live') &&
    !current();
  const call: Call = {
    id: newId('call'),
    direction: 'in',
    number,
    party: partyOfActor(actor).key,
    actorId,
    phase: 'incoming',
    startedAt: clock.now(),
    muted: false,
    lines: [],
    digits: '',
    situation,
    opening
  };
  if (!reachable) {
    logCall({ ...call, phase: 'ended', end: 'missed', endedAt: call.startedAt }, call.startedAt);
    return unanswered(actor, situation, opening, false, call.startedAt);
  }
  osUi.set((s) => void (s.asleep = false));
  begin(call);
  sounds('ringtone');
  setTimeout(() => {
    const now = current();
    if (now?.id === call.id && now.phase === 'incoming' && now.stage !== 'screening') end(call.id, 'missed');
  }, RING_FOR);
}

/** Stops the noise, not the call (the volume key does the same on a real phone). */
export const silenceRinger = (): void => sounds(null);

export function pickUp(): void {
  const call = current();
  if (call?.phase !== 'incoming') return;
  const screened = call.lines.some(({ from }) => from === 'them');
  if (!send(call.id, { type: 'connect', at: clock.now(), stage: 'person' })) return;
  const { opening } = call;
  if (opening && !screened) setTimeout(() => isLive(call.id) && speakOut(call.id, 'them', [opening]), 700);
  else
    void answer(
      call.id,
      screened
        ? 'The player heard what they told the screening and has picked up now. Go on from there.'
        : 'The player has just picked up and said hello. Say who is calling and what it is about.'
    );
}

export function decline(message?: string): void {
  const call = current();
  if (!call) return;
  end(call.id, 'declined');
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
    add(call.id, 'them', result.messages.join(' '));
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

/** Nobody picked up. The missed call shows at once; whether they leave a message is up to them. */
function unanswered(
  actor: Actor,
  situation: string,
  opening: string | undefined,
  declined: boolean,
  at: Ms
): void {
  const { name } = shownAt(numberOf(actor));
  if (!declined)
    notify({ appId: 'phone', title: 'Missed call', body: name, path: '/recents', group: 'calls', at });
  schedule(
    'basics.call.voicemail',
    { actorId: actor.id, situation, opening, declined },
    { in: chaos.float(18, 50) * SECOND }
  );
}

async function leaveVoicemail(
  { actorId, situation, declined }: { actorId: Id; situation: string; declined: boolean },
  at: Ms,
  waited: Ms
): Promise<void | { retryIn: Ms }> {
  const actor = getActor(actorId);
  if (!actor || waited > 2 * HOUR) return;
  if (!brainAvailable('react')) return;
  try {
    const { messages } = await converse({
      actorId,
      channel: 'call',
      situation: `They called ${playerName()}. Why: ${situation}\nNobody picked up${declined ? ' (the call was declined)' : ''} and they hear: "Please leave a message after the tone." decision "reply" with one message: what they say on the voicemail, as spoken words, with their name if the player may not know the voice. "ignore": they hang up without a word, as most people do when it is not important.`,
      transcript: [{ from: 'other', name: 'Voicemail', text: 'Please leave a message after the tone.', at }]
    });
    const text = messages.join(' ');
    if (!text) return;
    const number = numberOf(actor);
    calls.set(
      (s) =>
        void s.voicemails.unshift({
          id: newId('vm'),
          at,
          number,
          actorId,
          text,
          durationMs: speakingTime(text) + 1500,
          heard: false
        })
    );
    notify({
      appId: 'phone',
      title: `Voicemail from ${shownAt(number).name}`,
      body: text,
      path: '/voicemail',
      group: 'voicemail',
      at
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

export function startCalls(): Unsubscribe[] {
  provide('calls', { ring });
  return [
    onTask('basics.call.voicemail', (payload, task) => leaveVoicemail(payload, task.at, waitedFor(task))),
    onTask('basics.call.heard', (payload, task) => hearVoicemail(payload, waitedFor(task))),
    () => {
      stopTalking();
      sounds(null);
      callNow.set((s) => void (s.call = null));
    }
  ];
}

/** Colour of the calling card, the same for the same person. */
export const cardHue = (key: string): number => hash(`card:${key}`) % 360;
export type { Stage };
