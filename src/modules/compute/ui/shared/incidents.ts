import { clock, MINUTE, useNow } from '@/kernel/clock';
import { useHazards } from '../../engine';
import type { Hazard } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

export const isActive = (hazard: Hazard, now: Ms): boolean =>
  hazard.startsAt <= now && (!hazard.endsAt || hazard.endsAt > now);

/** Hazards with the time they are to be compared with. A plain minute tick would hide a new one until the next beat. */
export function useIncidents(): { hazards: Hazard[]; now: Ms } {
  useNow(MINUTE);
  const hazards = useHazards();
  return { hazards, now: clock.now() };
}
