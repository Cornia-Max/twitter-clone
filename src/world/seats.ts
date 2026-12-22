import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';

/** The chairs the player has been put into by the board of an organisation that exists. */

export interface BoardMember {
  /** Actor id. */
  id: Id;
  /** 'Chair', 'Represents the largest investor'. */
  role: string;
  /** What this person wants from the company. */
  interest: string;
  /** How much they still put up with, 0..1. */
  trust: number;
  /** What they say about the player at the moment, in their own words. */
  view: string;
}

export interface BoardMinute {
  at: Ms;
  kind: 'appointment' | 'praise' | 'question' | 'worry' | 'warning' | 'notice' | 'vote';
  /** What the board wrote or decided. */
  text: string;
}

/** Something that lands on the desk and wants a yes, a no or another idea. */
export interface Decision {
  id: Id;
  at: Ms;
  /** Who brings it. */
  by: Id;
  title: string;
  /** What it is about and what they would do. */
  text: string;
  dueAt: Ms;
  /** What happens when nobody decides. */
  otherwise: string;
  threadId: Id;
  status: 'open' | 'answered' | 'lapsed';
}

export interface Appointment {
  id: Id;
  at: Ms;
  endAt: Ms;
  title: string;
  where: string;
  with?: Id;
  /** What they say when it begins. */
  opens: string;
  done?: boolean;
}

export interface Seat {
  companyId: Id;
  name: string;
  domain?: string;
  /** What the job is called there. */
  title: string;
  since: Ms;
  status: 'active' | 'left' | 'removed';
  endedAt?: Ms;
  endReason?: string;
  /** Per year, as in the contract that is signed or on the table. */
  salaryCents: Cents;
  /** Part of the company promised over four years. */
  grant: number;
  /** Part of that which is already the player's. */
  vested: number;
  agreementId?: Id;
  signedAt?: Ms;
  /** Who sat there until now. */
  predecessor?: { name: string; title: string; actorId?: Id };
  board: BoardMember[];
  goals: string[];
  /** Newest first. */
  minutes: BoardMinute[];
  warnedAt?: Ms;
  /** The board meets about the player then. */
  voteAt?: Ms;
  votes?: { id: Id; stays: boolean; why: string }[];
  /** Newest first: what the board will want to talk about. */
  notes: { at: Ms; text: string; weight: number }[];
  decisions: Decision[];
  calendar: Appointment[];
  /** What the player said about living where the company is. Missing as long as nobody has asked. */
  home?: 'moved' | 'stays';
}

export const seats = createSlice('seats', () => ({ byId: {} as Record<Id, Seat> }), {
  compact: (s) => ({
    byId: Object.fromEntries(
      Object.entries(s.byId).map(([id, seat]) => [
        id,
        {
          ...seat,
          minutes: seat.minutes.slice(0, 60),
          notes: seat.notes.slice(0, 40),
          decisions: seat.decisions.slice(0, 40),
          calendar: seat.calendar.slice(-40)
        }
      ])
    )
  })
});

export const getSeat = (companyId: Id | undefined): Seat | undefined =>
  companyId ? seats.get().byId[companyId] : undefined;
export const activeSeat = (companyId: Id | undefined): Seat | undefined => {
  const seat = getSeat(companyId);
  return seat?.status === 'active' ? seat : undefined;
};
export const useSeats = (): Seat[] =>
  Object.values(seats.use((s) => s.byId)).sort((a, b) => b.since - a.since);
export function editSeat(companyId: Id, recipe: (draft: Seat) => void): Seat | undefined {
  seats.set((s) => {
    if (s.byId[companyId]) recipe(s.byId[companyId]);
  });
  return getSeat(companyId);
}

/** Something the board hears about sooner or later. `weight` 0..1: how much of a matter for them it is. */
export function forTheBoard(companyId: Id, at: Ms, text: string, weight: number): void {
  editSeat(companyId, (s) => void (s.status === 'active' && s.notes.unshift({ at, text, weight })));
}
