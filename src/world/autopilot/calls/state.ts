import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { oneLine, quoted } from '@/brain/quote';
import { createSlice } from '@/kernel/slice';
import { commits, mostMoney } from '../reading';
import { inDigits } from './sums';
import type { Cents, Id, Ms } from '@/contracts/common';

/* Calls that Autopilot has for the player: which ones, what was said, and the one on the line right now. */

/** `unknown`: companies and numbers nobody has saved. Whoever the player talks to privately rings for them. */
export type Takes = 'everyone' | 'unknown' | 'none';
export const TAKES: { id: Takes; label: string; what: string }[] = [
  { id: 'everyone', label: 'Everyone', what: 'Friends and family, too' },
  {
    id: 'unknown',
    label: 'Companies and numbers I don\u2019t know',
    what: 'People you know ring for you. If you do not pick up, it takes a message'
  },
  { id: 'none', label: 'None', what: 'Every call rings for you' }
];

export interface Said {
  /** `bot`: Autopilot. `me`: the player, after they took over. `line`: a recording. */
  by: 'bot' | 'me' | 'them' | 'line';
  text: string;
}

/** One call it had, for as long as somebody may ask about it. */
export interface PhoneTalk {
  /** The same as in the list of calls. */
  id: Id;
  companyId: Id;
  run: Id;
  at: Ms;
  direction: 'in' | 'out';
  who: string;
  number: string;
  actorId?: Id;
  /** What stood on the display. */
  about?: string;
  /** Why it rang them, in its own words. */
  goal?: string;
  /** The line of the log that made it ring them. */
  matter?: Id;
  /** It only takes a message. */
  message?: boolean;
  lines: Said[];
  seconds: number;
  /** `on`: somebody is talking. `over`: hung up, it is thinking about what follows. */
  state: 'on' | 'over' | 'done';
  tookOver?: boolean;
  /** Something came up that the player decides. */
  pending?: string[];
  /** What the player told it for this call: whispered, or said yes to before it rang. It holds until the end. */
  orders?: string[];
  /** The orders were given before the call, as a yes to a question. */
  approved?: boolean;
  /** How often it has tried to reach them for this. */
  tries?: number;
  title?: string;
  wanted?: string;
  result?: string;
  open?: string[];
}

export const phoneTalks = createSlice(
  'autopilot_calls',
  () => ({
    takes: 'unknown' as Takes,
    /** People whose calls ring for the player whatever is set. */
    letRing: [] as Id[],
    /** What it calls itself on the phone. */
    name: '',
    /** Newest first. */
    talks: [] as PhoneTalk[],
    /** When it last rang somebody itself, by number. */
    rang: {} as Record<string, Ms>
  }),
  {
    compact: (s) => ({
      ...s,
      talks: s.talks.slice(0, 80).map((t, i) => (i < 30 ? t : { ...t, lines: t.lines.slice(-6) })),
      rang: Object.fromEntries(Object.entries(s.rang).filter(([, at]) => clock.now() - at < DAY))
    })
  }
);

export const botName = (): string => phoneTalks.get().name.trim() || 'Autopilot';
/** Somebody it has on the line, or has just had: what is open with them is settled there, not in writing beside it. */
export const onPhoneWith = (actorId?: Id): boolean =>
  !!actorId &&
  phoneTalks
    .get()
    .talks.some((t) => t.actorId === actorId && t.state !== 'done' && clock.now() - t.at < HOUR);
/** They have talked on the phone since then: what was going to be written to them may no longer fit. */
export const phonedSince = (at: Ms, actorId?: Id): boolean =>
  !!actorId &&
  phoneTalks
    .get()
    .talks.some((t) => t.actorId === actorId && (t.state === 'on' || t.at + t.seconds * SECOND > at));
