/** Plane and sphere geometry. Points are [lon, lat] like in GeoJSON, local coordinates are metres east and north. */
export type LonLat = [number, number];
export type Point = [number, number];

const RAD = Math.PI / 180;
const EARTH = 6_371_008.8;
const METRES_PER_DEGREE = 111_195;

export interface Spot {
  lat: number;
  lon: number;
}

export function metresBetween(a: Spot, b: Spot): number {
  const h =
    Math.sin(((b.lat - a.lat) * RAD) / 2) ** 2 +
    Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(((b.lon - a.lon) * RAD) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Degrees clockwise from north. */
export function bearing(a: Spot, b: Spot): number {
  const dLon = (b.lon - a.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(b.lat * RAD);
  const x =
    Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
    Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function destination(from: Spot, bearingDeg: number, metres: number): Spot {
  const d = metres / EARTH;
  const lat1 = from.lat * RAD;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearingDeg * RAD)
  );
  const lon2 =
    from.lon * RAD +
    Math.atan2(
      Math.sin(bearingDeg * RAD) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );
  return { lat: lat2 / RAD, lon: ((lon2 / RAD + 540) % 360) - 180 };
}

/** Points along the great circle, for flights. */
export function greatCircle(a: Spot, b: Spot, steps = 48): LonLat[] {
  const total = metresBetween(a, b);
  const path: LonLat[] = [[a.lon, a.lat]];
  let previous = a.lon;
  for (let i = 1; i <= steps; i++) {
    const f = (total * i) / steps;
    // Bearing changes along the way, so every point starts from the origin again.
    const at = i === steps ? b : destination(a, bearing(a, b), f);
    let { lon } = at;
    // Keep the line continuous across the date line.
    while (lon - previous > 180) lon -= 360;
    while (lon - previous < -180) lon += 360;
    previous = lon;
    path.push([lon, at.lat]);
  }
  return path;
}

export function pathLength(path: LonLat[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += metresBetween(spot(path[i - 1]), spot(path[i]));
  return sum;
}

export const spot = ([lon, lat]: LonLat): Spot => ({ lat, lon });
export const lonLat = ({ lat, lon }: Spot): LonLat => [lon, lat];

/** The point a share 0..1 of the way along, and the direction of travel there. */
export function pointAlong(path: LonLat[], share: number): { at: Spot; heading: number; index: number } {
  if (path.length < 2) return { at: spot(path[0] ?? [0, 0]), heading: 0, index: 0 };
  let left = pathLength(path) * Math.min(1, Math.max(0, share));
  for (let i = 1; i < path.length; i++) {
    const from = spot(path[i - 1]);
    const to = spot(path[i]);
    const step = metresBetween(from, to);
    if (left <= step || i === path.length - 1) {
      const t = step ? Math.min(1, left / step) : 0;
      return {
        at: { lat: from.lat + (to.lat - from.lat) * t, lon: from.lon + (to.lon - from.lon) * t },
        heading: bearing(from, to),
        index: i
      };
    }
    left -= step;
  }
  return { at: spot(path[path.length - 1]), heading: 0, index: path.length - 1 };
}

/** Flat metres around an origin: exact enough for a few kilometres. */
export interface Local {
  origin: Spot;
  to: (at: Spot) => Point;
  from: (point: Point) => Spot;
}
export function localAround(origin: Spot): Local {
  const perLon = METRES_PER_DEGREE * Math.cos(origin.lat * RAD);
  return {
    origin,
    to: ({ lat, lon }) => [(lon - origin.lon) * perLon, (lat - origin.lat) * METRES_PER_DEGREE],
    from: ([x, y]) => ({ lat: origin.lat + y / METRES_PER_DEGREE, lon: origin.lon + x / perLon })
  };
}
