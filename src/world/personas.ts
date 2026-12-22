import { clamp, hash, rng } from '@/kernel/rng';
import { FIRST_NAMES, LAST_NAMES, LIVES, PLACES, VOICES } from './names';
import type { Actor, Traits } from '@/contracts/actors';
import type { Rng } from '@/kernel/rng';

/** Profile pictures: a believable mix of photos, drawings and defaults. None is a claim about a real person. */
export function personaAvatar(seed: string): string {
  const r = rng(`avatar:${seed}`);
  const key = encodeURIComponent(seed);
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

/** The same seed always yields the same fictional person. */
export function persona(seed: string): Actor {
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
    id: `p_${hash(seed).toString(36)}`,
    kind: 'persona',
    name: r.chance(0.7)
      ? `${first} ${last}`
      : r.pick([first, first.toLowerCase(), `${first} ${last[0]}.`, handle]),
    real: false,
    simulatable: true,
    handles: {
      x: handle,
      email: `${handle.replace(/_/g, '.')}@gmail.com`,
      discord: handle.toLowerCase(),
      linkedin: `${first}-${last}`.toLowerCase()
    },
    avatarUrl: personaAvatar(seed),
    bio: '',
    location: r.chance(0.6) ? r.pick(PLACES) : undefined,
    occupation: life.occupation,
    age: r.int(18, 67),
    interests: life.interests,
    voice: r.pick(VOICES),
    traits,
    reach: Math.min(400_000, Math.round(r.pareto(30, 0.75))),
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  };
}
