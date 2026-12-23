import type { ComponentType } from 'react';
import type { OwnedNode } from './compute';
import type { GeoPlace, Id, Ms } from './common';

/** What stands in the player's home against thieves and dead sockets. Bought in the shops of this world. */
export type GearKind =
  'camera' | 'light' | 'lock' | 'alarm' | 'ups' | 'station' | 'generator' | 'satellite' | 'backup-line';

export interface Gear {
  id: Id;
  kind: GearKind;
  title: string;
  at: Ms;
  priceCents: number;
  /** Batteries: what fits in, and what they can carry at once. Generators: what they give. */
  wh?: number;
  watts?: number;
  /** Cameras: what they look at. */
  view?: 'door' | 'room';
}

export type Target = 'home' | 'doorstep' | 'site' | 'hall';

export interface StolenThing {
  /** Of a server that is gone. */
  machineId?: Id;
  title: string;
  valueCents: number;
  serial?: string;
  encrypted?: boolean;
  /** There is a copy of what was on it. */
  copied?: boolean;
}

/** Something that was stolen, or somebody who tried. What the player knows of it is another matter: `knownAt`. */
export interface Theft {
  id: Id;
  target: Target;
  /** Of the property or site it happened at, when it was not the home. */
  placeId?: Id;
  placeName: string;
  place: GeoPlace;
  at: Ms;
  minutes: number;
  /** 'left': came, and went away with nothing. */
  outcome: 'taken' | 'left';
  taken: StolenThing[];
  /** What anybody sees who stands there afterwards. */
  found: string;
  traces: string;
  face: 'seen' | 'partly' | 'covered';
  /** Who it was, and why them. Only this world knows; whoever investigates has to find it out. */
  secret: string;
  thiefId: Id;
  moments: { after: number; text: string }[];
  neighbour?: { id?: Id; name: string; words: string };
  knownAt?: Ms;
  /** The door, the window or the fence is still as they left it. */
  broken: boolean;
  /** A camera saw it, and the recording is there. */
  recorded?: boolean;
  /** What became of it later, as facts. */
  later: { at: Ms; text: string; secret?: boolean }[];
}

export interface CrimeService {
  /** Nobody comes and no cable is taken: a switch in Settings. The first one reads inside a component. */
  useQuiet(): boolean;
  setQuiet(on: boolean): void;
  /** Copies of the player's own servers, with the controls for them. */
  Copies: ComponentType<{ node: OwnedNode }>;
  /** Whether the player's own batteries, generator and second line keep the home going right now. */
  spare(): { house: boolean; servers: boolean; line: boolean };
  /** The mobile network is overloaded because everybody around uses it at once. */
  crowded(): boolean;
  thefts(): Theft[];
  /** What somebody who stands there sees. */
  look(place: { kind: string; id?: string }): string[];
  /** What really happened, for whoever has to know the truth: the control room, the police. */
  truth(): string[];
  /** What the insurer can look up about thefts, and what speaks against paying. */
  claim(at: Ms): string[];
  /** The phone's own battery when there is nothing to charge it with. 0..1, undefined while there is. */
  phone(real: number): number | undefined;
  /** A cable was stolen somewhere: the street of the player. */
  cable(input: { what: 'power' | 'line'; hours: number; at?: Ms }): void;
}

declare module '@/kernel/services' {
  interface Services {
    crime: CrimeService;
  }
}
declare module '@/kernel/bus' {
  interface WorldEvents {
    'crime.theft': { theft: Theft };
  }
}
