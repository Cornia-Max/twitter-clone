import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { areaCodes } from './area-codes';
import type { GeoPlace } from '@/contracts/common';
import type { Player } from '@/contracts/identity';

export const player = createSlice('player', () => ({ me: null as Player | null }));

export const getPlayer = (): Player | null => player.get().me;
export const usePlayer = (): Player | null => player.use(({ me }) => ({ me })).me;
export const playerName = (): string => {
  const me = getPlayer();
  return me ? `${me.firstName} ${me.lastName}`.trim() : 'You';
};

/**
 * Fictional-use numbers only: +1 (area) 555-0100 through 555-0199 are reserved and can never ring a real phone. Without
 * a place it is one from where the player lives.
 */
export function simulatedPhoneNumber(seed: string, place: GeoPlace | undefined = getPlayer()?.home): string {
  const r = rng(`phone:${seed}:${clock.now()}`);
  return `+1 (${r.pick(areaCodes(place))}) 555-01${String(r.int(0, 99)).padStart(2, '0')}`;
}
