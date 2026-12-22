import { createSlice } from '@/kernel/slice';
import { outcomeOf, talkTime } from './machine';
import type { Id, Ms } from '@/contracts/common';
import type { Call, CallLine, Outcome } from './machine';

export interface LogEntry {
  id: Id;
  at: Ms;
  direction: 'in' | 'out';
  outcome: Outcome;
  durationMs: Ms;
  number: string;
  actorId?: Id;
  seen: boolean;
  /** Live captions of the call, for a while. */
  lines?: Pick<CallLine, 'from' | 'text' | 'at'>[];
}

export interface Voicemail {
  id: Id;
  at: Ms;
  number: string;
  actorId?: Id;
  text: string;
  durationMs: Ms;
  heard: boolean;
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
    /** Reads the other side aloud through the computer's speaker. */
    speaker: false,
    holdMusic: false,
    keypadTones: true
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
    /** The other side is thinking about what to say. */
    thinking: false,
    /** The line being spoken, revealed word by word. */
    speaking: null as { id: Id; at: Ms; ms: Ms } | null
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
    ...(call.lines.length && {
      lines: call.lines.slice(-120).map(({ from, text, at }) => ({ from, text, at }))
    })
  };
  calls.set((s) => {
    const at = s.log.findIndex(({ id }) => id === call.id);
    if (at < 0) s.log.unshift(entry);
    else s.log[at] = entry;
  });
}

export const missedCalls = (): number =>
  calls.get().log.filter(({ outcome, seen }) => outcome === 'missed' && !seen).length;
