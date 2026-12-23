import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { actorCard, getActor, rememberActor } from '@/world/actors';
import { recall } from '@/world/journal';
import { getPlayer, playerName } from '@/world/player';
import { persona } from '@/world/personas';
import { looks } from './state';
import type { Look } from '../stage/types';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { ScenePerson } from './types';

export interface Described {
  name: string;
  role: string;
  presents: Look['presents'];
  age: Look['age'];
  outfit: Look['outfit'];
  agenda: string;
}

const AGES: Record<Look['age'], [number, number]> = { young: [19, 31], middle: [32, 54], older: [55, 78] };

/** A lasting mind for somebody who has only just been invented. Nothing is stored until it matters. */
export function strangerFrom(seed: string, who: Described): Actor {
  const base = persona(seed);
  const [from, to] = AGES[who.age];
  return {
    ...base,
    id: `met_${base.id}`,
    name: who.name,
    handles: {},
    avatarUrl: undefined,
    headline: who.role,
    occupation: who.role,
    location: getPlayer()?.home.city,
    age: rng(`age:${seed}`).int(from, to)
  };
}

export const actorOfPerson = (person: ScenePerson): Actor | undefined =>
  (person.actorId ? getActor(person.actorId) : undefined) ?? person.stranger;

/** From now on the world knows this person: they can write, call, hold a grudge. Returns their id. */
export function keepPerson(person: ScenePerson): Id | undefined {
  if (person.actorId && getActor(person.actorId)) return person.actorId;
  return person.stranger && rememberActor(person.stranger).id;
}

/** Everything the model needs to be this person, once per call. */
export function personCard(person: ScenePerson, about: string): string {
  const actor = actorOfPerson(person);
  const known = person.actorId ? recall({ actorId: person.actorId, about, limit: 5 }) : [];
  return [
    `[${person.id}] ${person.name}, ${person.role}; standing or sitting at: ${person.spotId}${person.known ? '' : '. The player has not heard this name'}`,
    person.agenda && `Wants, unspoken: ${person.agenda}`,
    actor && person.actorId
      ? actorCard(actor)
      : actor && `Temperament: ${actor.voice}${actor.traits.temper > 0.6 ? '; short fuse' : ''}`,
    known.length > 0 && `Knows:\n${known.join('\n')}`
  ]
    .filter(Boolean)
    .join('\n');
}

const YEARS = { young: 'in their twenties', middle: 'around forty', older: 'past sixty' };
const CLOTHES: Partial<Record<Look['outfit'], string>> = {
  casual: 'jeans and a T-shirt',
  smart: 'a neat shirt and trousers',
  suit: 'a suit'
};
/** Somebody at a glance: 'A man around forty, in a suit'. */
export const appearance = ({ age, outfit, presents }: Look): string =>
  `${{ feminine: 'A woman', masculine: 'A man', neutral: 'Somebody' }[presents]} ${YEARS[age]}, in ${CLOTHES[outfit] ?? 'work clothes'}`;

/** What anybody sees of the player before a word is said. */
export function playerSeen(): string {
  return `${appearance(playerLook())}. That is what strangers see; the name ${playerName()} they do not know.`;
}

/** How the player looks: dressed as they chose, and of about their own age. */
export function playerLook(
  {
    outfit,
    presents,
    skin,
    hair
  }: Pick<ReturnType<typeof looks.get>, 'outfit' | 'presents' | 'skin' | 'hair'> = looks.get()
): Look {
  const me = getPlayer();
  const years = me ? (clock.now() - Date.parse(me.birthday)) / (365.25 * 86_400_000) : 30;
  return {
    seed: `player:${me?.createdAt ?? 0}`,
    outfit,
    presents,
    ...(skin !== null && { skin }),
    ...(hair && { hair }),
    age: years < 32 ? 'young' : years < 55 ? 'middle' : 'older'
  };
}
