import { rng } from '@/kernel/rng';
import { FIRST_NAMES, LAST_NAMES } from '@/world/names';
import { persona } from '@/world/personas';
import type { Actor } from '@/contracts/actors';

export const surnameOf = (name: string): string => name.split(' ').at(-1)!;

/** A person met in an office: first and last name on the door, whoever they are online. */
export function professional(seed: string): Actor {
  const r = rng(`professional:${seed}`);
  return { ...persona(seed), name: `${r.pick(FIRST_NAMES)} ${r.pick(LAST_NAMES)}`, avatarUrl: undefined };
}
