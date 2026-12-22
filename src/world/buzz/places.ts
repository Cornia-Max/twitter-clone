import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/*
 * Places where people can react to something right where it stands. The app that owns the place says what stands there,
 * who comes by and what one can do; who does it and what they say is decided in ./round.
 */

/** One remark that stands there already. */
export interface Remark {
  id: Id;
  by: string;
  actorId?: Id;
  text: string;
  /** The one who published it. */
  owner?: boolean;
}

export interface Room {
  /** Where that is, in words: 'the comments under an update on tidewell.com'. */
  where: string;
  title: string;
  /** Who published it, and what they are to the readers. */
  by: string;
  /** What stands there, as somebody sees it who opens it now. */
  text: string;
  /** What is new about it since people last looked, when it was there before. */
  news?: string;
  url: string;
  /** The player or a company they lead published it. */
  ours: boolean;
  /** About how many people come by within a day. */
  readers: number;
  remarks: Remark[];
  /** People who are not wanted here. */
  banned?: Id[];
}

export interface Said {
  id: Id;
  actor: Actor;
  text: string;
  /** The remark it answers. */
  to?: Id;
  at: Ms;
  /** Advertising, or worse. */
  spam?: boolean;
}

export interface Place {
  app: string;
  /** How people talk at this kind of place and what they come for. Goes into the prompt. */
  manners: string;
  /** What one can tap instead of writing. */
  smileys: readonly string[];
  /** What is there now. Null when it is gone, and nobody comes any more. */
  look(ref: string): Room | null | Promise<Room | null>;
  /** Absent where one can only tap something. Returns false when it did not work. */
  say?(ref: string, said: Said): boolean | void | Promise<boolean | void>;
  smile(ref: string, input: { actor: Actor; smiley: string; on?: Id; at: Ms }): void;
  /** Whoever reads it may also carry it to X. Default true. */
  spreads?: boolean;
  /** The app itself tells the world about what comes out here. */
  announces?: boolean;
}

const places = new Map<string, Place>();
export function openPlace(place: Place): Unsubscribe {
  places.set(place.app, place);
  return () => void places.delete(place.app);
}
export const placeOf = (app: string): Place | undefined => places.get(app);
