import { unzlibSync, zlibSync } from 'fflate';
import { vfs } from '@/kernel/vfs';
import type { Fs } from '../host/fs';

/** The few file operations git needs, so a repo can live on a machine or in a volume of the simulated GitHub. */
export interface Files {
  read(path: string): Promise<Uint8Array | null>;
  write(path: string, data: Uint8Array | string): Promise<void>;
  exists(path: string): Promise<boolean>;
  names(path: string): Promise<string[]>;
  rm(path: string): Promise<void>;
}
export const machineFiles = (fs: Fs): Files => ({
  read: (path) => fs.read(path).catch(() => null),
  write: (path, data) => fs.save(path, data),
  exists: (path) => fs.exists(path),
  names: (path) =>
    fs.list(path).then(
      (l) => l.map((s) => s.name),
      () => []
    ),
  rm: (path) => fs.rm(path).catch(() => undefined)
});
export const volumeFiles = (volume: string): Files => ({
  read: (path) => vfs.read(volume, path).catch(() => null),
  write: async (path, data) => void (await vfs.write(volume, path, data)),
  exists: (path) => vfs.exists(volume, path),
  names: (path) =>
    vfs.list(volume, path).then(
      (l) => l.map((s) => s.name),
      () => []
    ),
  rm: async (path) => void (await vfs.rm(volume, path).catch(() => undefined))
});

export type Kind = 'blob' | 'tree' | 'commit' | 'tag';
export interface GitObject {
  type: Kind;
  data: Uint8Array;
}
export interface TreeEntry {
  /** 100644, 100755, 120000 or 40000 for a directory. */
  mode: string;
  sha: string;
}
export interface Person {
  name: string;
  email: string;
  /** Seconds. */
  at: number;
  zone: string;
}
export interface Commit {
  sha: string;
  tree: string;
  parents: string[];
  author: Person;
  committer: Person;
  message: string;
}
export interface IndexEntry extends TreeEntry {
  path: string;
  size: number;
  mtime: number;
  /** 1 base, 2 ours, 3 theirs while a conflict is open; 0 otherwise. */
  stage: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const bytesOf = (text: string): Uint8Array => encoder.encode(text);
export const textOf = (data: Uint8Array): string => decoder.decode(data);
const hex = (data: Uint8Array): string => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g) ?? [], (h) => parseInt(h, 16));
function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
const sha1 = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-1', new Uint8Array(data)));

export async function hashObject(type: Kind, data: Uint8Array): Promise<{ sha: string; raw: Uint8Array }> {
  const raw = join(bytesOf(`${type} ${data.length}\0`), data);
  return { sha: hex(await sha1(raw)), raw };
}

const person = ({ name, email, at, zone }: Person): string => `${name} <${email}> ${at} ${zone}`;
function parsePerson(text: string): Person {
  const [, name = '', email = '', at = '0', zone = '+0000'] =
    /^(.*?) ?<(.*?)> (\d+) ([+-]\d{4})$/.exec(text) ?? [];
  return { name, email, at: Number(at), zone };
}

/** Objects of a repository: zlib files under objects/ab/cdef..., as git stores them. */
export class ObjectStore {
  private cache = new Map<string, GitObject>();
  /** Fetches what a clone left out. */
  promised?: (sha: string) => Promise<boolean>;
  private cut?: Promise<Set<string>>;
  constructor(
    readonly files: Files,
    readonly dir: string
  ) {}
  private path = (sha: string): string => `${this.dir}/objects/${sha.slice(0, 2)}/${sha.slice(2)}`;
  has = async (sha: string): Promise<boolean> => this.cache.has(sha) || this.files.exists(this.path(sha));

