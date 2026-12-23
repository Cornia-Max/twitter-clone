import type { PlaceKind } from '@/contracts/outside';

/** The border between what happens in a scene (../engine, ../ui) and how a room looks (this folder). */

/** A named place inside a room. Claude knows the room by these labels, the renderer by their positions. */
export interface Spot {
  id: string;
  /** 'reception desk', "judge's bench", 'corner table by the window' */
  label: string;
  /** counter: somebody serves from behind it. object: can be looked at or used. door: the way out. */
  kind: 'seat' | 'stand' | 'counter' | 'object' | 'door';
  /** Who belongs here, so the barista ends up behind the counter: 'judge', 'barista', 'guest'. */
  role?: string;
}

export interface Room {
  spots: Spot[];
  /** One sentence for Claude: 'A narrow café with a long counter, six tables and big street windows.' */
  description: string;
}

export interface Look {
  /** Same seed, same person. */
  seed: string;
  outfit: 'casual' | 'smart' | 'suit' | 'robe' | 'apron' | 'hi_vis' | 'medic' | 'police' | 'uniform' | 'lab';
  presents: 'feminine' | 'masculine' | 'neutral';
  age: 'young' | 'middle' | 'older';
  /** What is said of their looks: 'the teller at the left window, in a navy blazer'. They wear it. */
  words?: string;
  /** Where one meets them, as an ISO code: a street in Kingston does not look like one in Oslo. */
  country?: string;
  /** Chosen by the player for their own figure. */
  skin?: number;
  hair?: string;
}

export type Gesture =
  | 'none'
  | 'nod'
  | 'shake_head'
  | 'point'
  | 'shrug'
  | 'wave'
  | 'lean_in'
  | 'look_away'
  | 'hand_over'
  | 'write'
  | 'laugh';

export interface Figure {
  id: string;
  name: string;
  look: Look;
  /** Where they are; when it changes they walk there. */
  spotId: string;
  speaking?: boolean;
  gesture?: Gesture;
  /** They came to meet the player: hands are shaken. */
  greets?: boolean;
}

/** A server rack in the player's own data centre, lit according to its real state. */
export interface Rack {
  id: string;
  label: string;
  status: 'ok' | 'warning' | 'fault' | 'off';
}

export interface StageTarget {
  kind: 'person' | 'spot' | 'rack';
  id: string;
}

export interface StageProps {
  kind: PlaceKind;
  /** Same seed, same room. */
  seed: string;
  people: Figure[];
  player: Look;
  /** Where the player starts. Default: at the door. */
  startSpotId?: string;
  /** The sun at this place right now, in degrees, and cloud cover 0..1. */
  daylight: { azimuth: number; altitude: number; clouds: number };
  racks?: Rack[];
  /** Spots, racks and people worth using right now: subtly highlighted. */
  active?: string[];
  /** Whom or what the player has turned to without a tap; their figure goes there too. */
  near?: StageTarget;
  /** The player tapped something; their figure walks there by itself. */
  onSelect: (target: StageTarget) => void;
  /** Their figure got there. */
  onArrive: (target: StageTarget) => void;
  /** 'full' always draws at full resolution; by default the picture adapts to what the device can do. */
  quality?: 'auto' | 'full';
  className?: string;
}
