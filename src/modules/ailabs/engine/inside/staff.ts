import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { recall } from '@/world/journal';
import { oneLine } from '@/brain/quote';
import { chairOf } from './lab';
import type { Id } from '@/contracts/common';
import type { Colleague } from './state';

/** Those the console of the company knows by name. Empty as long as it is still being set up. */
export const staffOf = (labId: Id): Required<Colleague>[] => {
  const chair = chairOf(labId);
  return (chair ? (tryService('hq')?.staff(chair.companyId) ?? []) : []).flatMap(({ actorId, title }) => {
    const actor = getActor(actorId);
    return actor ? [{ name: actor.name, title, actorId }] : [];
  });
};

/** The staff as a list for a prompt, with what each remembers about the player. */
export const staffLines = (labId: Id, memories = false): string =>
  staffOf(labId)
    .slice(0, 16)
    .map(({ name, title, actorId }) => {
      const notes = memories
        ? recall({ actorId, limit: 2 })
            .map((note) => oneLine(note).slice(0, 160))
            .join(' / ')
        : '';
      return `${oneLine(name)} · ${oneLine(title)}${notes ? ` · remembers: ${notes}` : ''}`;
    })
    .join('\n');

/** Whoever Claude named: a colleague the console knows, or somebody new from further down. */
export function colleague(labId: Id, name: string, title: string): Colleague {
  const clean = oneLine(name).slice(0, 60);
  const known = staffOf(labId).find((one) => one.name.toLowerCase() === clean.toLowerCase());
  return known ?? { name: clean || 'Somebody', title: oneLine(title).slice(0, 80) };
}
