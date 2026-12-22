import type { Ms } from '@/contracts/common';

/**
 * A second copy of the world, beside the database. A browser that runs short of space deletes the databases of pages
 * without asking, and a database can break. What is in `localStorage` survives both in Chrome, but there is room for ten
 * megabytes only: so the copy is compressed, and of the player's files it holds the small ones.
 */

/** What a part of the state looks like on disk. */
export interface SavedPart {
  version: number;
  state: unknown;
  secret?: boolean;
}
/** `now`: the last few minutes. `before`: the world as the version before this one left it. */
export type SpareKind = 'now' | 'before';

export interface SpareInfo {
  at: Ms;
  /** Whose world it is, for the player to recognise it. */
  player: string;
  /** The version of the site that made it. */
  build: string;
  /** Characters it takes up. */
  size: number;
}
export interface SpareState {
  parts: Map<string, SavedPart>;
  /** Which set of files belongs to it. */
  disks: string;
}
export interface SpareFile {
  volume: string;
  path: string;
  data: string | Uint8Array;
}

const KEY = 'mirrorworld:spare';
const FILES = `${KEY}:files`;
const infoKey = (kind: SpareKind): string => `${KEY}:${kind}:info`;
const dataKey = (kind: SpareKind): string => `${KEY}:${kind}`;
/** Of the ten megabytes (five million characters) a page has. */
const ROOM_FOR_FILES = 1_900_000;

const store = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

/* ------------------------------------------------------ packing --------------------------------------------------- */

const squeeze = async (
  data: Uint8Array | string,
  through: CompressionStream | DecompressionStream
): Promise<Uint8Array> => {
  const body = new Response(data as BodyInit).body;
  if (!body) return new Uint8Array();
  const out = body.pipeThrough(through as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(out as unknown as BodyInit).arrayBuffer());
};

/** Fifteen bits to a character, all of them ordinary ones: `localStorage` counts characters, not what is in them. */
const FIRST = 0x3400;
export function toText(bytes: Uint8Array): string {
  const parts: string[] = [`${bytes.length}:`];
  let codes: number[] = [];
  let held = 0;
  let bits = 0;
  for (const byte of bytes) {
    held = (held << 8) | byte;
    bits += 8;
    if (bits < 15) continue;
    bits -= 15;
    codes.push(FIRST + ((held >> bits) & 0x7fff));
    held &= (1 << bits) - 1;
    if (codes.length === 8192) {
      parts.push(String.fromCharCode(...codes));
      codes = [];
    }
  }
  if (bits) codes.push(FIRST + ((held << (15 - bits)) & 0x7fff));
  parts.push(String.fromCharCode(...codes));
  return parts.join('');
}
export function toBytes(text: string): Uint8Array {
  const start = text.indexOf(':') + 1;
  const bytes = new Uint8Array(Number(text.slice(0, start - 1)));
  let held = 0;
  let bits = 0;
  let at = 0;
  for (let i = start; i < text.length; i++) {
    held = (held << 15) | (text.charCodeAt(i) - FIRST);
    bits += 15;
    while (bits >= 8 && at < bytes.length) {
      bits -= 8;
      bytes[at++] = (held >> bits) & 0xff;
      held &= (1 << bits) - 1;
    }
  }
  if (at < bytes.length) throw new Error('The copy is not complete.');
  return bytes;
}

const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The state as text. In steps, so that a slow phone stays awake; every part was taken at the same moment. */
async function write(parts: Map<string, SavedPart>): Promise<string> {
  const out: string[] = [];
  let since = 0;
  for (const [name, part] of parts) {
    const text = `${JSON.stringify(name)}:${JSON.stringify(part)}`;
    out.push(text);
    since += text.length;
    if (since < 200_000) continue;
    since = 0;
    await breathe();
  }
  return `{${out.join(',')}}`;
}

/* ------------------------------------------------------ keeping --------------------------------------------------- */

/** What can be fetched again at any time. */
const FETCHED = new Set(['mirrorCache']);

/** The player, as far as the state says that there is one: a phone that was never set up is not worth keeping. */
export function playerOf(parts: Map<string, SavedPart>): string | null {
  const state = parts.get('player')?.state as
    { me?: { setupComplete?: boolean; firstName?: string; lastName?: string } | null } | undefined;
  return state?.me?.setupComplete ? `${state.me.firstName ?? ''} ${state.me.lastName ?? ''}`.trim() : null;
}

