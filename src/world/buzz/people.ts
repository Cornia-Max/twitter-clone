import { z } from 'zod';
import { rng } from '@/kernel/rng';
import { getActor, rememberActor } from '@/world/actors';
import { COUNTRIES } from '@/world/names';
import { crowd, persona, personaId } from '@/world/personas';
import { standMark } from '@/world/fans/mark';
import { getPlayer } from '@/world/player';
import type { Id } from '@/contracts/common';
import type { Actor } from '@/contracts/actors';

/* People who step out of the crowd. The call that writes their words also says who they are, and they stay that person. */

const share = (value: number): string => value.toFixed(1);

/** Bare facts about somebody nobody has met: Claude works out who that is. */
export function slot(seed: string): string {
  const r = rng(`facts:${seed}`);
  const { age, traits: t } = persona(seed);
  const home = getPlayer()?.home.country;
  const country = home && r.chance(0.07) ? home : r.weighted(COUNTRIES);
  const letter = (): string => r.pick([...'AABBCCDDEEFFGGHHIIJJKKLLMMNNOOPPRRSSTTUVVWWXYYZZ']);
  return `${age}, ${country}, name begins with ${letter()} and ${letter()}; warm ${share(t.warmth)}, distrustful ${share(t.skepticism)}, funny ${share(t.humor)}, hot-headed ${share(t.temper)}, good with tech ${share(t.techSavvy)}. ${standMark({ id: personaId(seed) })}`;
}

/** Who somebody new turns out to be. Left empty for those who are known already. */
export const Someone = {
  name: z.string().describe('the full name written out, never initials; not a celebrity'),
  handle: z.string().describe('up to 15 letters, digits, underscores'),
  city: z.string(),
  work: z.string().describe('what fills their days, concretely, under 10 words'),
  voice: z.string().describe('how exactly they write online, under 14 words'),
  picture: z.enum(['man', 'woman', 'something else', 'none'])
};
export type SomeoneSaid = {
  name: string;
  handle: string;
  city: string;
  work: string;
  voice: string;
  picture: 'man' | 'woman' | 'something else' | 'none';
};

const HANDLE = /^[A-Za-z0-9_]{3,15}$/;

export function meet(seed: string, who: SomeoneSaid): Actor {
  const id: Id = personaId(seed);
  const known = getActor(id);
  if (known) return known;
  const written = who.name.trim().slice(0, 50);
  const name = /^([A-Z]\.? ?){1,3}$/.test(written) ? '' : written;
  const handle = who.handle.trim().replace(/^@/, '');
  if (name && !crowd.get().lives[id])
    crowd.set((s) => {
      s.lives[id] = {
        name,
        handle: HANDLE.test(handle) ? handle : (persona(seed).handles.x ?? 'somebody'),
        city: who.city.trim().slice(0, 60),
        occupation: who.work.trim().slice(0, 120),
        interests: [],
        voice: who.voice.trim().slice(0, 160) || persona(seed).voice,
        bio: '',
        picture: who.picture
      };
    });
  return rememberActor(persona(seed));
}