  async read(sha: string): Promise<GitObject> {
    const known = this.cache.get(sha);
    if (known) return known;
    let packed = await this.files.read(this.path(sha));
    if (!packed && (await this.promised?.(sha))) packed = await this.files.read(this.path(sha));
    if (!packed) throw new Error(`unable to read sha1 file of ${sha}`);
    const raw = unzlibSync(packed);
    const end = raw.indexOf(0);
    const object: GitObject = {
      type: textOf(raw.subarray(0, end)).split(' ')[0] as Kind,
      data: raw.slice(end + 1)
    };
    if (object.data.length < 200_000) this.cache.set(sha, object);
    return object;
  }
  /** `keep: false` for one of thousands: it is not held in memory for the next command. */
  async write(type: Kind, data: Uint8Array, { keep = true } = {}): Promise<string> {
    const { sha, raw } = await hashObject(type, data);
    if (!(await this.has(sha)))
      await this.files.write(this.path(sha), zlibSync(raw, { level: keep ? 6 : 1 }));
    if (keep) this.cache.set(sha, { type, data });
    return sha;
  }
  /** Commits a clone stops at, although they have parents: .git/shallow. */
  private shallow = (): Promise<Set<string>> =>
    (this.cut ??= this.files
      .read(`${this.dir}/shallow`)
      .then((data) => new Set(data ? textOf(data).split('\n').filter(Boolean) : [])));
  async setShallow(shas: string[]): Promise<void> {
    const all = new Set([...(await this.shallow()), ...shas]);
    this.cut = Promise.resolve(all);
    if (all.size) await this.files.write(`${this.dir}/shallow`, `${[...all].join('\n')}\n`);
  }
  /** Copies everything reachable from `sha` that the other store lacks. Returns the number of objects copied. */
  async copyTo(other: ObjectStore, sha: string): Promise<{ count: number; bytes: number }> {
    let count = 0;
    let bytes = 0;
    const seen = new Set<string>();
    const queue = [sha];
    const cut = await this.shallow();
    if (cut.size) await other.setShallow([...cut]);
    // What this side never had the other one is promised too.
    const promises = await this.files.read(`${this.dir}/promisor`);
    if (promises && !(await other.files.exists(`${other.dir}/promisor`)))
      await other.files.write(`${other.dir}/promisor`, promises);
    const left = promises ? textOf(promises) : '';
    while (queue.length) {
      const next = queue.pop() as string;
      if (seen.has(next) || (await other.has(next))) continue;
      seen.add(next);
      const packed = await this.files.read(this.path(next));
      if (!packed && left.includes(next)) continue;
      if (!packed) throw new Error(`unable to read ${next}`);
      const { type, data } = await this.read(next);
      await other.files.write(other.path(next), packed);
      count++;
      bytes += packed.length;
      if (type === 'commit') {
        const commit = parseCommit(next, data);
        queue.push(commit.tree, ...(cut.has(next) ? [] : commit.parents));
      } else if (type === 'tree') queue.push(...[...parseTree(data).values()].map((e) => e.sha));
      else if (type === 'tag') queue.push(...(await this.peeled(next).then((to) => (to ? [to] : []))));
    }
    return { count, bytes };
  }

  /** What a tag with a message stands on; anything else stands for itself. */
  async peeled(sha: string): Promise<string | null> {
    if (!(await this.has(sha))) return sha;
    const { type, data } = await this.read(sha);
    return type === 'tag' ? (/^object (\w+)/.exec(textOf(data))?.[1] ?? null) : sha;
  }

  async commit(sha: string): Promise<Commit> {
    const object = await this.read(sha);
    if (object.type !== 'commit') throw new Error(`${sha} is not a commit`);
    const commit = parseCommit(sha, object.data);
    return (await this.shallow()).has(sha) ? { ...commit, parents: [] } : commit;
  }
  writeCommit(commit: Omit<Commit, 'sha'>): Promise<string> {
    return this.write('commit', commitBytes(commit));
  }
  /** A commit under the number it has on a server that keeps no git objects: people compare those numbers. */
  async adoptCommit(sha: string, commit: Omit<Commit, 'sha'>): Promise<void> {
    if (!(await this.has(sha))) await this.adopt(sha, { type: 'commit', data: commitBytes(commit) });
  }
  async adopt(sha: string, { type, data }: GitObject): Promise<void> {
    const { raw } = await hashObject(type, data);
    await this.files.write(this.path(sha), zlibSync(raw, { level: 6 }));
    this.cache.set(sha, { type, data });
  }

