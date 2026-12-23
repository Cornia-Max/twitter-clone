import type { Gesture, Look } from '../stage/types';
import type { Actor, Conduct } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Place, Visit } from '@/contracts/outside';
import type { LonLat } from './geo';

export type Mode = 'walk' | 'run' | 'cab' | 'transit' | 'train' | 'flight';

/** One stretch of a journey, in milliseconds after leaving. */
export interface Leg {
  kind: Mode | 'wait';
  label: string;
  from: Ms;
  to: Ms;
  /** Waiting happens where the leg before ended. */
  path?: LonLat[];
}

export interface TravelOption {
  mode: Mode;
  legs: Leg[];
  durationMs: Ms;
  fareCents: Cents;
}

export interface Trip extends TravelOption {
  id: Id;
  from: Place;
  to: Place;
  departAt: Ms;
  arriveAt: Ms;
  /** On the way back to where the journey began. */
  turnedBack?: boolean;
  /** Somebody else drives and decides: 'Police car', 'Ambulance'. */
  takenBy?: string;
  /** Part of a booked trip, see ./journey. */
  journey?: { id: Id; way: 'out' | 'back' };
}

/** An appointment as this module keeps it. */
export interface Appointment extends Visit {
  calendarId?: Id;
  /** Told to set off. */
  remindedAt?: Ms;
  /** What came of it. */
  summary?: string;
  endedAt?: Ms;
  /** When somebody who came to the player got there. */
  cameAt?: Ms;
}

export interface ScenePerson {
  /** 'p1': how the model and the stage refer to them. */
  id: string;
  /** Someone the world already knows. */
  actorId?: Id;
  /** Someone met here for the first time: kept with the scene until there is a reason to remember them. */
  stranger?: Actor;
  name: string;
  /** The player has heard the name. Until then they are what they look like. */
  known?: boolean;
  /** What one would call them at a glance: 'the barista'. */
  role: string;
  look: Look;
  spotId: string;
  gesture: Gesture;
  /** What they came for and would not say. Never shown. */
  agenda: string;
  present: boolean;
}

export interface SceneLine {
  id: Id;
  at: Ms;
  /** 'player', the id of a person, or 'world' for what happens. */
  by: string;
  name: string;
  say?: string;
  do?: string;
}

/** Something to pay on the spot. */
export interface Bill {
  id: Id;
  item: string;
  amountCents: Cents;
}

export interface Scene {
  id: Id;
  visitId?: Id;
  place: Place;
  /** On the move: in a train, a queue, on a pavement. */
  passing?: boolean;
  /** How the passer-by the player stopped looks: they stay the same person. */
  stopped?: Look;
  byVideo?: boolean;
  /** Somebody came to the player's home. Shut: they are outside and can only be heard. */
  door?: 'shut' | 'open';
  /** Visits of people who walked in on this scene. */
  joined?: Id[];
  startedAt: Ms;
  status: 'opening' | 'live' | 'over';
  /** Why the opening failed; the player can try again or leave. */
  problem?: string;
  /** Everybody else is waiting for the world to answer. */
  thinking: boolean;
  /** What the player sees on coming in. */
  setting: string;
  situation: string;
  people: ScenePerson[];
  lines: SceneLine[];
  suggestions: string[];
  /** Whom (a person) or what (a spot) the player has turned to: their figure goes there. */
  near?: string;
  bill?: Bill;
  /** Last time anybody did anything. */
  activeAt: Ms;
  /** How often in a row the others had to go on without the player. */
  silences: number;
  turns: number;
  conduct: Conduct;
  /** Set when it is over. */
  end?: { how: 'over' | 'left' | 'thrown_out' | 'faded' | 'taken'; why: string; summary: string };
}

/** Someone who turns to the player without being asked. */
export interface Encounter {
  id: Id;
  at: Ms;
  place: Place;
  what: string;
}

export interface Ban {
  reason: string;
  since: Ms;
  until?: Ms;
}
