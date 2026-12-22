import { hash } from '@/kernel/rng';
import { getActor } from '../actors';
import { setGotAround } from '../journal';
import { heardBy } from './speed';
import type { Ear } from './speed';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/* Who has heard of what: a developer in Berlin of a new licence, a landlady round the corner only of what is everywhere. */

const TECH =
  /engineer|develop|program|software|data|research|\bai\b|\bml\b|hacker|sysadmin|devops|product|startup|founder|tech|robot|designer|security/i;
const ABOUT_TECH =
  /\b(ai|api|model|models|software|app|apps|site|website|release|released|server|servers|gpu|gpus|open source|github|hugging face|licen[cs]e|dataset|cloud|startup|benchmark|data|code|repository|deploy\w*)\b/i;

export function earOf(actor: Actor, text: string): Ear {
  if (actor.kind !== 'persona') return 'concerned';
  if (actor.relation.familiarity >= 10 || actor.relation.notes.length > 1) return 'concerned';
  const trade = TECH.test(`${actor.occupation ?? ''} ${actor.bio ?? ''}`);
  return trade && ABOUT_TECH.test(text) ? 'trade' : 'street';
}

export function startKnowing(): Unsubscribe {
  setGotAround((actorId: Id, { text, at, weight, id }, now: Ms) => {
    const actor = getActor(actorId);
    // Those nobody has met yet are asked about in general; what they know is not worked out.
    if (!actor) return true;
    // The journal keeps a headline of size 0.3 with a weight of 0.34.
    const size = Math.max(0, (weight - 0.1) / 0.8);
    return heardBy(size, earOf(actor, text), at, (hash(`${actorId}${id}`) % 100) / 100, now);
  });
  return () => setGotAround(() => true);
}
