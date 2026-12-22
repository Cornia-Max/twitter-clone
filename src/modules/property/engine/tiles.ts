import type { GeoPlace } from '@/contracts/common';

/*
 * OpenStreetMap as vector tiles, the same ones the maps of the phone are drawn from. They hold every building outline,
 * the industrial areas, the streets with their names and the shops, which is all that is needed to know where a warehouse
 * could stand. A small decoder of the Mapbox Vector Tile format, because only a few layers are of interest.
 */

export interface TileFeature {
  type: 1 | 2 | 3;
  /** Rings or lines, degrees. */
  shapes: [lon: number, lat: number][][];
  tags: Record<string, string | number | boolean>;
}
export type Tile = Record<string, TileFeature[]>;

class Reader {
  at = 0;
  constructor(private readonly bytes: Uint8Array) {}
  get done(): boolean {
    return this.at >= this.bytes.length;
  }
  varint(): number {
    let result = 0;
    let factor = 1;
    for (;;) {
      const byte = this.bytes[this.at++];
      result += (byte & 0x7f) * factor;
      if (byte < 0x80 || byte === undefined) return result;
      factor *= 128;
    }
  }
  part(): Uint8Array {
    const length = this.varint();
    this.at += length;
    return this.bytes.subarray(this.at - length, this.at);
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.at += 8;
    else if (wire === 2) this.part();
    else this.at += 4;
  }
  fixed(size: 4 | 8): number {
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.at, size);
    this.at += size;
    return size === 4 ? view.getFloat32(0, true) : view.getFloat64(0, true);
  }
}
const zigzag = (n: number): number => (n % 2 ? -(n + 1) / 2 : n / 2);
const numbers = (bytes: Uint8Array): number[] => {
  const reader = new Reader(bytes);
  const all: number[] = [];
  while (!reader.done) all.push(reader.varint());
  return all;
};

function valueOf(bytes: Uint8Array): string | number | boolean {
  const reader = new Reader(bytes);
  const key = reader.varint();
  switch (key >> 3) {
    case 1:
      return new TextDecoder().decode(reader.part());
    case 2:
      return reader.fixed(4);
    case 3:
      return reader.fixed(8);
    case 6:
      return zigzag(reader.varint());
    case 7:
      return reader.varint() === 1;
    default:
      return reader.varint();
  }
}

const lonOf = (x: number, z: number): number => (x / 2 ** z) * 360 - 180;
const latOf = (y: number, z: number): number =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
export const tileOf = (lat: number, lon: number, z: number): { x: number; y: number } => ({
  x: Math.floor(((lon + 180) / 360) * 2 ** z),
  y: Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z)
});

function shapesOf(
  commands: number[],
  type: number,
  toDegrees: (x: number, y: number) => [number, number]
): [number, number][][] {
  const shapes: [number, number][][] = [];
  let line: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < commands.length;) {
    const command = commands[i] & 7;
    let times = commands[i++] >> 3;
    if (command === 7) continue;
    if (command === 1) {
      line = [];
      shapes.push(line);
    }
    for (; times > 0; times--) {
      x += zigzag(commands[i++]);
      y += zigzag(commands[i++]);
      if (command === 1 && type === 1 && line.length) shapes.push((line = []));
      line.push(toDegrees(x, y));
    }
  }
  return shapes;
}

/** Reads the wanted layers of one tile. */
export function decodeTile(bytes: Uint8Array, z: number, x: number, y: number, wanted: string[]): Tile {
  const tile: Tile = {};
  const reader = new Reader(bytes);
  while (!reader.done) {
    const key = reader.varint();
    if (key >> 3 !== 3) {
      reader.skip(key & 7);
      continue;
    }
    const layer = new Reader(reader.part());
    let name = '';
    let extent = 4096;
    const keys: string[] = [];
    const values: (string | number | boolean)[] = [];
    const raw: Uint8Array[] = [];
    while (!layer.done) {
      const field = layer.varint();
      if (field >> 3 === 1) name = new TextDecoder().decode(layer.part());
      else if (field >> 3 === 2) raw.push(layer.part());
      else if (field >> 3 === 3) keys.push(new TextDecoder().decode(layer.part()));
      else if (field >> 3 === 4) values.push(valueOf(layer.part()));
      else if (field >> 3 === 5) extent = layer.varint();
      else layer.skip(field & 7);
    }
    if (!wanted.includes(name)) continue;
    tile[name] = raw.map((part): TileFeature => {
      const feature = new Reader(part);
      let type = 3;
      let commands: number[] = [];
      const tags: TileFeature['tags'] = {};
      while (!feature.done) {
        const field = feature.varint();
        if (field >> 3 === 2) {
          const pairs = numbers(feature.part());
          for (let i = 0; i + 1 < pairs.length; i += 2) tags[keys[pairs[i]]] = values[pairs[i + 1]];
        } else if (field >> 3 === 3) type = feature.varint();
        else if (field >> 3 === 4) commands = numbers(feature.part());
        else feature.skip(field & 7);
      }
      return {
        type: type as TileFeature['type'],
        shapes: shapesOf(commands, type, (px, py) => [lonOf(x + px / extent, z), latOf(y + py / extent, z)]),
        tags
      };
    });
  }
  return tile;
}

