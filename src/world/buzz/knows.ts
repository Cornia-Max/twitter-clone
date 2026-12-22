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

/** Whether something is talked about where people of the trade meet. */
export const isTech = (text: string): boolean => ABOUT_TECH.test(text) || TECH.test(text);

export function earOf(actor: Actor, text: string): Ear {
  if (actor.kind !== 'persona') return 'concerned';
  if (actor.relation.familiarity >= 10 || actor.relation.notes.length > 1) return 'concerned';
  const trade = TECH.test(`${actor.occupation ?? ''} ${actor.bio ?? ''}`);
  return trade && ABOUT_TECH.test(text) ? 'trade' : 'street';
}

/** Taking something back is never as interesting as the thing itself. */
const TAKEN_BACK =
  /\b(correct(s|ed|ion)|retract(s|ed|ion)|den(y|ies|ied)|clarif(y|ies|ied)|takes? back|took back|was wrong|not true|apologi[sz]e[sd]?)\b/i;
export const catches = (size: number, text: string): number => (TAKEN_BACK.test(text) ? size * 0.55 : size);

/** What is left of it by the time somebody hears of it from somebody who saw a headline. */
export const inShort = (text: string): string => {
  const first = text.split(/(?<=[.!?])\s|\s[(\u2013]/)[0].trim();
  const short = first.length > 90 ? first.slice(0, 91).replace(/[\s,.:;]+\S*$/, '') : first;
  return `${short.replace(/[.!?]$/, '')} (saw the headline or somebody's post, not the details, and may have them wrong)`;
};

export function startKnowing(): Unsubscribe {
  setGotAround((actorId: Id, { text, at, weight, id }, now: Ms) => {
    const actor = getActor(actorId);
    // Those nobody has met yet are asked about in general; what they know is not worked out.
    if (!actor) return true;
    // The journal keeps a headline of size 0.3 with a weight of 0.34.
    const size = catches(Math.max(0, (weight - 0.1) / 0.8), text);
    const luck = (hash(`${actorId}${id}`) % 100) / 100;
    const ear = earOf(actor, text);
    if (!heardBy(size, ear, at, luck, now)) return false;
    // Whoever it concerns reads all of it; of the others the later ones have it from hearsay.
    return ear === 'concerned' || (ear === 'trade' && luck < 0.6) ? true : inShort(text);
  });
  return () => setGotAround(() => true);
}
