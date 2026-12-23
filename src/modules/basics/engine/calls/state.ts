import { createSlice } from '@/kernel/slice';
import { outcomeOf, talkTime } from './machine';
import type { Id, Ms } from '@/contracts/common';
import type { IncomingCall } from '@/contracts/system';
import type { Call, CallLine, Outcome } from './machine';

export interface LogEntry extends Pick<IncomingCall, 'as' | 'subject' | 'matter' | 'spam'> {
  id: Id;
  at: Ms;
  direction: 'in' | 'out';
  outcome: Outcome;
  durationMs: Ms;
  number: string;
  actorId?: Id;
  seen: boolean;
  /** Live captions of the call, for a while. */
  lines?: Pick<CallLine, 'from' | 'text' | 'at' | 'bot'>[];
  /** Somebody was still talking when this was written. Found at the next start, the page was closed in the middle. */
  open?: boolean;
  /** It was still ringing when this was written: closing the page then is not picking up. */
  rings?: boolean;
  /** Why they called. */
  situation?: string;
  /** The line went dead before it was over. */
  broke?: boolean;
  /** Autopilot took it, under that name. `tookOver`: until the player did. */
  bot?: string;
  tookOver?: boolean;
}

export interface Voicemail {
  id: Id;
  at: Ms;
  number: string;
  actorId?: Id;
  text: string;
  durationMs: Ms;
  heard: boolean;
  /** Who of an office spoke. */
  as?: IncomingCall['as'];
}

/** The recorded menu of a company, written once and then the same at every call. */
export interface PhoneMenu {
  greeting: string;
  options: { label: string; says: string }[];
  alwaysOpen: boolean;
  closed: string;
}

export const calls = createSlice(
  'basics_calls',
  () => ({
    log: [] as LogEntry[],
    voicemails: [] as Voicemail[],
    menus: {} as Record<string, PhoneMenu>,
    /** Louder. Everybody is heard without it, too. */
    speaker: false,
    holdMusic: false,
    keypadTones: true,
    /** Whose calls make the phone ring. The others are missed calls and may leave a message. */
    whoRings: 'everyone' as 'everyone' | 'dealt' | 'contacts',
    /** Rang while the phone had no signal. The network tells about them once it is back. */
    unreached: [] as { input: IncomingCall; at: Ms }[]
  }),
  {
    compact: (s) => ({
      ...s,
      log: s.log.slice(0, 500).map((entry, i) => (i < 80 ? entry : { ...entry, lines: undefined })),
      voicemails: s.voicemails.slice(0, 100)
    })
  }
);

/** The call on the line right now. It ends when the page is closed, like a call when the phone dies. */
export const callNow = createSlice(
  'basics_call_now',
  () => ({
    call: null as Call | null,
    /** The player went back to other apps; the call goes on. */
    minimized: false,
    /** The player writes what they say. The microphone is closed meanwhile. */
    typing: false,
    /** The other side is thinking about what to say. */
    thinking: false,
    /** The line being spoken, and how many of its characters have been heard. */
    speaking: null as { id: Id; heard: number } | null,
    /** Somebody else rings while the player is on the phone. */
    waiting: null as { input: IncomingCall; number: string; at: Ms } | null
  }),
  { persist: false }
);

/** Keeps the log in step with the call, so that even a call cut off by closing the page is in it. */
export function logCall(call: Call, now: Ms): void {
  const outcome: Outcome =
    call.phase === 'ended' || call.phase === 'connected'
      ? outcomeOf(call)
      : call.direction === 'in'
        ? 'missed'
        : 'cancelled';
  const entry: LogEntry = {
    id: call.id,
    at: call.startedAt,
    direction: call.direction,
    outcome,
    durationMs: talkTime(call, now),
    number: call.number,
    actorId: call.actorId,
    seen: call.direction === 'out' || outcome !== 'missed',
    ...(call.phase === 'connected' && call.stage === 'person' && { open: true }),
    ...(call.phase === 'incoming' && { rings: true }),
    ...(call.situation && { situation: call.situation }),
    ...(call.as && { as: call.as }),
    ...(call.subject && { subject: call.subject }),
    ...(call.matter && { matter: call.matter }),
    ...(call.spam && { spam: true }),
    ...((call.bot || call.tookOver) && { bot: call.bot?.name ?? call.tookOver }),
    ...(call.tookOver && { tookOver: true }),
    ...(call.end === 'failed' && call.connectedAt !== undefined && { broke: true }),
    ...(call.lines.length && {
      lines: call.lines
        .slice(-120)
        .map(({ from, text, at, bot }) => ({ from, text, at, ...(bot && { bot }) }))
    })
  };
  calls.set((s) => {
    const at = s.log.findIndex(({ id }) => id === call.id);
    // Newest first, also when what was missed during a skip arrives late.
    if (at < 0) {
      const place = s.log.findIndex((one) => one.at <= entry.at);
      s.log.splice(place < 0 ? s.log.length : place, 0, entry);
    } else s.log[at] = entry;
  });
}

export const missedCalls = (): number =>
  calls.get().log.filter(({ outcome, seen }) => outcome === 'missed' && !seen).length;
