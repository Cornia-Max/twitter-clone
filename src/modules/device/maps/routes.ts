import { isOnline } from '@/os/api';
import { SECOND } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import type { Ms } from '@/contracts/common';

export interface Point {
  lat: number;
  lon: number;
}
export type Travel = 'car' | 'walk' | 'bike';

export interface Step {
  text: string;
  metres: number;
  icon: 'straight' | 'left' | 'right' | 'round' | 'turn' | 'end' | 'start';
}
export interface Way {
  metres: number;
  ms: Ms;
  path: [number, number][];
  /** The longest road of the way: 'via US-101 S'. */
  via: string;
  steps: Step[];
}

interface OsrmStep {
  distance: number;
  name?: string;
  ref?: string;
  maneuver: { type: string; modifier?: string; exit?: number };
}
export interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] };
  legs?: { steps?: OsrmStep[] }[];
}

const SERVERS: Record<Travel, string[]> = {
  car: [
    'https://router.project-osrm.org/route/v1/driving/',
    'https://routing.openstreetmap.de/routed-car/route/v1/driving/'
  ],
  walk: ['https://routing.openstreetmap.de/routed-foot/route/v1/foot/'],
  bike: ['https://routing.openstreetmap.de/routed-bike/route/v1/bike/']
};

const roadOf = ({ name, ref }: OsrmStep): string => name || ref?.split(';')[0].trim() || '';

function stepOf(step: OsrmStep): Step {
  const { type, modifier = '', exit } = step.maneuver;
  const road = roadOf(step);
  const onto = road && ` onto ${road}`;
  const side = modifier.includes('left') ? 'left' : modifier.includes('right') ? 'right' : undefined;
  const out = (text: string, icon: Step['icon']): Step => ({ text, icon, metres: step.distance });
  if (type === 'depart') return out(road ? `Start on ${road}` : 'Start', 'start');
  if (type === 'arrive') return out('You have arrived', 'end');
  if (type === 'roundabout' || type === 'rotary')
    return out(
      exit ? `At the roundabout, take exit ${exit}${onto}` : `Go through the roundabout${onto}`,
      'round'
    );
  if (modifier === 'uturn') return out(`Make a U-turn${onto}`, 'turn');
  if (type === 'merge') return out(`Merge${onto}`, side ?? 'straight');
  if (type === 'on ramp') return out(`Take the ramp${onto}`, side ?? 'straight');
  if (type === 'off ramp') return out(`Take the exit${onto}`, side ?? 'straight');
  if (type === 'fork') return out(`Keep ${side ?? 'straight'}${onto}`, side ?? 'straight');
  if (side)
    return out(
      `${modifier.startsWith('slight') ? 'Slight' : modifier.startsWith('sharp') ? 'Sharp' : 'Turn'} ${side}${onto}`,
      side
    );
  return out(`Continue${road && ` on ${road}`}`, 'straight');
}

/** Straight on along the same road is not a step of its own. */
export function stepsOf(route: OsrmRoute): Step[] {
  const out: Step[] = [];
  let road = '';
  for (const raw of route.legs?.flatMap(({ steps }) => steps ?? []) ?? []) {
    const step = stepOf(raw);
    const last = out.at(-1);
    if (last && step.icon === 'straight' && (!roadOf(raw) || roadOf(raw) === road))
      last.metres += step.metres;
    else out.push(step);
    road = roadOf(raw) || road;
  }
  return out;
}

export function wayOf(route: OsrmRoute): Way {
  const lengths = new Map<string, number>();
  for (const step of route.legs?.flatMap(({ steps }) => steps ?? []) ?? [])
    if (roadOf(step)) lengths.set(roadOf(step), (lengths.get(roadOf(step)) ?? 0) + step.distance);
  return {
    metres: route.distance,
    ms: route.duration * SECOND,
    path: route.geometry.coordinates,
    via: [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '',
    steps: stepsOf(route)
  };
}

/** The usual traffic of an hour, as the world outside counts it when the player really drives. */
export const trafficNow = (at: Ms): number => tryService('outside')?.traffic?.(at) ?? 1;
export type Jam = 'light' | 'usual' | 'heavy';
export const jamOf = (factor: number): Jam => (factor < 1.15 ? 'light' : factor < 1.45 ? 'usual' : 'heavy');

const known = new Map<string, Way[]>();

/** Ways through real streets, the best first. Empty when there is none; null when nobody could be asked. */
export async function waysBetween(from: Point, to: Point, travel: Travel): Promise<Way[] | null> {
  const key = [from, to].map(({ lat, lon }) => `${lon.toFixed(5)},${lat.toFixed(5)}`).join(';');
  const id = `${travel}:${key}`;
  const before = known.get(id);
  if (before) return before;
  if (!isOnline()) return null;
  for (const server of SERVERS[travel])
    try {
      const response = await fetch(
        `${server}${key}?overview=full&geometries=geojson&steps=true&alternatives=true`,
        {
          signal: AbortSignal.timeout(9000),
          referrerPolicy: 'no-referrer'
        }
      );
      const answer = (await response.json()) as {
        code?: string;
        routes?: OsrmRoute[];
        waypoints?: { distance: number }[];
      };
      if (!answer.code) continue;
      // Snapped to a road far away: the other side of an ocean is not reached by car.
      const snapped = Math.max(0, ...(answer.waypoints ?? []).map(({ distance }) => distance));
      const ways = snapped > 20_000 ? [] : (answer.routes ?? []).map(wayOf);
      if (known.size > 40) known.clear();
      known.set(id, ways);
      return ways;
    } catch {
      // The next server may answer.
    }
  return null;
}

export function lengthText(metres: number, imperial: boolean): string {
  if (imperial) {
    const miles = metres / 1609.344;
    return miles < 0.19
      ? `${Math.round((metres * 3.28084) / 50) * 50} ft`
      : `${miles < 10 ? miles.toFixed(1) : Math.round(miles).toLocaleString('en-US')} mi`;
  }
  return metres < 950
    ? `${Math.round(metres / 10) * 10} m`
    : `${metres < 10_000 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000).toLocaleString('en-US')} km`;
}

export function tripText(ms: Ms): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${minutes % 60 ? ` ${minutes % 60} min` : ''}`;
  const days = Math.floor(hours / 24);
  return `${days} d${hours % 24 ? ` ${hours % 24} hr` : ''}`;
}
