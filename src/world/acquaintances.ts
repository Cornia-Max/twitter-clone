import { actors, getActor } from './actors';
import { mail, sms } from './comms';
import { activeEmployees } from './company';
import type { Actor } from '@/contracts/actors';

/** Whom the player knows well enough to think of them: the team first, then who they talked with lately. */
export function acquaintances(): Actor[] {
  const team = activeEmployees().map(({ actorId }) => actorId);
  const known = Object.values(actors.get().byId)
    .filter(
      ({ id, kind, simulatable, relation }) =>
        simulatable && kind !== 'org' && kind !== 'service' && !team.includes(id) && relation.familiarity > 0
    )
    .sort((a, b) => b.relation.familiarity - a.relation.familiarity)
    .map(({ id }) => id);
  return [...team, ...known].flatMap((id) => getActor(id) ?? []);
}

/** Who told the player this name in a mail or a text: "my GitHub is dnowicki-py". */
function whoSaid(name: string): Actor | undefined {
  if (!/^[\w.-]{3,40}$/.test(name)) return undefined;
  const word = new RegExp(`(^|[^\\w-])${name.replace(/\./g, '\\.')}(?![\\w-])`, 'i');
  const wrote = [
    ...mail.get().items.map(({ actorId, text, at }) => ({ actorId, text, at })),
    ...sms.get().messages.map(({ actorId, body, at, direction }) => ({
      actorId: direction === 'in' ? actorId : undefined,
      text: body,
      at
    }))
  ].filter(({ actorId, text }) => actorId && word.test(text));
  const id = wrote.sort((a, b) => b.at - a.at)[0]?.actorId;
  const actor = id ? getActor(id) : undefined;
  return actor?.simulatable && actor.kind !== 'org' ? actor : undefined;
}

/** By name, address or handle; `nameOf` is what a service calls them. */
export function findAcquaintance(text: string, nameOf: (actor: Actor) => string): Actor | undefined {
  const wanted = text.trim().replace(/^@/, '').toLowerCase();
  if (!wanted) return undefined;
  const known = acquaintances().find(
    (actor) =>
      [actor.name, nameOf(actor), ...Object.values(actor.handles)].some(
        (name) => name?.replace(/^@/, '').toLowerCase() === wanted
      ) || actor.id === wanted
  );
  return known ?? whoSaid(wanted);
}
