import { newId } from '@/kernel/ids';
import { clamp, hash, rng } from '@/kernel/rng';
import { clock } from '@/kernel/clock';
import { actors, getActor, rememberActor } from '@/world/actors';
import { personaAvatar } from '@/world/personas';
import { members } from './state';
import type { Actor, Traits } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Member } from './types';

/** Somebody Claude has just thought of, as it describes them. */
export interface Sketch {
  name: string;
  picture: 'man' | 'woman';
  age: number;
  /** 'Oakland, CA' or 'Porto, Portugal' */
  place: string;
  headline: string;
  voice: string;
  notes?: string[];
  about?: string;
  at?: Ms;
}

const letters = (text: string): string =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z ]/g, '')
    .trim();

export function slugOf(name: string, id: string): string {
  return `${letters(name).replace(/\s+/g, '-') || 'member'}-${hash(id).toString(36).slice(0, 6)}`;
}

/** A private address nobody else in this world has. */
export function mailFor(name: string, id: string): string {
  const [first = 'mail', ...rest] = letters(name).split(/\s+/);
  const last = rest.at(-1) ?? '';
  const taken = new Set(Object.values(actors.get().byId).map(({ handles }) => handles.email?.toLowerCase()));
  const n = (hash(id) % 89) + 10;
  const options = [`${first}.${last}`, `${first}${last}`, `${first[0]}${last}${n}`, `${first}.${last}${n}`];
  const start = hash(id) % 2;
  const found = [...options.slice(start), ...options].find(
    (local) => local.length > 5 && !taken.has(`${local}@gmail.com`)
  );
  return `${(found ?? `${first}${last}${hash(id) % 9999}`).replace(/^\.|\.$/g, '')}@gmail.com`;
}

const US_STATE = /,\s*([A-Z]{2})\b/;
/** The state payroll taxes are paid in; '' for people outside the United States. */
export const stateIn = (place: string): string => US_STATE.exec(place)?.[1] ?? '';

const line = (text: string, max: number): string => text.replace(/\s+/g, ' ').trim().slice(0, max);

const sameName = (a: string, b: string): boolean => letters(a) === letters(b);
/** The last ones who came here: whoever is thought of next is somebody else. */
export const namesTaken = (count = 60): string[] =>
  Object.values(members.get().byId)
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, count)
    .flatMap(({ id }) => getActor(id)?.name ?? []);
/** Two people with one name are told apart the way they do it themselves: by the initial in the middle. */
function ownName(name: string, id: string): string {
  const [first, ...rest] = name.split(' ');
  if (!rest.length || !Object.values(actors.get().byId).some((other) => sameName(other.name, name)))
    return name;
  return `${first} ${rng(`middle:${id}`).pick([...'ABCDEFGHJKLMNPRSTVW'])}. ${rest.at(-1)}`;
}

/** There are fewer photos than people: whoever is met now does not look like somebody met before, as long as it goes. */
function ownFace(id: string, picture: Sketch['picture']): string {
  const taken = new Set(Object.values(actors.get().byId).map(({ avatarUrl }) => avatarUrl));
  const faces = Array.from({ length: 24 }, (_, n) => personaAvatar(n ? `${id}:${n}` : id, picture));
  return faces.find((face) => !taken.has(face)) ?? faces[0];
}

/** Puts an invented person into the world, with a LinkedIn profile. */
export function introduce(
  sketch: Sketch,
  extra: Partial<Omit<Member, 'id' | 'headline' | 'addedAt'>> & { email?: string; reach?: number } = {}
): { actor: Actor; member: Member } | null {
  const id = newId('li');
  const name = ownName(line(sketch.name, 60), id);
  if (!name) return null;
  const { email, reach, ...profile } = extra;
  const r = rng(id);
  const trait = (mean: number): number => clamp(r.gauss(mean, 0.18), 0.03, 0.97);
  const traits: Traits = {
    warmth: trait(0.55),
    skepticism: trait(profile.investor ? 0.72 : 0.5),
    humor: trait(0.4),
    generosity: trait(0.35),
    techSavvy: trait(0.65),
    temper: trait(0.3),
    activity: trait(0.6)
  };
  const at = sketch.at ?? clock.now();
  const headline = line(sketch.headline, 160);
  const actor = rememberActor({
    id,
    kind: 'persona',
    name,
    real: false,
    simulatable: true,
    handles: { email: email ?? mailFor(name, id), linkedin: slugOf(name, id) },
    avatarUrl: ownFace(id, sketch.picture),
    headline,
    occupation: headline,
    bio: sketch.about && line(sketch.about, 500),
    location: line(sketch.place, 60) || undefined,
    age: Math.round(clamp(sketch.age, 18, 74)),
    interests: [],
    voice: line(sketch.voice, 160) || 'plain, polite, to the point',
    traits,
    reach: reach ?? r.int(120, 900),
    relation: {
      sentiment: 0,
      familiarity: 1,
      notes: (sketch.notes ?? []).filter(Boolean).map((text) => ({ at, text: line(text, 400) }))
    }
  });
  const member: Member = {
    connections: Math.round(clamp(r.pareto(90, 0.9), 40, 9000)),
    ...profile,
    id,
    headline,
    addedAt: at
  };
  members.set((s) => void (s.byId[id] = member));
  return { actor, member };
}

/** The LinkedIn profile of somebody who came from elsewhere: a contact from X, a colleague, a landlord. */
export function profileFor(actor: Actor): Member {
  const known = members.get().byId[actor.id];
  if (known) return known;
  const r = rng(`li:${actor.id}`);
  return {
    id: actor.id,
    headline: actor.headline ?? actor.occupation ?? actor.bio ?? '',
    connections: Math.round(clamp(Math.min(actor.reach / 3, r.pareto(60, 0.9)), 12, 4000)),
    addedAt: clock.now()
  };
}
export function keepMember(id: Id, change: Partial<Member>): void {
  const actor = getActor(id);
  if (!actor) return;
  const base = profileFor(actor);
  members.set((s) => void (s.byId[id] = { ...base, ...s.byId[id], ...change }));
}

/** Facts drawn for each new person, so that a small model does not write the same three people again and again. */
export function nudge(seed: string): string {
  const r = rng(`nudge:${seed}`);
  const letter = (): string => r.pick([...'AABBCDDEEFGHIIJJKKLLMMNNOOPPRRSSTTUVWYZ']);
  return `initials ${letter()}. ${letter()}., ${r.pick(['man', 'woman'])}`;
}
export const tidy = line;