/** Keeps a copy, if it is `still` wanted once it is packed. False: there is no room for it, or nothing to keep. */
export async function keepSpare(
  kind: SpareKind,
  { parts, disks }: SpareState,
  build: string,
  still: () => boolean = () => true
): Promise<boolean> {
  const table = store();
  const player = playerOf(parts);
  if (!table || player === null || typeof CompressionStream === 'undefined') return false;
  const kept = new Map([...parts].filter(([name]) => !FETCHED.has(name)));
  const text = toText(
    await squeeze(
      JSON.stringify({ disks }).slice(0, -1) + `,"parts":${await write(kept)}}`,
      new CompressionStream('deflate-raw')
    )
  );
  if (!still()) return false;
  const info: SpareInfo = { at: Date.now(), player, build, size: text.length };
  const put = (): boolean => {
    try {
      // The old one stays until the new one is in, whatever happens in between: `setItem` replaces it in one go.
      table.setItem(dataKey(kind), text);
      table.setItem(infoKey(kind), JSON.stringify(info));
      return true;
    } catch {
      return false;
    }
  };
  if (put()) return true;
  // The world itself comes first, then the files, then the copy from before the update.
  if (kind === 'before') return false;
  table.removeItem(dataKey('before'));
  table.removeItem(infoKey('before'));
  if (put()) return true;
  table.removeItem(FILES);
  return put();
}

export function spareInfo(kind: SpareKind): SpareInfo | null {
  try {
    const table = store();
    const info = JSON.parse(table?.getItem(infoKey(kind)) ?? 'null') as SpareInfo | null;
    return info && table?.getItem(dataKey(kind)) ? info : null;
  } catch {
    return null;
  }
}

export async function readSpare(kind: SpareKind): Promise<SpareState | null> {
  try {
    const text = store()?.getItem(dataKey(kind));
    if (!text) return null;
    const json = new TextDecoder().decode(
      await squeeze(toBytes(text), new DecompressionStream('deflate-raw'))
    );
    const { parts, disks } = JSON.parse(json) as { parts: Record<string, SavedPart>; disks: string };
    return { parts: new Map(Object.entries(parts)), disks };
  } catch (error) {
    console.error(`[spare] the copy "${kind}" cannot be read`, error);
    return null;
  }
}

/* ------------------------------------------------------- files ---------------------------------------------------- */

/** Installed or built, not made by the player: it comes back by itself or with one command. */
const REBUILT =
  /(^|\/)(node_modules|\.git\/objects|__pycache__|\.cache|site-packages|\.next|\.venv|venv)(\/|$)/;
export const SPARE_FILE_LIMIT = 2_000_000;
export const isSpared = (path: string, size: number): boolean =>
  size <= SPARE_FILE_LIMIT && !REBUILT.test(path);

/** `files`: the most important first. Those there is no room for are left out. Returns how many are in it. */
export async function keepFiles(files: SpareFile[], still: () => boolean = () => true): Promise<number> {
  const table = store();
  if (!table || typeof CompressionStream === 'undefined') return 0;
  for (let count = files.length; count > 0; count = Math.floor(count * 0.6)) {
    const list: [volume: string, path: string, length: number, text: 0 | 1][] = [];
    const chunks: Uint8Array[] = [];
    const encoder = new TextEncoder();
    for (const { volume, path, data } of files.slice(0, count)) {
      const bytes = typeof data === 'string' ? encoder.encode(data) : data;
      list.push([volume, path, bytes.length, typeof data === 'string' ? 1 : 0]);
      chunks.push(bytes);
    }
    const head = encoder.encode(`${JSON.stringify(list)}\n`);
    const all = new Uint8Array(head.length + chunks.reduce((sum, { length }) => sum + length, 0));
    all.set(head);
    let at = head.length;
    for (const chunk of chunks) {
      all.set(chunk, at);
      at += chunk.length;
    }
    const packed = await squeeze(all, new CompressionStream('deflate-raw'));
    if (packed.length / 1.875 > ROOM_FOR_FILES) continue;
    if (!still()) return 0;
    try {
      table.setItem(FILES, toText(packed));
      return count;
    } catch {
      // Something else has taken the room.
    }
  }
  if (!files.length) table.removeItem(FILES);
  return 0;
}

export async function readFiles(): Promise<SpareFile[]> {
  try {
    const text = store()?.getItem(FILES);
    if (!text) return [];
    const all = await squeeze(toBytes(text), new DecompressionStream('deflate-raw'));
    const end = all.indexOf(10);
    const decoder = new TextDecoder();
    const list = JSON.parse(decoder.decode(all.subarray(0, end))) as [string, string, number, 0 | 1][];
    let at = end + 1;
    return list.map(([volume, path, length, isText]) => {
      const bytes = all.slice(at, (at += length));
      return { volume, path, data: isText ? decoder.decode(bytes) : bytes };
    });
  } catch (error) {
    console.error('[spare] the copied files cannot be read', error);
    return [];
  }
}
