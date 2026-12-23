import type { ComponentType } from 'react';
import type { Ability } from './actors';
import type { GeoPlace, Id, Ms, Unsubscribe } from './common';

type GeoPoint = Pick<GeoPlace, 'lat' | 'lon'>;

export type PlaceKind =
  | 'home'
  | 'office'
  | 'datacenter'
  | 'bank'
  | 'court'
  | 'notary'
  | 'government'
  | 'cafe'
  | 'restaurant'
  | 'venue'
  | 'shop'
  | 'airport'
  | 'hotel'
  | 'street'
  | 'other';

/** Somewhere the player can physically be. */
export interface Place extends GeoPlace {
  id: Id;
  name: string;
  kind: PlaceKind;
  address?: string;
  /** What it is, in plain words: 'Coffee shop', 'Library', 'Park'. */
  category?: string;
}

/** A reason to be somewhere in person: signing at a notary, a court hearing, dinner with an investor, a server to repair. */
export interface Visit {
  id: Id;
  /** What comes out of it is defined by `outcomes(kind, …)`: 'court.claim', 'invest.meeting', 'datacenter.repair'. */
  kind: string;
  title: string;
  place: Place;
  /** Appointment. Without one the player can come when the place is open. */
  at?: Ms;
  /** Not there by then: missed. */
  until?: Ms;
  /** Actors who will be there. */
  withIds: Id[];
  /** What everybody there knows, and what has to be settled. */
  situation: string;
  /** What the plan says to the player, where `situation` is meant for the people who will be there. */
  note?: string;
  /** Not for the player to call off: a summons. Staying away has consequences instead. */
  binding?: boolean;
  ref?: Id;
  /** The other side is fine with a video call: the player can join from wherever they are. */
  byVideo?: boolean;
  /** They come to the player: nobody was invited, and at home a door is between them first. */
  arrival?: Arrival;
  status: 'open' | 'here' | 'done' | 'missed' | 'cancelled';
}

/** Somebody comes to where the player is: the police at the door, paramedics in a café. */
export interface Arrival {
  /** What is heard or seen before a word is said: 'Three hard knocks.' */
  sign: string;
  /** The first words, and whose they are. */
  says: string;
  by: Id;
  /** How they come, by actor. */
  people: Record<
    Id,
    {
      /** What one would call them at a glance: 'the police officer'. */
      role: string;
      /** What they want right now and would not say. */
      agenda: string;
      presents: 'feminine' | 'masculine' | 'neutral';
      age: 'young' | 'middle' | 'older';
      outfit: 'uniform' | 'police' | 'hi_vis' | 'medic' | 'suit' | 'smart' | 'casual' | 'lab';
    }
  >;
  suggestions: string[];
}

/** How far a scene has come, for whoever directs it. */
export interface SceneSoFar {
  /** The front door between the player and the others, when there is one. */
  door?: 'shut' | 'open';
  /** Moments since it began. */
  turns: number;
  /** How often the player has said something. */
  said: number;
  /** What was said, one line each: 'Judge Powell: The matter is adjourned.' */
  words?: string[];
}

/** What holds in a scene right now, beyond the situation it began with: whose turn it is, what is still to be done. */
export interface Direction {
  /** For the people of the scene. */
  text: string;
  /** The last thing they are told before they go on: where it stands right now. */
  now?: string;
  /** Why the player cannot simply walk out, as it is told to them. */
  stay?: string;
}

/** The world outside the phone: places, travel in real time, and scenes the player acts out. */
export interface OutsideService {
  arrange(visit: Omit<Visit, 'id' | 'status'>): Visit;
  /**
   * Somebody arrives at a place now. If the player is in the middle of something there, they walk in on it; at home they
   * knock. They wait until `until`, then the visit ends as missed.
   */
  arrive(visit: Omit<Visit, 'id' | 'status'> & { arrival: Arrival }): Visit;
  /**
   * The player is taken somewhere when the scene is over: in a police car, in an ambulance. `atOnce` does not wait for
   * anybody to finish a sentence.
   */
  takeAlong(to: Place, by: string, options?: { atOnce?: boolean }): void;
  /** The player turns to whoever is where they are, without an appointment. Says why when that is not possible. */
  begin?(visit: Omit<Visit, 'id' | 'status'>): string | null;
  /** What is going on around the player right now, for somebody who hears about it. Undefined when they are alone. */
  around(): { place: Place; text: string } | undefined;
  /** Something about an open appointment is different now: who comes, what they know. Tells nobody. */
  amend?(id: Id, change: Partial<Pick<Visit, 'withIds' | 'situation' | 'note'>>): void;
  cancel(id: Id, reason: string): void;
  visits(): Visit[];
  /** While travelling, `place` is where they left from. */
  whereabouts(): { place: Place; since: Ms; travellingTo?: Place; arrivesAt?: Ms };
  /** Where the player lives, with the invented street and number of this world as soon as the map has given it one. */
  home?(): Place;
  /** Door to door from where the player is now, by the quickest sensible way. For "you would have to leave by". */
  travelTime(place: GeoPlace): Ms;
  /** The nearest real place of that kind (courthouse, bank branch, café), to arrange something there. */
  nearest(kind: PlaceKind, near?: GeoPlace): Promise<Place>;
  /** Real places by OpenStreetMap tag ('[amenity=police]'), nearest first. Empty when the map cannot be asked. */
  find(tag: string, near: GeoPlace, radius?: number, limit?: number): Promise<Place[]>;
  /** Real places by name or kind ('Patty King', 'bakery'), those nearby first. Empty when the map cannot be asked. */
  search(query: string): Promise<Place[]>;
  /** The way along the streets, on empty roads. */
  drive(from: GeoPoint, to: GeoPoint): Promise<{ driveMs: Ms; path: [number, number][] }>;
  /** How much longer than on empty roads a drive takes at this time of day, where the player is. */
  traffic?(at: Ms): number;
  /** What people in a visit of this kind can really do. Register in `start()`. */
  outcomes(kind: string, abilities: (visit: Visit) => Ability[]): Unsubscribe;
  /** Asked before every moment of a visit of this kind. */
  direct?(kind: string, direction: (visit: Visit, so: SceneSoFar) => Direction | undefined): Unsubscribe;
  /** Buttons of its own that a visit of this kind has, above the field the player types in. */
  panel?(kind: string, component: ComponentType<{ visit: Visit }>): Unsubscribe;
}
