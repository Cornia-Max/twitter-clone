import type { Id, Ms } from './common';

/** The Phone app. */
export interface CallsService {
  /** Makes the player's phone ring. If they pick up, the actor speaks through `converse({ channel: 'call' })`. */
  ring(input: { actorId: Id; situation: string; opening?: string }): void;
  /** Dials a number as if the player had, and opens the call. Returns why not, when the phone refuses. */
  dial(number: string): string | null;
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
