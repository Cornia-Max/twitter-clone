import { brainAvailable, BrainError } from '@/brain';
import { clamp } from '@/kernel/rng';
import { actors, getActor, rememberActor } from '@/world/actors';
import { castPeople, countryOf, wasOnceNearby } from '@/world/casting';
import { faces, mayKeep } from '@/world/faces';
import { AMERICA, isAmerican } from '@/world/names';
import { crowd, persona, personaId } from '@/world/personas';
import { getPlayer } from '@/world/player';
import { insideMark } from '@/world/story/door';
import { accounts, isSilenced, worldSeed } from './state';
import { topicOf, topicScores } from './topics';
import type { Actor, Traits } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';
import type { Topic } from './types';

/** Regulars of this world's X. Small enough that the player starts recognising people. */
const SIZE = 360;

/** From here on nobody has to appear before Claude has worked out who they are. */
const ENOUGH = 40;
const seedsOf = (world: string): string[] => Array.from({ length: SIZE }, (_, i) => `${world}:${i}`);

let cast:
  | {
      seed: string;
      lives: unknown;
      people: Actor[];
      byId: Map<Id, Actor>;
      topics: Map<Id, Topic[]>;
    }
  | undefined;

function regulars(): NonNullable<typeof cast> {
  const seed = worldSeed();
  const { lives } = crowd.get();
  if (cast?.seed === seed && cast.lives === lives) return cast;
  const byHandle = new Map<string, Actor>();
  for (const one of seedsOf(seed)) {
    const actor = persona(one);
    const handle = actor.handles.x?.toLowerCase();
    if (handle && !byHandle.has(handle)) byHandle.set(handle, actor);
  }
  const everybody = [...byHandle.values()];
  const known = everybody.filter(({ id }) => lives[id]);
  const people = known.length >= ENOUGH ? known : everybody;
  cast = {
    seed,
    lives,
    people,
    byId: new Map(everybody.map((p) => [p.id, p])),
    topics: new Map(
      people.map((p) => [
        p.id,
        Object.keys(topicScores(`${p.occupation} ${p.interests.join(' ')}`)) as Topic[]
      ])
    )
  };
  return cast;
}

/**
 * A world from before 22 December had far too many regulars from the player's own country. Whoever has not been met yet
 * becomes somebody else; the others stay and make room.
 */
function mixOnce(): void {
  const { lives, mixed } = crowd.get();
  if (mixed) return evenOnce();
  const near = seedsOf(worldSeed())
    .filter(wasOnceNearby)
    .map(personaId)
    .filter((id) => lives[id]);
  const met = near.filter((id) => accounts.get().byId[id] || getActor(id));
  crowd.set((s) => {
    for (const id of near) if (!met.includes(id)) delete s.lives[id];
    s.nearby = met;
    s.mixed = true;
  });
  evenOnce();
}

/** The same for those in whose place an American would stand today: too few of the others were. */
function evenOnce(): void {
  const { lives, evened } = crowd.get();
  if (evened) return faceOnce();
  const others = seedsOf(worldSeed())
    .filter((seed) => countryOf(seed) === AMERICA)
    .map(personaId)
    .filter((id) => lives[id] && lives[id].country === undefined && !isAmerican(lives[id].city))
    .filter((id) => !accounts.get().byId[id] && !getActor(id));
  crowd.set((s) => {
    for (const id of others) delete s.lives[id];
    s.evened = true;
  });
  faceOnce();
}

/** The same for portraits several people had: whoever is known by theirs keeps it, the others put up another picture. */
function faceOnce(): void {
  const { lives, faced } = crowd.get();
  if (faced) return;
  const { byId: people } = regulars();
  const { byId } = accounts.get();
  const taken = new Set(Object.values(lives).map(({ face }) => face));
  const changes = new Map<Id, string>();
  const waiting = Object.keys(lives).filter((id) => lives[id].face === undefined);
  for (const id of waiting) {
    const seen = byId[id]?.avatarUrl ?? getActor(id)?.avatarUrl;
    if (seen === undefined || (seen && (taken.has(seen) || !mayKeep(seen)))) continue;
    taken.add(seen);
    changes.set(id, seen);
  }
  const wear = (): void =>
    crowd.set((s) => {
      for (const [id, face] of changes) s.lives[id].face = face;
      s.faced = true;
    });
  wear();
  const looks = faces();
  for (const id of waiting) {
    if (changes.has(id)) continue;
    const face = looks.profile(id, lives[id].picture, people.get(id)?.age);
    changes.set(id, face);
    patchPicture(id, face);
  }
  wear();
}