/* ------------------------------------------------------ fetching ------------------------------------------------- */

let template: Promise<string | null> | undefined;
const tiles = new Map<string, Promise<Tile | null>>();

const templateOf = (): Promise<string | null> =>
  (template ??= fetch('https://tiles.openfreemap.org/planet')
    .then((response) => (response.ok ? (response.json() as Promise<{ tiles: string[] }>) : null))
    .then((answer) => answer?.tiles[0] ?? null)
    .catch(() => null)
    .then((found) => {
      if (!found) template = undefined;
      return found;
    }));

export function loadTile(z: number, x: number, y: number, wanted: string[]): Promise<Tile | null> {
  const key = `${z}/${x}/${y}/${wanted.join()}`;
  let tile = tiles.get(key);
  if (!tile) {
    tile = templateOf()
      .then((url) =>
        url ? fetch(url.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))) : null
      )
      .then((response) => (response?.ok ? response.arrayBuffer() : null))
      .then((buffer) => (buffer ? decodeTile(new Uint8Array(buffer), z, x, y, wanted) : null))
      .catch(() => null);
    tiles.set(key, tile);
    void tile.then((found) => found ?? tiles.delete(key));
    if (tiles.size > 40) tiles.delete(tiles.keys().next().value as string);
  }
  return tile;
}

/** The detailed tiles around a place that hold the most industry, closest first. At most `most` are fetched. */
export async function industrialTiles(
  { lat, lon }: Pick<GeoPlace, 'lat' | 'lon'>,
  most = 5
): Promise<{ x: number; y: number; tile: Tile }[]> {
  const centre = tileOf(lat, lon, 11);
  const inside = ((lon + 180) / 360) * 2 ** 11 - centre.x;
  const below = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** 11 - centre.y;
  const around = [centre];
  // A city at the edge of its tile has its harbour in the next one.
  if (inside < 0.35) around.push({ x: centre.x - 1, y: centre.y });
  if (inside > 0.65) around.push({ x: centre.x + 1, y: centre.y });
  if (below < 0.35) around.push({ x: centre.x, y: centre.y - 1 });
  if (below > 0.65) around.push({ x: centre.x, y: centre.y + 1 });
  const wide = await Promise.all(around.map(({ x, y }) => loadTile(11, x, y, ['landuse'])));
  const home = tileOf(lat, lon, 14);
  const share = new Map<string, number>();
  for (const tile of wide)
    for (const area of tile?.landuse ?? []) {
      if (area.tags.class !== 'industrial') continue;
      for (const ring of area.shapes) {
        const size = Math.abs(ringArea(ring));
        const [midLon, midLat] = middle(ring);
        const { x, y } = tileOf(midLat, midLon, 14);
        share.set(`${x}/${y}`, (share.get(`${x}/${y}`) ?? 0) + size);
      }
    }
  const ranked = [...share]
    .map(([key, size]) => {
      const [x, y] = key.split('/').map(Number);
      return { x, y, rank: Math.sqrt(size) / (1.5 + Math.hypot(x - home.x, y - home.y)) };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, most);
  if (!ranked.length) ranked.push({ ...home, rank: 0 });
  const found = await Promise.all(
    ranked.map(async ({ x, y }) => ({
      x,
      y,
      tile: await loadTile(14, x, y, ['building', 'landuse', 'poi', 'transportation_name', 'housenumber'])
    }))
  );
  const loaded = found.filter((one): one is { x: number; y: number; tile: Tile } => !!one.tile);
  // An empty town and a map that does not answer are two different things.
  if (!loaded.length) throw new Error('The map did not answer');
  return loaded;
}

/* ------------------------------------------------------ geometry -------------------------------------------------- */

export const middle = (ring: [number, number][]): [number, number] => {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
/** Metres east and north of a point. */
export function toMetres(ring: [number, number][], origin: { lat: number; lon: number }): [number, number][] {
  const east = 111_320 * Math.cos((origin.lat * Math.PI) / 180);
  return ring.map(([lon, lat]) => [(lon - origin.lon) * east, (lat - origin.lat) * 110_574]);
}
/** Signed area of a ring in degrees, square metres. */
export function ringArea(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const [lon, lat] = middle(ring);
  return flatArea(toMetres(ring, { lat, lon }));
}
/** Shoelace. */
export const flatArea = (ring: [number, number][]): number =>
  ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    return sum + x * ny - nx * y;
  }, 0) / 2;
export function within([x, y]: [number, number], ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
