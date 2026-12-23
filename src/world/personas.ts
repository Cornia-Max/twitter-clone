import { clamp, hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { FIRST_NAMES, LAST_NAMES, LIVES, PLACES, VOICES } from './names';
import type { Actor, Traits } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';

/** Who somebody of this world is, in Claude's words. */
export interface Life {
  name: string;
  handle: string;
  city: string;
  occupation: string;
  interests: string[];
  voice: string;
  bio: string;
  picture: Picture;
  /** Their profile picture, '' without one. Not known in a world from before 23 December, until it has been put right. */
  face?: string;
  /** The country they were drawn from. Not known of those who came to be before 22 December, evening. */
  country?: string;
}
export type Picture = 'man' | 'woman' | 'something else' | 'none';

/** The invented people of this world: every world has its own (casting.ts). */
export const crowd = createSlice('crowd', () => ({
  lives: {} as Record<Id, Life>,
  /** The regulars come from all over the world. False in a world from before, until it has been put right. */
  mixed: false,
  /** Half of them are American. False in a world from before the evening of 22 December, until it has been put right. */
  evened: false,
  /** Nobody has the portrait of somebody else. False in a world from before 23 December, until it has been put right. */
  faced: false,
  /** Met while too many of them came from the player's own country. They stay who they are and turn up less often. */
  nearby: [] as Id[]
}));

export const personaId = (seed: string): Id => `p_${hash(seed).toString(36)}`;

/** Profile pictures: a believable mix of photos, drawings and defaults. None is a claim about a real person. */
export function personaAvatar(seed: string, picture?: Picture): string {
  const r = rng(`avatar:${seed}`);
  const key = encodeURIComponent(seed);
  if (picture === 'none') return '';
  if (picture === 'man' || picture === 'woman')
    return `https://randomuser.me/api/portraits/${picture === 'man' ? 'men' : 'women'}/${r.int(0, 98)}.jpg`;
  if (picture)
    return r.weighted([
      { weight: 60, item: `https://picsum.photos/seed/${key}/200` },
      { weight: 22, item: `https://api.dicebear.com/9.x/notionists/svg?seed=${key}&backgroundColor=b6e3f4` },
      { weight: 18, item: `https://api.dicebear.com/9.x/pixel-art/svg?seed=${key}` }
    ]);
  return r.weighted([
    { weight: 34, item: `https://picsum.photos/seed/${key}/200` },
    {
      weight: 30,
      item: `https://randomuser.me/api/portraits/${r.pick(['men', 'women'])}/${r.int(0, 98)}.jpg`
    },
    {
      weight: 12,
      item: `https://api.dicebear.com/9.x/notionists/svg?seed=${key}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`
    },
    { weight: 8, item: `https://api.dicebear.com/9.x/thumbs/svg?seed=${key}` },
    { weight: 6, item: `https://api.dicebear.com/9.x/pixel-art/svg?seed=${key}` },
    { weight: 10, item: '' }
  ]);
}

function handleFor(r: Rng, first: string, last: string, interest: string): string {
  const f = first.toLowerCase().replace(/[^a-z]/g, '');
  const l = last.toLowerCase();
  const word = interest.split(' ')[0].replace(/[^a-z0-9]/gi, '');
  const n = r.int(1, 9999);
  return r
    .pick([
      `${f}${l}`,
      `${f}_${l}`,
      `${f}${l[0]}${n % 100}`,
      `${word}${f}`,
      `${f}codes`,
      `the${f}${l}`,
      `${f}${n}`,
      `${l}${word}`,
      `not_${f}`,
      `${f}.${l}`.replace('.', '_'),
      `${word}_${n % 1000}`,
      `${f}irl`
    ])
    .slice(0, 15);
}

/**
 * The same seed always yields the same fictional person: a sketch at first, and whoever Claude made of them once
 * castPeople has been through.
 */
export function persona(seed: string): Actor {
  const drawn = sketch(seed);
  const life = crowd.get().lives[drawn.id];
  if (!life) return drawn;
  const { name, handle, city, picture, face, occupation, interests, voice, bio } = life;
  return {
    ...drawn,
    occupation,
    interests,
    voice,
    bio,
    name,
    handles: handlesOf(handle, name),
    avatarUrl: face ?? personaAvatar(seed, picture),
    location: city || undefined
  };
}

/** As it stands on a door plate or in a court record: first and last name, however the same person signs online. */
export function fullName(seed: string): string {
  const r = rng(`persona:${seed}`);
  return `${r.pick(FIRST_NAMES)} ${r.pick(LAST_NAMES)}`;
}

const handlesOf = (handle: string, name: string): Actor['handles'] => ({
  x: handle,
  email: `${handle.replace(/_+/g, '.').replace(/^\.|\.$/g, '')}@gmail.com`,
  discord: handle.toLowerCase(),
  linkedin: name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-|-$/g, '')
});

function sketch(seed: string): Actor {
  const r = rng(`persona:${seed}`);
  const first = r.pick(FIRST_NAMES);
  const last = r.pick(LAST_NAMES);
  const life = r.pick(LIVES);
  const handle = handleFor(r, first, last, life.interests[0]);
  const trait = (mean: number): number => clamp(r.gauss(mean, 0.2), 0.02, 0.98);
  const traits: Traits = {
    warmth: trait(0.5),
    skepticism: trait(0.55),
    humor: trait(0.5),
    generosity: trait(0.35),
    techSavvy: trait(
      /engineer|develop|ML|data|sysadmin|research|hacker|homelab|source/.test(life.occupation) ? 0.85 : 0.4
    ),
    temper: trait(0.35),
    activity: trait(0.4)
  };
  return {
    id: personaId(seed),
    kind: 'persona',
    name: r.chance(0.7)
      ? `${first} ${last}`
      : r.pick([first, first.toLowerCase(), `${first} ${last[0]}.`, handle]),
    real: false,
    simulatable: true,
    handles: handlesOf(handle, `${first} ${last}`),
    avatarUrl: personaAvatar(seed),
    bio: '',
    location: r.chance(0.6) ? r.pick(PLACES) : undefined,
    occupation: life.occupation,
    age: r.int(18, 67),
    interests: life.interests,
    voice: r.pick(VOICES),
    traits,
    reach: Math.min(60_000, Math.round(r.pareto(90, 0.95))),
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  };
}
