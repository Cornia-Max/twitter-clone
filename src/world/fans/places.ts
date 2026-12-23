import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/*
 * Where fans can write by themselves, besides X and a letter. Each app says which rooms it has for a name, puts in what
 * somebody says there, and tells when the player has answered one of them.
 */

/** Whom the player has written to, what, and in which place. */
export type Answered = (actorId: Id | undefined, text: string, where: string) => void;

export interface FanPlace {
  id: string;
  /** 'Discord', as it stands after 'on'. */
  name: string;
  /** What kind of place it is for this name and who reads it there. Empty when there is none, or the player is not in it. */
  what: (nameId: Id) => string;
  /** False when it could not be said. */
  say: (nameId: Id, said: { actor: Actor; text: string; at: Ms }) => boolean | Promise<boolean>;
  /** Tells `answered` whom the player has written to there, and what. */
  watch?: (answered: Answered) => Unsubscribe;
}

/** Something somebody else has said about a name where one can answer it. */
export interface Talked {
  id: Id;
  by: string;
  text: string;
}

const rooms = new Map<string, FanPlace>();
let talk: (name: string, names: string[], until?: Ms) => Talked[] = () => [];
export const setTalk = (find: typeof talk): void => void (talk = find);
/** What one person has written about it in public since then: nobody says the same thing twice in one evening. */
let spoke: (actorId: Id, names: string[], since: Ms) => string[] = () => [];
export const setSpoke = (find: typeof spoke): void => void (spoke = find);

/** Where the player has opened an app by now is only known when people act: a place joins whenever its app starts. */
let hears: Answered | undefined;
const stops = new Map<string, Unsubscribe>();
const listen = (room: FanPlace): void => {
  if (!hears || !room.watch) return;
  stops.get(room.id)?.();
  stops.set(room.id, room.watch(hears));
};

export function addFanPlace(room: FanPlace): Unsubscribe {
  rooms.set(room.id, room);
  listen(room);
  return () => {
    rooms.delete(room.id);
    stops.get(room.id)?.();
    stops.delete(room.id);
  };
}

export const places = {
  spoke: (actorId: Id, names: string[], since: Ms): string[] => spoke(actorId, names, since),
  talk: (name: string, names: string[], until?: Ms): Talked[] => talk(name, names, until),
  open: (nameId: Id): { id: string; what: string }[] =>
    [...rooms.values()].flatMap(({ id, what }) => {
      const text = what(nameId);
      return text ? [{ id, what: text }] : [];
    }),
  nameOf: (id: string): string => (id === 'mail' ? 'in a letter' : `on ${rooms.get(id)?.name ?? 'X'}`),
  say: async (
    id: string,
    { nameId, ...said }: { nameId: Id; actor: Actor; text: string; at: Ms }
  ): Promise<boolean> => (await rooms.get(id)?.say(nameId, said)) ?? false,
  watch: (answered: Answered): Unsubscribe[] => {
    hears = answered;
    for (const room of rooms.values()) listen(room);
    return [
      () => {
        hears = undefined;
        for (const stop of stops.values()) stop();
        stops.clear();
      }
    ];
  }
};
