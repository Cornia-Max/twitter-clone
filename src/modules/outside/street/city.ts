import { localAround } from '../engine/geo';
import type { Map as LibreMap } from 'maplibre-gl';
import type { Local, Point, Spot } from '../engine/geo';

/* The streets around the player, read from the vector tiles a MapLibre map has already loaded, in local metres. */

export interface Building {
  key: string;
  rings: Point[][];
  base: number;
  height: number;
  colour?: string;
}

export interface Road {
  key: string;
  line: Point[];
  /** Carriageway in metres; 0 for footpaths. */
  width: number;
  /** Pavement on both sides, in metres. */
  walk: number;
  kind: 'road' | 'service' | 'path';
  busy: boolean;
  oneway: boolean;
}

export interface Area {
  key: string;
  rings: Point[][];
  kind: 'grass' | 'wood' | 'water' | 'pitch' | 'plaza';
}

export interface Door {
  key: string;
  name: string;
  className: string;
  subclass?: string;
  at: Point;
  spot: Spot;
  rank: number;
}

export interface City {
  local: Local;
  buildings: Building[];
  roads: Road[];
  areas: Area[];
  doors: Door[];
}

const WIDTHS: Record<string, [width: number, walk: number]> = {
  motorway: [15, 0],
  trunk: [14, 3.2],
  primary: [14, 3.6],
  secondary: [12.5, 3.4],
  tertiary: [11, 3.2],
  minor: [9, 2.8],
  busway: [7, 2],
  service: [4.6, 0],
  track: [3, 0],
  path: [0, 2.2],
  pedestrian: [0, 5]
};

const keyOf = ([x, y]: Point): string => `${Math.round(x * 2)},${Math.round(y * 2)}`;

interface Shape {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates?: unknown };
}

type Coordinates = [number, number][];

/** Everything within `reach` metres of the origin that has been loaded so far. */
export function readCity(
  map: LibreMap,
  origin: Spot,
  reach: number,
  local: Local = localAround(origin)
): City {
  const centre = local.to(origin);
  const near = (points: Point[]): boolean => {
    let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) {
      west = Math.min(west, x);
      east = Math.max(east, x);
      south = Math.min(south, y);
      north = Math.max(north, y);
    }
    return (
      east > centre[0] - reach &&
      west < centre[0] + reach &&
      north > centre[1] - reach &&
      south < centre[1] + reach
    );
  };
  const read = (sourceLayer: string): Shape[] =>
    map.querySourceFeatures('openmaptiles', { sourceLayer }) as unknown as Shape[];
  const line = (coordinates: Coordinates): Point[] => coordinates.map(([lon, lat]) => local.to({ lat, lon }));
  const polygons = ({ geometry }: Shape): Point[][][] => {
    const all =
      geometry.type === 'Polygon'
        ? [geometry.coordinates as Coordinates[]]
        : geometry.type === 'MultiPolygon'
          ? (geometry.coordinates as Coordinates[][])
          : [];
    return all.map((rings) => rings.map(line)).filter(([outer]) => outer.length > 3 && near(outer));
  };
  const lines = ({ geometry }: Shape): Point[][] => {
    const all =
      geometry.type === 'LineString'
        ? [geometry.coordinates as Coordinates]
        : geometry.type === 'MultiLineString'
          ? (geometry.coordinates as Coordinates[])
          : [];
    return all.map(line).filter((points) => points.length > 1 && near(points));
  };

  const buildings = new Map<string, Building>();
  for (const shape of read('building')) {
    const { render_height: top, render_min_height: base = 0, colour } = shape.properties;
    if (shape.properties.hide_3d) continue;
    for (const rings of polygons(shape)) {
      const key = `${keyOf(rings[0][0])};${keyOf(rings[0][1])};${rings[0].length}`;
      buildings.set(key, {
        key,
        rings,
        base: Number(base),
        height: Math.max(3, Number(top ?? 6)),
        ...(typeof colour === 'string' && { colour })
      });
    }
  }

  const roads = new Map<string, Road>();
  for (const shape of read('transportation')) {
    const { class: name, brunnel, indoor, oneway, subclass } = shape.properties;
    if (brunnel === 'tunnel' || indoor) continue;
    const size = WIDTHS[String(name)];
    if (!size || subclass === 'platform') continue;
    if (name === 'path' && subclass === 'corridor') continue;
    for (const points of lines(shape)) {
      const key = `${keyOf(points[0])};${keyOf(points[points.length - 1])};${points.length}`;
      roads.set(key, {
        key,
        line: points,
        width: size[0],
        walk: size[1],
        kind:
          name === 'path' || name === 'pedestrian'
            ? 'path'
            : name === 'service' || name === 'track'
              ? 'service'
              : 'road',
        busy: ['primary', 'secondary', 'trunk', 'tertiary'].includes(String(name)),
        oneway: !!oneway
      });
    }
  }

  const areas = new Map<string, Area>();
  const area = (
    layer: string,
    kindOf: (properties: Record<string, unknown>) => Area['kind'] | null
  ): void => {
    for (const shape of read(layer)) {
      const kind = kindOf(shape.properties);
      if (!kind) continue;
      for (const rings of polygons(shape)) {
        const key = `${kind};${keyOf(rings[0][0])};${rings[0].length}`;
        areas.set(key, { key, rings, kind });
      }
    }
  };
  area('landcover', ({ class: name }) => (name === 'grass' ? 'grass' : name === 'wood' ? 'wood' : null));
  area('park', () => 'grass');
  area('landuse', ({ class: name }) =>
    ['pitch', 'playground', 'track'].includes(String(name)) ? 'pitch' : name === 'cemetery' ? 'grass' : null
  );
  area('transportation', ({ class: name }) => (name === 'path' || name === 'pedestrian' ? 'plaza' : null));
  area('water', ({ brunnel }) => (brunnel === 'tunnel' ? null : 'water'));

  const doors = new Map<string, Door>();
  for (const { properties, geometry } of read('poi')) {
    const name = String(properties.name_en ?? properties.name ?? '');
    if (geometry.type !== 'Point' || !name) continue;
    const [lon, lat] = geometry.coordinates as [number, number];
    const at = local.to({ lat, lon });
    if (Math.hypot(at[0] - centre[0], at[1] - centre[1]) > reach) continue;
    const key = `${name};${keyOf(at)}`;
    doors.set(key, {
      key,
      name,
      className: String(properties.class ?? ''),
      subclass: properties.subclass as string | undefined,
      at,
      spot: { lat, lon },
      rank: Number(properties.rank ?? 99)
    });
  }
  return {
    local,
    buildings: [...buildings.values()],
    roads: [...roads.values()],
    areas: [...areas.values()],
    doors: [...doors.values()]
  };
}