function patchPicture(id: Id, avatarUrl: string): void {
  accounts.set((s) => {
    if (s.byId[id]) s.byId[id].avatarUrl = avatarUrl;
  });
  const actor = getActor(id);
  if (actor) rememberActor({ ...actor, avatarUrl });
}

const asked = new Map<string, number>();
let casting: Promise<void> | undefined;

/** Has Claude invent the regulars, sixty at a time. Whoever has posted already stays who they are. */
export const castRegulars = (): Promise<void> =>
  (casting ??= castNext().finally(() => (casting = undefined)));

async function castNext(): Promise<void> {
  mixOnce();
  if (!brainAvailable('ambient')) return;
  const { lives } = crowd.get();
  const open = seedsOf(worldSeed()).filter((seed) => {
    const id = personaId(seed);
    return !lives[id] && !accounts.get().byId[id] && !getActor(id) && (asked.get(seed) ?? 0) < 2;
  });
  const next = open.slice(0, 60);
  for (const seed of next) asked.set(seed, (asked.get(seed) ?? 0) + 1);
  try {
    await castPeople(next);
  } catch (error) {
    if (!(error instanceof BrainError)) throw error;
  }
}

/** Nobody speaks before it is known who they are: the first ones of a new world are worked out first. */
export async function peopleKnown(): Promise<void> {
  mixOnce();
  const { lives } = crowd.get();
  if (seedsOf(worldSeed()).filter((seed) => lives[personaId(seed)]).length < ENOUGH) await castRegulars();
}

/** The person behind an account, with everything they remember about the player when they have met. */
export const personOf = (actorId: Id | undefined): Actor | undefined =>
  actorId ? (getActor(actorId) ?? regulars().byId.get(actorId)) : undefined;

export const personByHandle = (handle: string): Actor | undefined => {
  const wanted = handle.toLowerCase();
  return regulars().people.find((p) => p.handles.x?.toLowerCase() === wanted);
};

/** Whether they are on X at all, and it lets them post, like and follow at the moment. */
const mayAct = (actor: Actor): boolean => {
  const { byId } = accounts.get();
  if (actor.real && !actor.handles.x) return false;
  return !isSilenced(byId[actor.id] ?? byId[`x_${actor.handles.x?.toLowerCase()}`]);
};

export const allPeople = (): Actor[] => regulars().people;

/** What part of those who turn up is American, as far as this world has them. */
const AMERICANS = 0.55;

const american = ({ id, location = '' }: Actor): boolean => {
  const country = crowd.get().lives[id]?.country;
  return country === undefined ? isAmerican(location) : country === AMERICA;
};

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
  /** Who can not have been there stays away. */
  suits?: (actor: Actor) => boolean;
  /** How much more or less likely somebody is to see it than others, about -2 to 2. */
  pull?: (actor: Actor) => number;
  random: Rng;
}): Actor[] {
  const { text, count, random, suits = () => true, pull = () => 0 } = options;
  const { people, topics } = regulars();
  const subject = topicScores(text);
  const first = topicOf(text);
  const excluded = new Set(options.exclude);
  const included = [...new Set(options.include ?? [])]
    .filter((id) => !excluded.has(id))
    .map(personOf)
    .filter((p): p is Actor => !!p?.simulatable && !p.relation.blockedPlayer && mayAct(p) && suits(p));
  for (const { id } of included) excluded.add(id);

  const nearby = new Set(crowd.get().nearby);
  const known = options.preferFamiliar
    ? Object.values(actors.get().byId).filter((a) => a.kind === 'persona' && a.relation.familiarity > 2)
    : [];
  const pool = new Map(
    [...people, ...known.filter((a) => a.handles.x)].map((p) => [p.id, getActor(p.id) ?? p])
  );
  const ranked = [...pool.values()]
    .filter(
      (p) =>
        !excluded.has(p.id) && !(options.preferFamiliar && p.relation.blockedPlayer) && mayAct(p) && suits(p)
    )
    .map((p) => {
      const theirs =
        topics.get(p.id) ?? (Object.keys(topicScores(`${p.occupation} ${p.interests.join(' ')}`)) as Topic[]);
      const overlap = theirs.reduce((sum, t) => sum + Math.min(2, subject[t] ?? 0), 0);
      const main = first && theirs.includes(first) ? 1.5 : 0;
      const familiar = options.preferFamiliar ? clamp(p.relation.familiarity / 30, 0, 1.2) : 0;
      const room = nearby.has(p.id) && p.relation.familiarity < 15 ? -3 : 0;
      return {
        p,
        score: overlap + main + familiar + room + pull(p) + p.traits.activity + random.next() * 2.2
      };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ p }) => p);

  const wanted = Math.max(0, count - included.length);
  const draw = (from: Actor[], many: number): Actor[] => {
    const informed = from.slice(0, Math.ceil(many * 0.75));
    return [...informed, ...random.sample(from.slice(informed.length), many - informed.length)];
  };
  const [own, others] = [ranked.filter(american), ranked.filter((p) => !american(p))];
  const half = Math.round(wanted * clamp(AMERICANS + (random.next() - 0.5) * 0.2, 0, 1));
  const many = Math.min(own.length, Math.max(half, wanted - others.length));
  const drawn = new Set([...draw(own, many), ...draw(others, wanted - many)]);
  return [...included, ...ranked.filter((p) => drawn.has(p))];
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

