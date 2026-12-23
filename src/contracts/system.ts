import type { Id, Ms } from './common';

/** Somebody rings the player. */
export interface IncomingCall {
  actorId: Id;
  /** Why they ring and what they want from it, for whoever speaks. */
  situation: string;
  /** Their exact first words, where it is a recording or was written before. */
  opening?: string;
  /** Who of an office is speaking. The same person when the player rings back. */
  as?: { name: string; role: string };
  /** What it is about, in two to six words. Real business lines show it on the display. */
  subject?: string;
  /** What they have in front of them and can do while they talk, see `callKind` in src/world/ringing.ts. */
  matter?: { kind: string; ref: string };
  /** How they come to have the number, when the player asks. */
  from?: string;
  /** The player asked for this call or agreed to it. It gets through whatever the settings say about strangers. */
  expected?: boolean;
  /** Rings from another number than their own: somebody who does not want to be found. */
  number?: string;
  /** The network has had complaints about that number. */
  spam?: boolean;
  /** It rang back then, while nobody could hear it: it is only a missed call. */
  at?: Ms;
}

/** The Phone app. */
export interface CallsService {
  /** Makes the player's phone ring. If they pick up, the actor speaks. Whoever has a reason uses `ringPlayer`. */
  ring(input: IncomingCall): void;
  /** Somebody is on the line, or it is ringing. */
  busy?(): boolean;
  /** What was said on the phone with them lately, for a prompt; '' when nothing was. */
  spoke?(actorId: Id): string;
  /** They rang lately and did not reach the player: what they wanted, for a prompt; '' otherwise. */
  tried?(actorId: Id): string;
  /** Whether the two have been on the phone since then, whoever rang. */
  talkedSince?(actorId: Id, since: Ms): boolean;
  /** Dials a number as if the player had, and opens the call. Returns why not, when the phone refuses. */
  dial(number: string): string | null;
  /** Something about this call was settled on the screen: whoever is on the line speaks next. */
  goOn?(callId: Id, moment: string): void;
  /** Brings a call that was put away back over everything, also over the lock screen. */
  show?(): void;
}

export interface CalendarEvent {
  id: Id;
  title: string;
  startsAt: Ms;
  endsAt: Ms;
  location?: string;
  notes?: string;
  /** Opened from the reminder: 'linkedin:/messaging/abc' or an https URL. */
  link?: string;
  /** Minutes before start. */
  remindBefore?: number;
  source: 'player' | 'invite';
}

/** The Calendar app: interviews, investor calls, maintenance windows, tax deadlines. */
export interface CalendarService {
  events(range?: { from: Ms; to: Ms }): CalendarEvent[];
  add(event: Omit<CalendarEvent, 'id'>): CalendarEvent;
  remove(id: Id): void;
  /** The public holiday that is kept on that day in a country ('JM', 'US', ...), by its name: offices are closed then. */
  holiday(country: string, at: Ms, timeZone: string): string | undefined;
}

/** Something physical arrived at the player's door (or loading dock). */
export interface DeliveredOrder {
  orderId: Id;
  at: Ms;
  items: {
    title: string;
    category: string;
    quantity: number;
    priceCents: number;
    /** GPU SKU id when it is a graphics card or accelerator. */ gpuSkuId?: string;
  }[];
}
