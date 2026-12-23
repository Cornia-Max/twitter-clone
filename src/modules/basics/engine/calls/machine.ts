import type { Id, Ms } from '@/contracts/common';
import type { IncomingCall } from '@/contracts/system';

export type Phase = 'dialing' | 'ringing' | 'incoming' | 'connected' | 'ended';
/** Who or what is on the line while connected. */
export type Stage = 'person' | 'menu' | 'queue' | 'voicemail' | 'announcement' | 'screening';
export type EndReason =
  'hung_up' | 'remote' | 'cancelled' | 'declined' | 'missed' | 'no_answer' | 'busy' | 'failed';

export interface CallLine {
  id: Id;
  /** `line`: a recording; `screen`: the phone's own assistant; `note`: what the phone says about the call. */
  from: 'player' | 'them' | 'line' | 'screen' | 'note';
  text: string;
  at: Ms;
  /** Autopilot said it in the player's place. */
  bot?: boolean;
}

/** Somebody else speaks for the player: Autopilot. */
export interface Seat {
  /** What it calls itself. */
  name: string;
  /** The player hears both voices. */
  audible: boolean;
}

export interface Call extends Pick<IncomingCall, 'as' | 'subject' | 'matter' | 'from' | 'spam'> {
  id: Id;
  direction: 'in' | 'out';
  number: string;
  /** Party.key of whoever is behind the number. */
  party: string;
  actorId?: Id;
  phase: Phase;
  stage?: Stage;
  startedAt: Ms;
  connectedAt?: Ms;
  endedAt?: Ms;
  end?: EndReason;
  heldAt?: Ms;
  muted: boolean;
  lines: CallLine[];
  /** Keys pressed during the call. */
  digits: string;
  /** Why they call, for incoming calls and for those that answer one. */
  situation?: string;
  opening?: string;
  /** While Autopilot has the call. */
  bot?: Seat;
  /** What Autopilot called itself, when it spoke first and the player took over. */
  tookOver?: string;
}

export type CallEvent =
  | { type: 'ring' }
  | { type: 'connect'; at: Ms; stage: Stage }
  | { type: 'stage'; stage: Stage }
  | { type: 'say'; line: CallLine }
  /** A line goes on while it is being spoken, or ends where somebody cut in. Empty: it was never heard. */
  | { type: 'text'; id: Id; text: string }
  | { type: 'digit'; digit: string }
  | { type: 'mute'; on: boolean }
  | { type: 'hold'; at: Ms | null }
  /** Without a seat the player has the call themselves from now on. */
  | { type: 'bot'; seat?: Seat }
  | { type: 'end'; at: Ms; reason: EndReason };

/** What can end a call in which phase. A call that has ended stays as it ended. */
const ENDS: Record<Exclude<Phase, 'ended'>, EndReason[]> = {
  dialing: ['cancelled', 'failed', 'busy'],
  ringing: ['cancelled', 'no_answer', 'declined', 'busy', 'failed'],
  incoming: ['declined', 'missed'],
  connected: ['hung_up', 'remote', 'failed']
};

/** The next state, or the very same object when the event makes no sense now (a late answer, a double tap). */
export function step(call: Call, event: CallEvent): Call {
  if (call.phase === 'ended') return call;
  const live = call.phase === 'connected';
  switch (event.type) {
    case 'ring':
      return call.phase === 'dialing' ? { ...call, phase: 'ringing' } : call;
    case 'connect':
      if (live || (call.phase === 'incoming' && event.stage === 'menu')) return call;
      return {
        ...call,
        phase: 'connected',
        stage: event.stage,
        connectedAt: event.at,
        lines: call.lines
      };
    case 'stage':
      // Screening happens while it still rings; everything else needs an open line.
      return (event.stage === 'screening' ? call.phase === 'incoming' : live) && call.stage !== event.stage
        ? { ...call, stage: event.stage }
        : call;
    case 'say':
      return live || event.line.from === 'note' || call.stage === 'screening'
        ? { ...call, lines: [...call.lines, event.line] }
        : call;
    case 'text':
      return {
        ...call,
        lines: call.lines.flatMap((line) =>
          line.id !== event.id ? [line] : event.text ? [{ ...line, text: event.text }] : []
        )
      };
    case 'digit':
      return live && /^[\d*#]$/.test(event.digit)
        ? { ...call, digits: (call.digits + event.digit).slice(-40) }
        : call;
    case 'mute':
      return live && call.muted !== event.on ? { ...call, muted: event.on } : call;
    case 'hold':
      if (!live || (event.at === null) === (call.heldAt === undefined)) return call;
      return { ...call, heldAt: event.at ?? undefined };
    case 'bot':
      return { ...call, bot: event.seat, ...(!event.seat && call.bot && { tookOver: call.bot.name }) };
    case 'end':
      return ENDS[call.phase].includes(event.reason)
        ? { ...call, phase: 'ended', end: event.reason, endedAt: event.at, heldAt: undefined }
        : call;
  }
}

export const talkTime = (call: Pick<Call, 'connectedAt' | 'endedAt'>, now: Ms): Ms =>
  call.connectedAt !== undefined ? Math.max(0, (call.endedAt ?? now) - call.connectedAt) : 0;

export type Outcome =
  'answered' | 'missed' | 'declined' | 'no_answer' | 'cancelled' | 'busy' | 'voicemail' | 'failed';

/** What the call log calls it. */
export function outcomeOf(call: Call): Outcome {
  if (call.connectedAt !== undefined)
    return call.stage === 'voicemail' ? 'voicemail' : call.stage === 'announcement' ? 'failed' : 'answered';
  switch (call.end) {
    case 'missed':
      return 'missed';
    case 'declined':
      return call.direction === 'in' ? 'declined' : 'no_answer';
    case 'busy':
      return 'busy';
    case 'no_answer':
      return 'no_answer';
    case 'cancelled':
      return 'cancelled';
    default:
      return 'failed';
  }
}
