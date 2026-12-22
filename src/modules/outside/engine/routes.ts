import { SECOND } from '@/kernel/clock';
import { metresBetween } from './geo';
import { estimateStreets } from './travel';
import type { LonLat, Spot } from './geo';
import type { Streets } from './travel';

interface OsrmAnswer {
  code?: string;
  routes?: { distance: number; duration: number; geometry: { coordinates: LonLat[] } }[];
  waypoints?: { location: LonLat; name: string; distance: number }[];
}

async function osrm(url: string): Promise<OsrmAnswer | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(9000), referrerPolicy: 'no-referrer' });
    const answer = (await response.json()) as OsrmAnswer;
    return answer.code ? answer : null;
  } catch {
    return null;
  }
}

const at = ({ lat, lon }: Spot): string => `${lon.toFixed(5)},${lat.toFixed(5)}`;
const known = new Map<string, Promise<Streets>>();

/** The way through real streets from the public OSRM servers; the closed-form estimate when they cannot be asked. */
export function streetsBetween(from: Spot, to: Spot): Promise<Streets> {
  const key = `${at(from)};${at(to)}`;
  const before = known.get(key);
  if (before) return before;
  const work = (async (): Promise<Streets> => {
    const crow = metresBetween(from, to);
    const estimate = estimateStreets(from, to);
    // No server routes across an ocean, and half the globe is too much to ask for.
    if (crow > 4_000_000) return { ...estimate, connected: false };
    const options = `overview=${crow < 30_000 ? 'full' : 'simplified'}&geometries=geojson`;
    const [drive, foot] = await Promise.all([
      osrm(`https://router.project-osrm.org/route/v1/driving/${key}?${options}`).then(
        (answer) =>
          answer ?? osrm(`https://routing.openstreetmap.de/routed-car/route/v1/driving/${key}?${options}`)
      ),
      crow < 30_000
        ? osrm(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${key}?${options}`)
        : null
    ]);
    if (!drive) {
      known.delete(key);
      return estimate;
    }
    const route = drive.routes?.[0];
    const snapped = Math.max(0, ...(drive.waypoints ?? []).map(({ distance }) => distance));
    if (!route || snapped > Math.max(5000, crow * 0.3)) return { ...estimate, connected: false };
    const walk = foot?.routes?.[0];
    return {
      connected: true,
      metres: route.distance,
      driveMs: route.duration * SECOND,
      path: route.geometry.coordinates,
      ...(walk && { foot: { metres: walk.distance, path: walk.geometry.coordinates } })
    };
  })();
  if (known.size > 60) known.clear();
  known.set(key, work);
  return work;
}

/** The street nearest to a spot. */
export async function streetAt(spot: Spot): Promise<{ at: Spot; name: string; metres: number } | null> {
  const answer = await osrm(`https://router.project-osrm.org/nearest/v1/driving/${at(spot)}?number=1`);
  const hit = answer?.waypoints?.[0];
  return hit
    ? { at: { lat: hit.location[1], lon: hit.location[0] }, name: hit.name, metres: hit.distance }
    : null;
}
