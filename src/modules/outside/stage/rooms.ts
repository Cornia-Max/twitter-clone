import { bank, court, government, notary } from './plans/civic';
import { plot, warehouse } from './plans/industry';
import { cafe, home, hotel, restaurant } from './plans/living';
import { airport, other, shop, street, venue } from './plans/public';
import { ON_THE_WAY } from './plans/travel';
import { audience, cell, hearing } from './plans/state';
import { datacenter, office } from './plans/work';
import { plan } from './plan';
import type { PlaceKind } from '@/contracts/outside';
import type { Draw, Plan } from './plan';
import type { Room } from './types';

const DRAW: Record<PlaceKind, Draw> = {
  home,
  office,
  datacenter,
  bank,
  court,
  notary,
  government,
  cafe,
  restaurant,
  venue,
  shop,
  airport,
  hotel,
  street,
  other
};

/** What somebody shows who has it to let or to sell. */
const INDUSTRY: Record<string, Draw> = { property: warehouse, plot };

/** A carriage is a carriage, and the seat of a government and its parliament are no office with counters. */
const drawOf = (kind: PlaceKind, seed: string): Draw =>
  ON_THE_WAY[/^on:(\w+):/.exec(seed)?.[1] ?? ''] ??
  (kind === 'other' ? INDUSTRY[seed.split(':')[0]] : undefined) ??
  (kind !== 'government'
    ? (DRAW[kind] ?? other)
    : seed.startsWith('seat:')
      ? audience
      : seed.startsWith('hearing:')
        ? hearing
        : seed.startsWith('cell:')
          ? cell
          : government);

const drawn = new Map<string, Plan>();

/** The full drawing of a room. `racks` makes room for that many machines. */
export function planOf(kind: PlaceKind, seed: string, racks = 0): Plan {
  const key = `${kind}|${seed}|${kind === 'datacenter' ? racks : 0}`;
  let found = drawn.get(key);
  if (!found) {
    if (drawn.size > 24) drawn.clear();
    drawn.set(key, (found = plan(kind, seed, drawOf(kind, seed), racks)));
  }
  return found;
}

/** What is in the room that belongs to this place, and where people can be. Same kind and seed, same room. */
export function roomOf(kind: PlaceKind, seed: string): Room {
  const { spots, description } = planOf(kind, seed);
  return {
    description,
    spots: spots.map(({ id, label, kind: what, role }) => ({ id, label, kind: what, ...(role && { role }) }))
  };
}
