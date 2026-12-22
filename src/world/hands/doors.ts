import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Door, Key } from '@/contracts/hands';

/** Who was given which key of this world. Whether it still opens anything is the service's business, asked each time. */
export const keyring = createSlice('hands.keys', () => ({
  byActor: {} as Record<Id, { service: string; secret: string; since: Ms }[]>
}));

const doors = new Map<string, Door>();

export function openDoor(door: Door): Unsubscribe {
  doors.set(door.service, door);
  return () => {
    if (doors.get(door.service) === door) doors.delete(door.service);
  };
}

export const keysIn = (text: string): (Key & { service: string })[] =>
  [...doors.values()].flatMap((door) => door.keysIn(text).map((key) => ({ ...key, service: door.service })));

/** The same words without the secrets in them: 'hf_…Qx9d' for the token. Claude and pictures get to see only this. */
export function mask(text: string): string {
  let out = text;
  for (const door of doors.values())
    for (const { secret, shown } of door.keysIn(out))
      if (secret !== shown) out = out.replaceAll(secret, shown);
  return out;
}

/** The other way round, for what somebody types on their own machine: only the keys they hold themselves. */
export function unmask(actorId: Id, text: string): string {
  if (!/…|\.\.\./.test(text)) return text;
  let out = text;
  for (const { service, secret } of keyring.get().byActor[actorId] ?? [])
    for (const { shown } of doors.get(service)?.keysIn(secret) ?? [])
      out = out.replaceAll(shown, secret).replaceAll(shown.replace('…', '...'), secret);
  return out;
}

/** What has the shape of a key but was never given out in this world: perhaps a real one, pasted by mistake. */
export const strangeKeys = (text: string): (Key & { service: string })[] =>
  keysIn(text).filter(({ works, unknown }) => !works && unknown);

/**
 * Somebody read these words. Keys of this world that stand in them are theirs from now on. `anew`: said just now, so a key
 * they had long ago is the newest again. Without it the words may be old ones, read once more.
 */
export function handOver(actorId: Id, text: string, anew = false): (Key & { service: string })[] {
  const found = keysIn(text).filter(({ works }) => works);
  if (!found.length) return found;
  const held = keyring.get().byActor[actorId] ?? [];
  const fresh = found.filter(({ secret }) =>
    anew ? held.at(-1)?.secret !== secret : !held.some((key) => key.secret === secret)
  );
  if (fresh.length)
    keyring.set((s) => {
      const ring = (s.byActor[actorId] ?? []).filter(
        (key) => !fresh.some(({ secret }) => secret === key.secret)
      );
      s.byActor[actorId] = ring;
      for (const { service, secret } of fresh) ring.push({ service, secret, since: clock.now() });
    });
  return found;
}

/** Those that work come first, the newest of them on top; the others are still in their notes, and they find out when they try. */
export const keysOf = (actorId: Id, service: string): Key[] =>
  (keyring.get().byActor[actorId] ?? [])
    .filter((key) => key.service === service)
    .reverse()
    .flatMap(({ secret }) => doors.get(service)?.keysIn(secret) ?? [])
    .sort((a, b) => Number(b.works) - Number(a.works));

/** 'huggingface: write token "laptop" of alexr'. What everybody may do is not listed. */
export const rightsOf = (actor: Actor): string[] =>
  [...doors.values()].flatMap((door) =>
    door.rights(actor, keysOf(actor.id, door.service)).map((right) => `${door.service}: ${right}`)
  );

export const envOf = (actorId: Id): Record<string, string> =>
  Object.assign(
    {},
    ...[...doors.values()].map((door) =>
      door.env?.(keysOf(actorId, door.service).filter(({ works }) => works))
    )
  );

/** What git on their machine signs in with. */
export const gitLoginsOf = (actorId: Id): Record<string, string> =>
  Object.assign(
    {},
    ...[...doors.values()].map((door) =>
      door.git?.(keysOf(actorId, door.service).filter(({ works }) => works))
    )
  );

/** Keys of this world that the player said where anybody can read: whoever looks for such things finds them there. */
const aired = createSlice('hands.aired', () => ({
  keys: [] as { secret: string; service: string; where: string; at: Ms }[]
}));
export function airKeys(text: string, where: string): void {
  const known = aired.get().keys;
  const fresh = keysIn(text).filter(
    ({ works, secret }) => works && !known.some((key) => key.secret === secret)
  );
  if (fresh.length)
    aired.set((s) => {
      const at = clock.now();
      s.keys = [...s.keys, ...fresh.map(({ secret, service }) => ({ secret, service, where, at }))].slice(
        -60
      );
    });
}
export const airedKeys = (): { secret: string; service: string; where: string; at: Ms }[] => aired.get().keys;
