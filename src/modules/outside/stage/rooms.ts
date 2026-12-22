import { bank, court, government, notary } from './plans/civic';
import { cafe, home, hotel, restaurant } from './plans/living';
import { airport, other, shop, street, venue } from './plans/public';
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

const drawn = new Map<string, Plan>();

/** The full drawing of a room. `racks` makes room for that many machines. */
export function planOf(kind: PlaceKind, seed: string, racks = 0): Plan {
  const key = `${kind}|${seed}|${kind === 'datacenter' ? racks : 0}`;
  let found = drawn.get(key);
  if (!found) {
    if (drawn.size > 24) drawn.clear();
    drawn.set(key, (found = plan(kind, seed, DRAW[kind] ?? other, racks)));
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