/** What was said with them on the phone lately, short: whoever writes to them has to know it, with its sums. */
export function calledLately(actorId?: Id): string | undefined {
  const talk =
    actorId &&
    phoneTalks
      .get()
      .talks.find(
        (t) => t.actorId === actorId && t.state === 'done' && !!t.title && clock.now() - t.at < 14 * DAY
      );
  if (!talk) return undefined;
  const lines = talk.lines
    .slice(-8)
    .map(
      ({ by, text }) => `${by === 'them' ? 'They' : by === 'line' ? 'Recording' : 'You'}: ${oneLine(text)}`
    )
    .join('\n');
  // Without this it would take back in writing what the person has agreed to over its head.
  const yes = talk.orders?.length
    ? `\nWhat the person themselves told you to say there, so it is decided and stands, whatever the limits are: ${talk.orders.map((one) => quoted(one)).join(' ')}`
    : '';
  return `${oneLine(`${talk.title}. ${talk.result ?? ''}`)}\n${lines.slice(-1600)}${yes}`;
}
/** Up to which sum the player has said yes to these people themselves, on the phone or before it rang them. */
export function agreedWith(actorId?: Id): Cents {
  const orders = actorId
    ? phoneTalks
        .get()
        .talks.find((t) => t.actorId === actorId && t.orders?.length && clock.now() - t.at < 3 * DAY)?.orders
    : undefined;
  return Math.max(0, ...(orders ?? []).filter(commits).map((text) => mostMoney(inDigits(text)))) * 100;
}
export const talkOf = (id: Id): PhoneTalk | undefined => phoneTalks.get().talks.find((t) => t.id === id);
export const changeTalk = (id: Id, change: Partial<PhoneTalk>): void =>
  phoneTalks.set((s) => {
    const talk = s.talks.find((t) => t.id === id);
    if (talk) Object.assign(talk, change);
  });
export const keepTalk = (talk: PhoneTalk): void =>
  phoneTalks.set((s) => {
    s.talks = [talk, ...s.talks.filter(({ id }) => id !== talk.id)];
  });

export const setLetRing = (actorId: Id, on: boolean): void =>
  phoneTalks.set((s) => {
    s.letRing = s.letRing.filter((id) => id !== actorId);
    if (on) s.letRing.push(actorId);
  });

/* ----------------------------------------------- the one on the line --------------------------------------------- */

export interface LiveLine {
  id: Id;
  by: Said['by'] | 'note';
  text: string;
}
export interface LiveCall {
  id: Id;
  companyId: Id;
  bot: string;
  who: string;
  /** Who of an office speaks: 'Dana, account manager'. */
  as?: string;
  about?: string;
  number: string;
  avatarUrl?: string;
  business: boolean;
  /** Words from there are Claude in the voice of a real organisation. */
  simulated: boolean;
  known: boolean;
  spam?: boolean;
  direction: 'in' | 'out';
  goal?: string;
  message?: boolean;
  step: 'ringing' | 'dialing' | 'menu' | 'queue' | 'voicemail' | 'talking' | 'ended';
  connectedAt?: Ms;
  endedAt?: Ms;
  lines: LiveLine[];
  speaking: { id: Id; heard: number } | null;
  thinking: 'bot' | 'them' | null;
  audible: boolean;
  /** Somebody else rings meanwhile. */
  waiting?: { who: string; about?: string };
}

export const liveCall = createSlice(
  'autopilot_call_now',
  () => ({
    call: null as LiveCall | null,
    /** The player has its screen open. */
    watched: false,
    /** Why the call that rings now is left to the player, when it could not take it. */
    why: undefined as string | undefined,
    /** `used`: it has done it in its own words. `late`: the call ended before. */
    whispers: [] as { text: string; used: boolean; late?: boolean }[]
  }),
  { persist: false }
);

/** What the player can do with it. The Phone app gives these. */
export interface CallControls {
  takeOver: () => void;
  listen: (on: boolean) => void;
  whisper: (text: string) => void;
  hangUp: () => void;
  /** Takes whoever rings meanwhile: Autopilot says goodbye to the other one. */
  answerOther: () => void;
}
let controls: CallControls | undefined;
export const holdLine = (given: CallControls): (() => void) => {
  controls = given;
  return () => void (controls = undefined);
};
export const onTheLine = (): CallControls | undefined => controls;
