import { calledLately } from './calls/state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Act, Area, Matter, Pilot, Source, Undo } from './types';

/*
 * What there is to decide and what can be done about it comes from the modules that own it. Autopilot itself only
 * decides, keeps the limits and the log.
 */

const sources = new Map<string, Source>();
export function addSource(source: Source): Unsubscribe {
  sources.set(source.id, source);
  return () => void sources.delete(source.id);
}

const undos = new Map<string, { can: (ref: string) => boolean; run: (ref: string) => boolean }>();
/** `can` says whether it is really still possible, `run` whether it worked. */
export function addUndo(
  kind: string,
  can: (ref: string) => boolean,
  run: (ref: string) => boolean
): Unsubscribe {
  undos.set(kind, { can, run });
  return () => void undos.delete(kind);
}
export const canUndo = (undo: Undo | undefined): boolean => {
  if (!undo) return false;
  try {
    return undos.get(undo.kind)?.can(undo.ref) ?? false;
  } catch {
    return false;
  }
};
export const undoIt = (undo: Undo): boolean => (canUndo(undo) ? undos.get(undo.kind)!.run(undo.ref) : false);

/** Something broken in one app must not stop the others. */
async function safely<T>(id: string, run: () => T | Promise<T>, otherwise: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    console.error(`[autopilot] ${id}`, error);
    return otherwise;
  }
}

export async function matters(pilot: Pilot, only?: Id): Promise<Matter[]> {
  const wanted = [...sources.values()].filter(({ id }) => !only || only.startsWith(`${id}:`));
  const all = (
    await Promise.all(wanted.map((source) => safely(source.id, () => source.list(pilot), [] as Matter[])))
  ).flat();
  // A post that names the company is found by its console and by the player's own account.
  const posts = new Set(all.filter(({ id }) => !id.startsWith('talk:')).map(({ path }) => path));
  const seen = new Set<Id>();
  return all
    .filter(({ id }) => !seen.has(id) && seen.add(id))
    .filter(({ id, path }) => (only ? id === only : !(id.startsWith('talk:x:') && posts.has(path))))
    .map((matter) => {
      const more = [...sources.values()].flatMap((s) => s.more?.(matter, pilot) ?? []);
      // Whoever has paid the company is a customer, wherever they write.
      const area = more.some((a) => a.area === 'customers') ? 'customers' : matter.area;
      // What was agreed on the phone counts in writing, too.
      const said = matter.id.startsWith('call:') ? undefined : calledLately(matter.actorId);
      const facts = said
        ? `${matter.facts}\n<your_last_call_with_them>\n${said}\n</your_last_call_with_them>`
        : matter.facts;
      return { ...matter, facts, area, acts: [...matter.acts, ...more] };
    });
}
export const matterOf = async (pilot: Pilot, id: Id): Promise<Matter | undefined> =>
  (await matters(pilot, id))[0];

/** What other apps can do for whoever this is about: a refund, an invoice. */
export const actsBeside = (pilot: Pilot, matter: Matter): Act[] =>
  [...sources.values()].flatMap((source) => source.more?.(matter, pilot) ?? []);

export const factsFrom = (pilot: Pilot): string[] =>
  [...sources.values()].flatMap((source) => source.facts?.(pilot) ?? []);

export const starts = (pilot: Pilot): Act[] =>
  [...sources.values()].flatMap((source) => source.starts?.(pilot) ?? []);

/** Areas other apps add to a conversation: whoever has paid is a customer, wherever they write. */
export const moreAreas = (pilot: Pilot, matter: Matter): Area[] =>
  [...sources.values()].flatMap((s) => (s.more?.(matter, pilot) ?? []).map(({ area }) => area));

export const isTaken = (app: string, ref: string): boolean =>
  [...sources.values()].some((source) => source.takes?.(app, ref));
