import { chaos } from '@/kernel/rng';
import { getActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { identicon } from './account';
import { threads } from './state';
import { orgNamed } from './orgs';
import type { Actor } from '@/contracts/actors';
import type { Org } from '@/world/orgs';
import type { Person, RepoKey } from './types';

const TRADE =
  /engineer|develop|program|ML|data|sysadmin|research|hacker|homelab|source|robotics|physics|student|devops|security/i;

/** GitHub names allow single hyphens only. */
const loginOf = (actor: Actor): string =>
  (actor.handles.github ?? actor.handles.x ?? actor.name)
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `user${actor.id.slice(-5)}`;

export function developer(seed: string): Actor {
  const actor = persona(seed);
  return { ...actor, handles: { ...actor.handles, github: loginOf(actor) } };
}

export const personOf = (actor: Actor): Person => ({
  login: loginOf(actor),
  name: actor.name,
  avatarUrl: actor.avatarUrl ?? identicon(loginOf(actor)),
  actorId: actor.id,
  provenance: actor.real ? 'simulated' : 'fictional'
});

/** People who already took part in this repository, and developers who never heard of it. */
export function visitorsOf(key: RepoKey, count: number): Actor[] {
  const regulars = Object.values(threads.get().byId)
    .filter((thread) => thread.repo === key)
    .flatMap(({ events }) => events.map(({ author }) => author.actorId))
    .map((id) => id && getActor(id))
    .filter((actor): actor is Actor => !!actor && !actor.real && !actor.relation.blockedPlayer);
  const chosen = new Map(chaos.sample([...new Set(regulars)], chaos.int(0, 2)).map((a) => [a.id, a]));
  for (let tries = 0; chosen.size < count && tries < 500; tries++) {
    const actor = developer(`gh-${chaos.int(0, 9000)}`);
    if (TRADE.test(actor.occupation ?? '')) chosen.set(actor.id, getActor(actor.id) ?? actor);
  }
  return [...chosen.values()];
}

/** Only organisations can answer for a real repository. Real private people are never spoken for. */
export const orgBehind = (owner: string): Org | undefined => orgNamed(owner);
