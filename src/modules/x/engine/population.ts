import { clamp } from '@/kernel/rng';
import { actors, getActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { worldSeed } from './state';
import { topicOf, topicScores } from './topics';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';
import type { Topic } from './types';

/** Regulars of this world's X. Small enough that the player starts recognising people. */
const SIZE = 360;

let cast: { seed: string; people: Actor[]; byId: Map<Id, Actor>; topics: Map<Id, Topic[]> } | undefined;

function regulars(): NonNullable<typeof cast> {
  const seed = worldSeed();
  if (cast?.seed === seed) return cast;
  const byHandle = new Map<string, Actor>();
  for (let i = 0; i < SIZE; i++) {
    const actor = persona(`${seed}:${i}`);
    const handle = actor.handles.x?.toLowerCase();
    if (handle && !byHandle.has(handle)) byHandle.set(handle, actor);
  }
  const people = [...byHandle.values()];
  cast = {
    seed,
    people,
    byId: new Map(people.map((p) => [p.id, p])),
    topics: new Map(
      people.map((p) => [
        p.id,
        Object.keys(topicScores(`${p.occupation} ${p.interests.join(' ')}`)) as Topic[]
      ])
    )
  };
  return cast;
}

/** The person behind an account, with everything they remember about the player when they have met. */
export const personOf = (actorId: Id | undefined): Actor | undefined =>
  actorId ? (getActor(actorId) ?? regulars().byId.get(actorId)) : undefined;

export const personByHandle = (handle: string): Actor | undefined => {
  const wanted = handle.toLowerCase();
  return regulars().people.find((p) => p.handles.x?.toLowerCase() === wanted);
};

export const allPeople = (): Actor[] => regulars().people;

/**
 * Who would come across something like this: people into the subject, people who know the player, and always a few who
 * just happened to scroll by.
 */
export function pickCast(options: {
  text: string;
  count: number;
  /** Always in, when they exist and may speak. */
  include?: Id[];
  exclude?: Iterable<Id>;
  /** People who follow or know the player show up more often under the player's posts. */
  preferFamiliar?: boolean;
  random: Rng;
}): Actor[] {
  const { text, count, random } = options;
  const { people, topics } = regulars();
  const subject = topicScores(text);
  const first = topicOf(text);
  const excluded = new Set(options.exclude);
  const included = [...new Set(options.include ?? [])]
    .filter((id) => !excluded.has(id))
    .map(personOf)
    .filter((p): p is Actor => !!p?.simulatable && !p.relation.blockedPlayer);
  for (const { id } of included) excluded.add(id);

  const known = options.preferFamiliar
    ? Object.values(actors.get().byId).filter((a) => a.kind === 'persona' && a.relation.familiarity > 2)
    : [];
  const pool = new Map(
    [...people, ...known.filter((a) => a.handles.x)].map((p) => [p.id, getActor(p.id) ?? p])
  );
  const ranked = [...pool.values()]
    .filter((p) => !excluded.has(p.id) && !(options.preferFamiliar && p.relation.blockedPlayer))
    .map((p) => {
      const theirs =
        topics.get(p.id) ?? (Object.keys(topicScores(`${p.occupation} ${p.interests.join(' ')}`)) as Topic[]);
      const overlap = theirs.reduce((sum, t) => sum + Math.min(2, subject[t] ?? 0), 0);
      const main = first && theirs.includes(first) ? 1.5 : 0;
      const familiar = options.preferFamiliar ? clamp(p.relation.familiarity / 15, 0, 3) : 0;
      return { p, score: overlap + main + familiar + p.traits.activity + random.next() * 2.2 };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ p }) => p);

  const wanted = Math.max(0, count - included.length);
  const informed = ranked.slice(0, Math.ceil(wanted * 0.75));
  const passers = random.sample(ranked.slice(informed.length), wanted - informed.length);
  return [...included, ...informed, ...passers];
}

const mood = (sentiment: number): string =>
  sentiment <= -40
    ? 'can not stand the player'
    : sentiment <= -10
      ? 'annoyed by the player'
      : sentiment < 10
        ? 'neutral about the player'
        : sentiment < 40
          ? 'likes the player'
          : 'big fan of the player';

/** One line per person: enough for Claude to write like them, short enough to list twenty. */
export function castLine(actor: Actor, handle = actor.handles.x ?? actor.name): string {
  const { relation } = actor;
  const about = actor.real
    ? `REAL ${actor.kind === 'org' ? 'organisation' : 'public figure'}, ${actor.name}, ${actor.reach.toLocaleString('en-US')} followers; ${(actor.bio ?? '').replace(/\s+/g, ' ').slice(0, 120)}`
    : `${[actor.occupation, actor.age, actor.location].filter(Boolean).join(', ')}; into ${actor.interests.join(', ')}`;
  const history =
    relation.familiarity > 2
      ? `; ${mood(relation.sentiment)}${relation.notes.length ? `, remembers: ${relation.notes.at(-1)?.text}` : ''}`
      : '';
  return `@${handle}: ${about}; writes: ${actor.voice}${history}`;
}
