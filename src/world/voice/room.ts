import { closeEar, openEar, pauseEar, resumeEar, takeWords } from './ear';
import { enterRoom, hush } from './mouth';
import type { EarHandlers } from './ear';
import type { Speaker } from './who';

/**
 * Where the player talks with others. There is one microphone and one loudspeaker: whoever takes a phone call in the
 * middle of a voice channel leaves the channel in the background, and is back in it when they hang up.
 */
export interface Room {
  id: string;
  /** Everybody gets a voice of their own. */
  people?: Speaker[];
  /** Who hears the player. The phone opens the microphone itself, when somebody picks up. */
  hear?: EarHandlers;
  /** Whether the player can be heard from the start: not muted, not only listening. */
  open?: boolean;
  /** Something else has the player's ear now, a phone call. Nothing more is heard here until they are back. */
  away?: () => void;
}

let rooms: Room[] = [];
/** The room the player really hears, and is heard in. */
export const inRoom = (id: string): boolean => rooms.at(-1)?.id === id;
/** They are there, but a phone call or another room has their ear. */
export const isAway = (id: string): boolean => !inRoom(id) && rooms.some((room) => room.id === id);

function settle(): void {
  const now = rooms.at(-1);
  hush();
  closeEar();
  if (!now) return;
  enterRoom(now.people);
  if (now.hear) openEar(now.hear, now.open ?? true);
}

/** Call it from the tap that leads there, together with `unlockVoices`. */
export function joinRoom(room: Room): void {
  const before = rooms.at(-1);
  if (before && before.id !== room.id) before.away?.();
  rooms = [...rooms.filter(({ id }) => id !== room.id), room];
  settle();
}
export function leaveRoom(id: string): void {
  const heard = inRoom(id);
  rooms = rooms.filter((room) => room.id !== id);
  if (heard) settle();
}

/** Muted or not. What was being said when the microphone closes still counts. */
export function openMicrophone(id: string, open: boolean): void {
  const room = rooms.find((other) => other.id === id);
  if (!room) return;
  room.open = open;
  if (!inRoom(id) || !room.hear) return;
  if (open) return resumeEar();
  const words = takeWords();
  pauseEar();
  if (words) room.hear.onTurn(words);
}
/** Somebody came in or left. Those who stay keep their voices. */
export function peopleIn(id: string, people: Speaker[]): void {
  const room = rooms.find((other) => other.id === id);
  if (!room || room.people?.map(({ seed }) => seed).join() === people.map(({ seed }) => seed).join()) return;
  room.people = people;
  if (inRoom(id)) enterRoom(people, true);
}
