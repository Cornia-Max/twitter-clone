import type { Ability } from './actors';
import type { GeoPlace, Id, Ms, Unsubscribe } from './common';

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
  ref?: Id;
  /** The other side is fine with a video call: the player can join from wherever they are. */
  byVideo?: boolean;
  status: 'open' | 'here' | 'done' | 'missed' | 'cancelled';
}

/** The world outside the phone: places, travel in real time, and scenes the player acts out. */
export interface OutsideService {
  arrange(visit: Omit<Visit, 'id' | 'status'>): Visit;
  cancel(id: Id, reason: string): void;
  visits(): Visit[];
  /** While travelling, `place` is where they left from. */
  whereabouts(): { place: Place; since: Ms; travellingTo?: Place; arrivesAt?: Ms };
  /** Door to door from where the player is now, by the quickest sensible way. For "you would have to leave by". */
  travelTime(place: GeoPlace): Ms;
  /** The nearest real place of that kind (courthouse, bank branch, café), to arrange something there. */
  nearest(kind: PlaceKind, near?: GeoPlace): Promise<Place>;
  /** What people in a visit of this kind can really do. Register in `start()`. */
  outcomes(kind: string, abilities: (visit: Visit) => Ability[]): Unsubscribe;
}
