import { unzlibSync, zlibSync } from 'fflate';
import { vfs } from '@/kernel/vfs';

/*
 * Git's own file format under /.git of a volume: zlib objects, loose refs, HEAD. The shell's `git` reads and writes the
 * same files, so a repository made on the website can be cloned and one that was pushed shows up there.
 */

export type ObjectType = 'blob' | 'tree' | 'commit' | 'tag';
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
/** Path to entry, files only. */
export type Files = Map<string, TreeEntry>;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export const bytesOf = (text: string): Uint8Array => encoder.encode(text);
export const textOf = (data: Uint8Array): string => decoder.decode(data);
const hex = (data: Uint8Array): string => Array.from(data, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string): Uint8Array => Uint8Array.from(text.match(/../g) ?? [], (h) => parseInt(h, 16));

function join(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function pack(type: ObjectType, data: Uint8Array): Promise<{ sha: string; raw: Uint8Array }> {
  const raw = join(bytesOf(`${type} ${data.length}\0`), data);
  return { sha: hex(new Uint8Array(await crypto.subtle.digest('SHA-1', new Uint8Array(raw)))), raw };
}
export const blobSha = async (data: Uint8Array): Promise<string> => (await pack('blob', data)).sha;

/** A NUL near the start, as git tells binary files from text. */
export const isBinary = (data: Uint8Array): boolean => data.subarray(0, 8000).includes(0);

const personLine = ({ name, email, at, zone }: Person): string => `${name} <${email}> ${at} ${zone}`;
function parsePerson(text: string): Person {
  const [, name = '', email = '', at = '0', zone = '+0000'] =
    /^(.*?) ?<(.*?)> (\d+) ([+-]\d{4})$/.exec(text) ?? [];
  return { name, email, at: Number(at), zone };
}

export function parseTree(data: Uint8Array): Files {
  const out: Files = new Map();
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

function parseCommit(sha: string, data: Uint8Array): Commit {
  const text = textOf(data);
  const split = text.indexOf('\n\n');
  const headers = text.slice(0, split).split('\n');
  const value = (key: string): string =>
    headers.find((line) => line.startsWith(`${key} `))?.slice(key.length + 1) ?? '';
  return {
    sha,
    tree: value('tree'),
    parents: headers.filter((line) => line.startsWith('parent ')).map((line) => line.slice(7)),
    author: parsePerson(value('author')),
    committer: parsePerson(value('committer')),
    message: text.slice(split + 2)
  };
}

interface Known {
  type: ObjectType;
  data: Uint8Array;
}

/** One repository in a volume. Objects never change, so what was read once is kept. */
export class GitStore {
  private readonly objects = new Map<string, Known>();
  private readonly trees = new Map<string, Files>();
  constructor(
    readonly volume: string,
    /** Where the repository is on that disk. */
    readonly dir = '/.git'
  ) {}

  private at = (sha: string): string => `${this.dir}/objects/${sha.slice(0, 2)}/${sha.slice(2)}`;
  has = async (sha: string): Promise<boolean> =>
    this.objects.has(sha) || vfs.exists(this.volume, this.at(sha));

  async read(sha: string): Promise<Known> {
    const known = this.objects.get(sha);
    if (known) return known;
    const raw = unzlibSync(await vfs.read(this.volume, this.at(sha)));
    const end = raw.indexOf(0);
    const object: Known = {
      type: textOf(raw.subarray(0, end)).split(' ')[0] as ObjectType,
      data: raw.slice(end + 1)
    };
    this.keep(sha, object);
    return object;
  }
  private keep(sha: string, object: Known): void {
    if (object.data.length > 200_000) return;
    if (this.objects.size > 4000) this.objects.clear();
    this.objects.set(sha, object);
  }
  async write(type: ObjectType, data: Uint8Array): Promise<string> {
    const { sha, raw } = await pack(type, data);
    if (!(await this.has(sha))) await vfs.write(this.volume, this.at(sha), zlibSync(raw, { level: 6 }));
    this.keep(sha, { type, data });
    return sha;
  }
  blob = async (sha: string): Promise<Uint8Array> => (await this.read(sha)).data;

  async commit(sha: string): Promise<Commit> {
    const { type, data } = await this.read(sha);
    if (type !== 'commit') throw new Error(`${sha} is not a commit`);
    return parseCommit(sha, data);
  }
  writeCommit({ tree, parents, author, committer, message }: Omit<Commit, 'sha'>): Promise<string> {
    const head = `tree ${tree}\n${parents.map((p) => `parent ${p}\n`).join('')}author ${personLine(author)}\ncommitter ${personLine(committer)}\n\n`;
    return this.write('commit', bytesOf(head + (message.endsWith('\n') ? message : `${message}\n`)));
  }

  /** All files below a tree. Do not change the result: it is shared. */
  async files(tree: string): Promise<Files> {
    const known = this.trees.get(tree);
    if (known) return known;
    const out: Files = new Map();
    const walk = async (sha: string, prefix: string): Promise<void> => {
      for (const [name, entry] of parseTree((await this.read(sha)).data))
        if (entry.mode === '40000') await walk(entry.sha, `${prefix}${name}/`);
        else out.set(prefix + name, entry);
    };
    await walk(tree, '');
    if (this.trees.size > 60) this.trees.clear();
    this.trees.set(tree, out);
    return out;
  }
  filesOf = async (commit: string | null): Promise<Files> =>
    commit ? this.files((await this.commit(commit)).tree) : new Map();

  async writeTree(files: Files): Promise<string> {
    const here: Files = new Map();
    const below = new Map<string, Files>();
    for (const [path, entry] of files) {
      const slash = path.indexOf('/');
      if (slash < 0) {
        here.set(path, entry);
        continue;
      }
      const name = path.slice(0, slash);
      const inner = below.get(name) ?? new Map<string, TreeEntry>();
      inner.set(path.slice(slash + 1), entry);
      below.set(name, inner);
    }
    for (const [name, inner] of below) here.set(name, { mode: '40000', sha: await this.writeTree(inner) });
    // Git sorts directories as if their name ended with a slash.
    const key = ([name, { mode }]: [string, TreeEntry]): string => (mode === '40000' ? `${name}/` : name);
    const sorted = [...here].sort((a, b) => (key(a) < key(b) ? -1 : 1));
    return this.write(
      'tree',
      join(...sorted.flatMap(([name, { mode, sha }]) => [bytesOf(`${mode} ${name}\0`), unhex(sha)]))
    );
  }

  /* ------------------------------------------------------ refs ------------------------------------------------------ */

  async ref(name: string): Promise<string | null> {
    const text = await vfs.readText(this.volume, `${this.dir}/${name}`).catch(() => '');
    return /^[0-9a-f]{40}\s*$/.test(text) ? text.trim() : null;
  }
  setRef = (name: string, sha: string): Promise<void> =>
    vfs.write(this.volume, `${this.dir}/${name}`, `${sha}\n`);
  removeRef = (name: string): Promise<void> =>
    vfs.rm(this.volume, `${this.dir}/${name}`).catch(() => undefined) as Promise<void>;

  async refs(prefix: string): Promise<{ name: string; sha: string }[]> {
    const root = `${this.dir}/${prefix}`;
    const out: { name: string; sha: string }[] = [];
    for (const { path, type } of await vfs.tree(this.volume, root)) {
      const name = path.slice(root.length);
      const sha = type === 'file' ? await this.ref(prefix + name) : null;
      if (sha) out.push({ name, sha });
    }
    return out;
  }
  branches = (): Promise<{ name: string; sha: string }[]> => this.refs('refs/heads/');
  /** Every tag with the commit it stands on. */
  tags = async (): Promise<{ name: string; sha: string }[]> =>
    Promise.all(
      (await this.refs('refs/tags/')).map(async ({ name, sha }) => ({ name, sha: await this.peel(sha) }))
    );

  /** A branch, a tag or (the start of) a hash. */
  async resolve(name: string): Promise<string | null> {
    for (const prefix of ['refs/heads/', 'refs/tags/', 'refs/']) {
      const sha = await this.ref(prefix + name);
      if (sha) return this.peel(sha);
    }
    if (!/^[0-9a-f]{4,40}$/.test(name)) return null;
    if (name.length === 40) return (await this.has(name)) ? name : null;
    const found = await vfs.list(this.volume, `${this.dir}/objects/${name.slice(0, 2)}`).catch(() => []);
    const match = found.filter((file) => file.name.startsWith(name.slice(2)));
    return match.length === 1 ? name.slice(0, 2) + match[0].name : null;
  }
  /** An annotated tag points at the commit it was made for. */
  private async peel(sha: string): Promise<string> {
    const { type, data } = await this.read(sha);
    return type === 'tag' ? (/^object (\w+)/.exec(textOf(data))?.[1] ?? sha) : sha;
  }
}

/** Brings a commit with everything it needs from one repository into another. */
export async function bringCommit(from: GitStore, to: GitStore, sha: string): Promise<void> {
  const queue = [sha];
  const seen = new Set<string>();
  // Children first would leave a hole when it breaks off in the middle: everything is read before anything is written.
  const found: { type: ObjectType; data: Uint8Array }[] = [];
  while (queue.length) {
    const next = queue.pop() as string;
    if (seen.has(next) || (await to.has(next))) continue;
    seen.add(next);
    const object = await from.read(next);
    found.push(object);
    if (object.type === 'commit') {
      const { tree, parents } = parseCommit(next, object.data);
      queue.push(tree, ...parents);
    } else if (object.type === 'tree')
      queue.push(...[...parseTree(object.data).values()].map((entry) => entry.sha));
  }
  for (const { type, data } of found.reverse()) await to.write(type, data);
}

const stores = new Map<string, GitStore>();
export function gitStore(volume: string): GitStore {
  let store = stores.get(volume);
  if (!store) stores.set(volume, (store = new GitStore(volume)));
  return store;
}
/** After a volume was deleted: a new repository of the same name must not see old objects. */
export const forgetStore = (volume: string): void => void stores.delete(volume);
