import { clock, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { clamp } from '@/kernel/rng';
import { pointAlong } from '../engine/geo';
import type {} from '@/contracts/emergency';
import type { MapMarker } from '@/ui/map';

/** Police cars, engines and ambulances on their way to the player, where they are on the road this moment. */
export function useUnits(): MapMarker[] {
  useNow(5 * SECOND);
  const now = clock.now();
  return (tryService('emergency')?.units() ?? []).map((unit) => {
    const share = clamp((now - unit.sentAt) / Math.max(1, unit.arrivesAt - unit.sentAt), 0, 1);
    const path = unit.path && unit.path.length > 1 ? unit.path : null;
    const at = path
      ? pointAlong(path, share).at
      : {
          lat: unit.from.lat + (unit.to.lat - unit.from.lat) * share,
          lon: unit.from.lon + (unit.to.lon - unit.from.lon) * share
        };
    return { id: `unit:${unit.id}`, ...at, look: 'place' as const, icon: unit.force, label: unit.name };
  });
}