/** What of their character shows in what they type. */
function temperOf({ temper, humor, skepticism, warmth }: Traits): string {
  const loud = [
    temper > 0.65 && 'hot-headed',
    humor > 0.7 && 'a joker',
    skepticism > 0.7 && 'sceptical',
    warmth > 0.75 ? 'kind' : warmth < 0.25 && 'cold'
  ].filter(Boolean);
  return loud.length ? `; by nature ${loud.slice(0, 2).join(', ')}` : '';
}

/** How closely somebody looks and how much they bother to type is chance: no two of them are in the same state. */
export function inPassing(random: Rng): string {
  const read = random.weighted([
    { item: 'read one line of it', weight: 3 },
    { item: 'skimmed it', weight: 5 },
    { item: 'read all of it', weight: 3 }
  ]);
  const [from, to] = random.weighted([
    { item: [1, 4], weight: 3 },
    { item: [5, 10], weight: 4 },
    { item: [11, 18], weight: 3 },
    { item: [20, 40], weight: 1.5 }
  ]);
  return `; now: ${read}, types ${random.int(from, to)} words`;
}

const wordsOf = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** What comes to somebody's mind: the last things between them and the player, and older ones when it is about those. */
export function recalled(notes: Actor['relation']['notes'], about = ''): string[] {
  const [latest, words] = [notes.slice(-3), wordsOf(about)];
  const older = notes
    .slice(0, -3)
    .map((note) => ({ note, shared: [...wordsOf(note.text)].filter((word) => words.has(word)).length }))
    .filter(({ shared }) => shared > 1)
    .sort((a, b) => b.shared - a.shared)
    .slice(0, 2)
    .map(({ note }) => note);
  return [...notes.filter((note) => older.includes(note)), ...latest].map(({ text }) => text);
}

/** Whether somebody is from where the player lives, which on X hardly anybody is by chance. */
export function isCompatriot({ id, location = '' }: Actor): boolean {
  const country = getPlayer()?.home.country;
  return !!country && ((crowd.get().lives[id]?.country ?? '') === country || location.includes(country));
}

/**
 * One line per person: enough for Claude to write like them, short enough to list twenty. `stranger`: where the player
 * has no part in it, what they once had to do with the player stays out.
 */
export function castLine(
  actor: Actor,
  handle = actor.handles.x ?? actor.name,
  { stranger = false, about: subject }: { stranger?: boolean; about?: string } = {}
): string {
  const { relation } = actor;
  const interests = [...new Set(actor.interests)];
  const account = accounts.get().byId[`x_${actor.handles.x?.toLowerCase()}`];
  const followers =
    account?.asRead === undefined ? '' : `, ${account.followers.toLocaleString('en-US')} followers`;
  const about = actor.real
    ? `REAL ${actor.kind === 'org' ? 'organisation' : 'public figure'}, ${actor.name}${followers}; ${(actor.bio ?? '').replace(/\s+/g, ' ').slice(0, 120)}`
    : `${[actor.occupation, actor.age, actor.location].filter(Boolean).join(', ')}${interests.length ? `; into ${interests.join(', ')}` : ''}${temperOf(actor.traits)}`;
  const history =
    relation.familiarity > 2 && !stranger
      ? `; ${mood(relation.sentiment)}${
          relation.notes.length ? `, remembers: ${recalled(relation.notes, subject).join('; ')}` : ''
        }`
      : '';
  // Older worlds still hold what famous people passed on as if they had said it.
  const voice = actor.voice.replace(/"RT @[^"]*"( \/ )?/g, '');
  return `@${handle}: ${about}; writes: ${voice}${history} ${insideMark(actor)}`.trimEnd();
}
