import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { hurried } from '../pace';
import { changeFile, clip, fileOf } from './files';
import { tellDesk } from './settle';
import type { HandedIn } from '@/contracts/account-desk';
import type { Id } from '@/contracts/common';

/**
 * The player hands papers in where they see their record: in the console, or in the customer area of the website. They
 * are on the list at once, with or without a line to anybody; whoever decides opens them (`readHanded`).
 */
export function handIn(actorId: Id, things: HandedIn[], where: string): void {
  if (!fileOf(actorId) || !things.length) return;
  const at = clock.now();
  const names: string[] = [];
  const file = changeFile(actorId, (f) => {
    f.handed = [...(f.handed ?? []), ...things.map((one) => ({ ...one, at, where }))].slice(-24);
    for (const { requirementId, name, url } of things) {
      const one = f.requirements.find(({ id }) => id === requirementId);
      const what = url ? name : 'an answer';
      if (one) Object.assign(one, { state: 'received', at, why: undefined, from: `${where}, ${what}` });
      names.push(`${what}${one ? ` for "${one.text}"` : ''}`);
      f.log.push({ at, by: 'player', text: clip(`Handed in ${what}${one ? ` for ${one.text}` : ''}`, 300) });
    }
  });
  if (!file) return;
  // Several files in a row are looked at once. With points still open the next one is being picked right now.
  const more = file.requirements.some(({ kind, state }) => kind !== 'money' && state === 'missing');
  const wait = hurried() ? (more ? 45 : 12) * SECOND : more ? 5 * MINUTE : 90 * SECOND;
  tellDesk(actorId, `The customer handed in ${where}: ${names.join('; ')}.`, wait, false, true);
}