  /** All files below a tree, path to entry. */
  async flatten(
    sha: string | null,
    prefix = '',
    out = new Map<string, TreeEntry>()
  ): Promise<Map<string, TreeEntry>> {
    if (!sha) return out;
    for (const [name, entry] of parseTree((await this.read(sha)).data)) {
      if (entry.mode === '40000') await this.flatten(entry.sha, `${prefix}${name}/`, out);
      else out.set(prefix + name, entry);
    }
    return out;
  }
  async writeTree(files: Map<string, TreeEntry>): Promise<string> {
    const here = new Map<string, TreeEntry>();
    const below = new Map<string, Map<string, TreeEntry>>();
    for (const [path, entry] of files) {
      const slash = path.indexOf('/');
      if (slash < 0) here.set(path, entry);
      else {
        const name = path.slice(0, slash);
        const inner = below.get(name) ?? new Map<string, TreeEntry>();
        inner.set(path.slice(slash + 1), entry);
        below.set(name, inner);
      }
    }
    for (const [name, inner] of below) here.set(name, { mode: '40000', sha: await this.writeTree(inner) });
    const key = ([name, entry]: [string, TreeEntry]): string => (entry.mode === '40000' ? `${name}/` : name);
    const entries = [...here].sort((a, b) => (key(a) < key(b) ? -1 : 1));
    return this.write(
      'tree',
      join(...entries.flatMap(([name, entry]) => [bytesOf(`${entry.mode} ${name}\0`), unhex(entry.sha)]))
    );
  }
}

const commitBytes = ({ tree, parents, author, committer, message }: Omit<Commit, 'sha'>): Uint8Array =>
  bytesOf(
    `tree ${tree}\n${parents.map((p) => `parent ${p}\n`).join('')}author ${person(author)}\ncommitter ${person(committer)}\n\n${message.endsWith('\n') ? message : `${message}\n`}`
  );
function parseCommit(sha: string, data: Uint8Array): Commit {
  const text = textOf(data);
  const split = text.indexOf('\n\n');
  const headers = text.slice(0, split).split('\n');
  const value = (key: string): string =>
    headers.find((h) => h.startsWith(`${key} `))?.slice(key.length + 1) ?? '';
  return {
    sha,
    tree: value('tree'),
    parents: headers.filter((h) => h.startsWith('parent ')).map((h) => h.slice(7)),
    author: parsePerson(value('author')),
    committer: parsePerson(value('committer')),
    message: text.slice(split + 2)
  };
}
export function parseTree(data: Uint8Array): Map<string, TreeEntry> {
  const out = new Map<string, TreeEntry>();
  for (let at = 0; at < data.length;) {
    const space = data.indexOf(32, at);
    const end = data.indexOf(0, space);
    out.set(textOf(data.subarray(space + 1, end)), {
      mode: textOf(data.subarray(at, space)),
      sha: hex(data.subarray(end + 1, end + 21))
    });
    at = end + 21;
  }
  return out;
}

/** .git/index, version 2. */
export function parseIndex(data: Uint8Array): IndexEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: IndexEntry[] = [];
  let at = 12;
  for (let i = view.getUint32(8); i > 0; i--) {
    const flags = view.getUint16(at + 60);
    const end = data.indexOf(0, at + 62);
    out.push({
      path: textOf(data.subarray(at + 62, end)),
      mtime: view.getUint32(at + 8) * 1000 + Math.round(view.getUint32(at + 12) / 1e6),
      mode: view.getUint32(at + 24).toString(8),
      size: view.getUint32(at + 36),
      sha: hex(data.subarray(at + 40, at + 60)),
      stage: (flags >> 12) & 3
    });
    at += Math.ceil((end - at + 1) / 8) * 8;
  }
  return out;
}
export async function serializeIndex(entries: IndexEntry[]): Promise<Uint8Array> {
  const sorted = [...entries].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : a.stage - b.stage
  );
  const parts = sorted.map((entry) => {
    const name = bytesOf(entry.path);
    const out = new Uint8Array(Math.ceil((62 + name.length + 1) / 8) * 8);
    const view = new DataView(out.buffer);
    for (const base of [0, 8]) {
      view.setUint32(base, Math.floor(entry.mtime / 1000));
      view.setUint32(base + 4, (entry.mtime % 1000) * 1e6);
    }
    view.setUint32(24, parseInt(entry.mode, 8));
    view.setUint32(36, entry.size);
    out.set(unhex(entry.sha), 40);
    view.setUint16(60, (entry.stage << 12) | Math.min(0xfff, name.length));
    out.set(name, 62);
    return out;
  });
  const head = new Uint8Array(12);
  head.set(bytesOf('DIRC'));
  new DataView(head.buffer).setUint32(4, 2);
  new DataView(head.buffer).setUint32(8, sorted.length);
  const body = join(head, ...parts);
  return join(body, await sha1(body));
}
