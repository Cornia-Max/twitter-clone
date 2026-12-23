import { dirname } from '@/kernel/vfs';
import { globToRegex } from '../lang/glob';
import {
  bytesOf,
  hashObject,
  machineFiles,
  ObjectStore,
  parseIndex,
  serializeIndex,
  textOf
} from './objects';
import type { Fs, Stat } from '../host/fs';
import type { Commit, Files, IndexEntry, TreeEntry } from './objects';
import type { Proc } from '../host/proc';

export type Config = Record<string, Record<string, string>>;
/** ini as git writes it: section names keep their subsection, `remote.origin`. */
export function parseConfig(text: string): Config {
  const out: Config = {};
  let section: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const head = /^\[(\w[\w.-]*)(?:\s+"(.*)")?\]$/.exec(line);
    if (head)
      section = out[head[2] === undefined ? head[1].toLowerCase() : `${head[1].toLowerCase()}.${head[2]}`] ??=
        {};
    else if (line && !/^[#;]/.test(line)) {
      const at = line.indexOf('=');
      section[(at < 0 ? line : line.slice(0, at)).trim().toLowerCase()] =
        at < 0
          ? 'true'
          : line
              .slice(at + 1)
              .trim()
              .replace(/^"(.*)"$/, '$1');
    }
  }
  return out;
}
export const printConfig = (config: Config): string =>
  Object.entries(config)
    .filter(([, values]) => Object.keys(values).length)
    .map(([name, values]) => {
      const dot = name.indexOf('.');
      return `[${dot < 0 ? name : `${name.slice(0, dot)} "${name.slice(dot + 1)}"`}]\n${Object.entries(values)
        .map(([k, v]) => `\t${k} = ${v}\n`)
        .join('')}`;
    })
    .join('');

interface Rule {
  test: RegExp;
  negated: boolean;
  onlyDirs: boolean;
}
/** Rules of one .gitignore, for paths relative to the top of the repo. */
export function ignoreRules(text: string, base: string): Rule[] {
  return text
    .split('\n')
    .map((l) => l.replace(/(?<!\\)\s+$/, ''))
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const negated = l.startsWith('!');
      let body = negated ? l.slice(1) : l.replace(/^\\/, '');
      const onlyDirs = body.endsWith('/');
      if (onlyDirs) body = body.slice(0, -1);
      const anchored = body.includes('/');
      body = body.replace(/^\//, '');
      const source = body
        .split('/')
        .map((part) => (part === '**' ? '**' : globToRegex(part).source.replace(/^\^|\$$/g, '')))
        .join('/')
        .replace(/\*\*\//g, '(?:.*/)?')
        .replace(/\/\*\*$/, '/.*')
        .replace(/^\*\*$/, '.*');
      const prefix = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return { test: new RegExp(`^${prefix}${anchored ? '' : '(?:.*/)?'}${source}$`), negated, onlyDirs };
    });
}
const ignored = (rules: Rule[], path: string, dir: boolean): boolean => {
  let result = false;
  for (const rule of rules) if ((!rule.onlyDirs || dir) && rule.test.test(path)) result = !rule.negated;
  return result;
};

export interface Head {
  /** null when detached. */
  branch: string | null;
  /** null before the first commit. */
  sha: string | null;
}
export type Letter = 'A' | 'M' | 'D' | 'U';
export interface Status {
  staged: Map<string, Letter>;
  unstaged: Map<string, Letter>;
  untracked: string[];
  conflicts: string[];
  ignored: string[];
}

/** A repository without a work tree: refs, config and objects. */
export class Refs {
  readonly objects: ObjectStore;
  constructor(
    readonly files: Files,
    readonly dir: string
  ) {
    this.objects = new ObjectStore(files, dir);
    this.objects.promised = async (sha) => (await import('./github')).promisedTree(this, sha);
  }
  async text(name: string): Promise<string | null> {
    const data = await this.files.read(`${this.dir}/${name}`);
    return data && textOf(data);
  }
  put = (name: string, text: string): Promise<void> => this.files.write(`${this.dir}/${name}`, text);
  remove = (name: string): Promise<void> => this.files.rm(`${this.dir}/${name}`);

  async config(): Promise<Config> {
    return parseConfig((await this.text('config')) ?? '');
  }
  async configure(change: (config: Config) => void): Promise<void> {
    const config = await this.config();
    change(config);
    await this.put('config', printConfig(config));
  }
  async ref(name: string): Promise<string | null> {
    return (await this.text(name))?.trim() || null;
  }
  setRef = (name: string, sha: string): Promise<void> => this.put(name, `${sha}\n`);
  async refs(prefix: string): Promise<{ name: string; sha: string }[]> {
    const out: { name: string; sha: string }[] = [];
    const walk = async (path: string): Promise<void> => {
      for (const name of (await this.files.names(`${this.dir}/${prefix}${path}`)).sort()) {
        const full = path ? `${path}/${name}` : name;
        const text = await this.text(`${prefix}${full}`);
        if (text === null || (await this.files.names(`${this.dir}/${prefix}${full}`)).length)
          await walk(full);
        else if (/^[0-9a-f]{40}\s*$/.test(text)) out.push({ name: full, sha: text.trim() });
      }
    };
    await walk('');
    return out;
  }
  branches = (): Promise<{ name: string; sha: string }[]> => this.refs('refs/heads/');
  /** Which branch each remote names as its main one: origin/HEAD -> origin/main. */
  async remoteHeads(): Promise<{ name: string; to: string; sha: string }[]> {
    const out: { name: string; to: string; sha: string }[] = [];
    for (const remote of (await this.files.names(`${this.dir}/refs/remotes/`)).sort()) {
      const text = (await this.text(`refs/remotes/${remote}/HEAD`))?.trim() ?? '';
      const to = /^ref: refs\/remotes\/(.+)$/.exec(text)?.[1];
      const sha = to ? await this.ref(`refs/remotes/${to}`) : null;
      if (to && sha) out.push({ name: `${remote}/HEAD`, to, sha });
    }
    return out;
  }

  async head(): Promise<Head> {
    const text = (await this.text('HEAD'))?.trim() ?? '';
    if (!text.startsWith('ref: ')) return { branch: null, sha: text || null };
    const name = text.slice(5);
    return { branch: name.replace('refs/heads/', ''), sha: await this.ref(name) };
  }
  async tree(sha: string | null): Promise<Map<string, TreeEntry>> {
    return this.objects.flatten(sha ? (await this.objects.commit(sha)).tree : null);
  }
  /** Commits reachable from the given ones, newest first. */
  async history(from: string[], limit = Infinity, stop = new Set<string>()): Promise<Commit[]> {
    const seen = new Set<string>(stop);
    const open: Commit[] = [];
    const add = async (sha: string): Promise<void> => {
      if (seen.has(sha) || !(await this.objects.has(sha))) return;
      seen.add(sha);
      open.push(await this.objects.commit(sha));
    };
    for (const sha of from) await add(sha);
    const found: Commit[] = [];
    while (open.length && found.length < limit) {
      // The newest one, and of several made in the same second the one that was found first.
      let newest = 0;
      for (let i = 1; i < open.length; i++) if (open[i].committer.at > open[newest].committer.at) newest = i;
      const [next] = open.splice(newest, 1);
      found.push(next);
      for (const parent of next.parents) await add(parent);
    }
    // Children come before their parents, also when clocks say otherwise.
    const all = new Map(found.map((c) => [c.sha, c]));
    const children = new Map<string, number>();
    for (const c of found)
      for (const parent of c.parents) children.set(parent, (children.get(parent) ?? 0) + 1);
    const ready = found.filter((c) => !children.get(c.sha)).reverse();
    const out: Commit[] = [];
    while (ready.length) {
      let at = ready.length - 1;
      for (let i = at - 1; i >= 0; i--) if (ready[i].committer.at > ready[at].committer.at) at = i;
      const [next] = ready.splice(at, 1);
      out.push(next);
      for (const sha of [...next.parents].reverse()) {
        const parent = all.get(sha);
        const left = (children.get(sha) ?? 0) - 1;
        children.set(sha, left);
        if (parent && !left) ready.push(parent);
      }
    }
    return out;
  }
  async ancestors(sha: string): Promise<Set<string>> {
    return new Set((await this.history([sha])).map((c) => c.sha));
  }
  async mergeBase(a: string, b: string): Promise<string | null> {
    const mine = await this.ancestors(a);
    return (await this.history([b])).find((c) => mine.has(c.sha))?.sha ?? null;
  }
}

export class Repo extends Refs {
  constructor(
    readonly fs: Fs,
    /** Top of the work tree. */
    readonly root: string,
    /** Where the repository itself is, when not there: --git-dir. */
    dir = `${root === '/' ? '' : root}/.git`
  ) {
    super(machineFiles(fs), dir);
  }
  /** The repository a command is about: the one it was told, or the one it stands in. */
  static async of(p: Proc): Promise<Repo | null> {
    const { GIT_DIR: dir, GIT_WORK_TREE: tree } = p.env;
    if (dir) {
      const path = p.path(dir).replace(/\/$/, '');
      return (await p.fs.exists(`${path}/HEAD`)) ? new Repo(p.fs, tree ? p.path(tree) : p.cwd, path) : null;
    }
    const found = await Repo.find(p.fs, p.cwd);
    return found && tree ? new Repo(p.fs, p.path(tree), found.dir) : found;
  }
  static async find(fs: Fs, cwd: string): Promise<Repo | null> {
    for (let at = cwd; ; at = dirname(at)) {
      if (await fs.exists(`${at === '/' ? '' : at}/.git/HEAD`)) return new Repo(fs, at);
      if (at === '/') return null;
    }
  }
  static async create(fs: Fs, root: string, branch = 'main', dir?: string): Promise<Repo> {
    const repo = new Repo(fs, root, dir);
    for (const dir of ['objects/info', 'objects/pack', 'refs/heads', 'refs/tags', 'info', 'hooks'])
      await fs.mkdir(`${repo.dir}/${dir}`, { parents: true });
    await repo.put('HEAD', `ref: refs/heads/${branch}\n`);
    await repo.put(
      'config',
      '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n\tbare = false\n\tlogallrefupdates = true\n'
    );
    await repo.put(
      'description',
      "Unnamed repository; edit this file 'description' to name the repository.\n"
    );
    await repo.put(
      'info/exclude',
      "# git ls-files --others --exclude-from=.git/info/exclude\n# Lines that start with '#' are comments.\n"
    );
    return repo;
  }
  full = (path: string): string => `${this.root === '/' ? '' : this.root}/${path}`;

  async index(): Promise<IndexEntry[]> {
    const data = await this.files.read(`${this.dir}/index`);
    return data?.length ? parseIndex(data) : [];
  }
  async setIndex(entries: IndexEntry[]): Promise<void> {
    const file = `${this.dir}/index`;
    await this.files.write(file, await serializeIndex(entries));
    // A file saved in the same moment as the index can change again without a newer time: it is read next time.
    const at = (await this.fs.stat(file))?.mtime ?? 0;
    if (entries.some((e) => e.mtime >= at))
      await this.files.write(
        file,
        await serializeIndex(entries.map((e) => (e.mtime >= at ? { ...e, mtime: 0 } : e)))
      );
  }

  /** Files of the work tree that are not ignored. Tracked ones are listed even when a rule matches them. */
  async workFiles(tracked: Set<string>): Promise<{ files: Map<string, Stat>; ignored: string[] }> {
    const files = new Map<string, Stat>();
    const skipped: string[] = [];
    const dirs = new Set<string>();
    for (const path of tracked)
      for (let d = path; d.includes('/');) dirs.add((d = d.slice(0, d.lastIndexOf('/'))));
    const walk = async (dir: string, rules: Rule[]): Promise<void> => {
      const own = await this.files.read(this.full(`${dir}.gitignore`));
      const all = own ? [...rules, ...ignoreRules(textOf(own), dir)] : rules;
      for (const stat of await this.fs.list(this.full(dir).replace(/\/$/, '') || '/')) {
        if (stat.name === '.git') continue;
        const path = dir + stat.name;
        const isDir = stat.type === 'dir';
        if (ignored(all, path, isDir) && !tracked.has(path) && !dirs.has(path))
          skipped.push(isDir ? `${path}/` : path);
        else if (isDir) await walk(`${path}/`, all);
        else if (stat.type === 'file' || stat.type === 'link') files.set(path, stat);
      }
    };
    await walk('', ignoreRules((await this.text('info/exclude')) ?? '', ''));
    return { files, ignored: skipped };
  }
  async contentOf(stat: Stat): Promise<{ data: Uint8Array; mode: string }> {
    if (stat.link !== undefined) return { data: bytesOf(stat.link), mode: '120000' };
    return { data: await this.fs.read(stat.path), mode: stat.mode & 0o111 ? '100755' : '100644' };
  }
  /** Same as in the index? Unchanged size and time are trusted, like git does. */
  /** Nothing about the file says that it changed since the index was written: it need not be read. */
  untouched(entry: IndexEntry, stat: Stat): boolean {
    const mode = stat.link !== undefined ? '120000' : stat.mode & 0o111 ? '100755' : '100644';
    return entry.size === stat.stored && entry.mtime === stat.mtime && entry.mode === mode;
  }
  private async differs(entry: IndexEntry, stat: Stat): Promise<boolean> {
    if (this.untouched(entry, stat)) return false;
    const { data, mode } = await this.contentOf(stat);
    return mode !== entry.mode || (await hashObject('blob', data)).sha !== entry.sha;
  }

  async status(): Promise<Status> {
    const index = await this.index();
    const { sha } = await this.head();
    const before = await this.tree(sha);
    const { files, ignored: skipped } = await this.workFiles(new Set(index.map((e) => e.path)));
    const staged = new Map<string, Letter>();
    const unstaged = new Map<string, Letter>();
    const conflicts = [...new Set(index.filter((e) => e.stage).map((e) => e.path))];
    const clean = new Map(index.filter((e) => !e.stage).map((e) => [e.path, e]));
    for (const [path, entry] of clean) {
      const old = before.get(path);
      if (!old) staged.set(path, 'A');
      else if (old.sha !== entry.sha || old.mode !== entry.mode) staged.set(path, 'M');
      const stat = files.get(path);
      if (!stat) unstaged.set(path, 'D');
      else if (await this.differs(entry, stat)) unstaged.set(path, 'M');
    }
    for (const path of before.keys())
      if (!clean.has(path) && !conflicts.includes(path)) staged.set(path, 'D');
    const known = new Set([...clean.keys(), ...conflicts]);
    return {
      staged,
      unstaged,
      conflicts,
      untracked: [...files.keys()].filter((p) => !known.has(p)),
      ignored: skipped
    };
  }

  async entryFor(path: string, stat: Stat): Promise<IndexEntry> {
    const { data, mode } = await this.contentOf(stat);
    return {
      path,
      mode,
      sha: await this.objects.write('blob', data),
      size: stat.stored,
      mtime: stat.mtime,
      stage: 0
    };
  }

  /** Puts one version of a file in the work tree. */
  async checkoutFile(path: string, entry: TreeEntry): Promise<IndexEntry> {
    const { data } = await this.objects.read(entry.sha);
    const full = this.full(path);
    if (entry.mode === '120000') {
      if (await this.fs.stat(full, { follow: false })) await this.fs.rm(full);
      await this.fs.mkdir(dirname(full), { parents: true });
      await this.fs.symlink(textOf(data), full);
    } else {
      await this.fs.save(full, data);
      if (entry.mode === '100755') await this.fs.chmod(full, 0o755);
    }
    const stat = await this.fs.stat(full, { follow: false });
    return { path, ...entry, size: stat?.stored ?? data.length, mtime: stat?.mtime ?? 0, stage: 0 };
  }
  async removeFile(path: string): Promise<void> {
    await this.files.rm(this.full(path));
    // Directories that became empty go too.
    for (
      let dir = dirname(this.full(path));
      dir !== this.root && dir.length > this.root.length;
      dir = dirname(dir)
    ) {
      if (!(await this.fs.isDir(dir)) || (await this.fs.list(dir)).length) return;
      await this.files.rm(dir);
    }
  }
  /** Makes work tree and index equal to a commit. Files that differ from both sides are reported instead of overwritten. */
  async switchTo(sha: string | null, force = false): Promise<{ blocked: string[]; untracked: string[] }> {
    const target = await this.tree(sha);
    const index = await this.index();
    const current = new Map(index.map((e) => [e.path, e]));
    const { files } = await this.workFiles(new Set(current.keys()));
    if (!force) {
      const blocked: string[] = [];
      const untracked: string[] = [];
      const { staged, unstaged } = await this.status();
      for (const path of new Set([...current.keys(), ...target.keys()])) {
        const now = current.get(path);
        const next = target.get(path);
        if (now?.sha === next?.sha) continue;
        if (!now) {
          const stat = files.get(path);
          if (stat && (await hashObject('blob', (await this.contentOf(stat)).data)).sha !== next?.sha)
            untracked.push(path);
        } else if (staged.has(path) || (unstaged.has(path) && (next || unstaged.get(path) !== 'D')))
          blocked.push(path);
      }
      if (blocked.length || untracked.length) return { blocked: blocked.sort(), untracked: untracked.sort() };
    }
    const next: IndexEntry[] = [];
    for (const [path, entry] of target) {
      const now = current.get(path);
      const stat = files.get(path);
      const same = now && !now.stage && now.sha === entry.sha && now.mode === entry.mode;
      if (same && !force) next.push(now);
      else if (same && stat && !(await this.differs(now, stat))) next.push(now);
      else next.push(await this.checkoutFile(path, entry));
    }
    for (const path of current.keys()) if (!target.has(path)) await this.removeFile(path);
    await this.setIndex(next);
    return { blocked: [], untracked: [] };
  }

  /** A commit from a name: HEAD~2, a branch, a tag, origin/main or (part of) a hash. */
  async resolve(text: string): Promise<string | null> {
    const peel = /^(.*)\^\{(\w*)\}$/.exec(text);
    if (peel) {
      const sha = await this.resolve(peel[1]);
      return sha && peel[2] === 'tree' ? (await this.objects.commit(sha)).tree : sha;
    }
    const match = /^(.*?)((?:[~^]\d*)*)$/.exec(text);
    if (!match) return null;
    const [, name, steps] = match;
    let sha: string | null = null;
    if (!name || name === 'HEAD' || name === '@') ({ sha } = await this.head());
    else if (/^stash(@\{\d+\})?$/.test(name))
      sha = (await this.stashes())[Number(/\d+/.exec(name)?.[0] ?? 0)]?.sha ?? null;
    else {
      if (!/\.\.|^\/|[ :?*[\\]/.test(name))
        for (const prefix of ['', 'refs/', 'refs/heads/', 'refs/tags/', 'refs/remotes/']) {
          if (!prefix && !/^[A-Z_]+$|^refs\//.test(name)) continue;
          const text = await this.ref(prefix + name);
          if (text && /^[0-9a-f]{40}$/.test(text)) {
            sha = text;
            break;
          }
        }
      if (!sha && /^[0-9a-f]{4,40}$/.test(name)) {
        const found = (await this.files.names(`${this.dir}/objects/${name.slice(0, 2)}`)).filter((n) =>
          n.startsWith(name.slice(2))
        );
        if (found.length === 1) sha = name.slice(0, 2) + found[0];
      }
    }
    if (sha) sha = await this.objects.peeled(sha);
    for (const [, kind, count] of steps.matchAll(/([~^])(\d*)/g)) {
      if (!sha) return null;
      const n = count === '' ? 1 : Number(count);
      if (kind === '^') sha = n ? ((await this.objects.commit(sha)).parents[n - 1] ?? null) : sha;
      else for (let i = 0; i < n && sha; i++) [sha = null] = (await this.objects.commit(sha)).parents;
    }
    return sha;
  }
  /** Moves the current branch (or a detached HEAD) and notes it in the reflog. */
  async advance(sha: string, note: string, who: string): Promise<void> {
    const { branch, sha: old } = await this.head();
    await this.log(branch ? `refs/heads/${branch}` : null, old, sha, note, who);
    await this.put(branch ? `refs/heads/${branch}` : 'HEAD', `${sha}\n`);
  }
  async log(ref: string | null, from: string | null, to: string, note: string, who: string): Promise<void> {
    const line = `${from ?? '0'.repeat(40)} ${to} ${who}\t${note}\n`;
    for (const name of ['HEAD', ref])
      if (name) await this.put(`logs/${name}`, `${(await this.text(`logs/${name}`)) ?? ''}${line}`);
  }
  async stashes(): Promise<{ sha: string; message: string }[]> {
    return ((await this.text('logs/refs/stash')) ?? '')
      .split('\n')
      .filter(Boolean)
      .map((l) => ({ sha: l.split(' ')[1], message: l.slice(l.indexOf('\t') + 1) }))
      .reverse();
  }
}

/** For tab completion. */
export async function branchNames(fs: Fs, cwd: string): Promise<string[]> {
  const repo = await Repo.find(fs, cwd);
  return repo ? (await repo.branches()).map((b) => b.name) : [];
}
/** The commit a deployment is made from. */
export async function headOf(
  fs: Fs,
  cwd: string
): Promise<{ sha: string; branch: string; message: string } | null> {
  const repo = await Repo.find(fs, cwd);
  const head = await repo?.head();
  if (!repo || !head?.sha) return null;
  return {
    sha: head.sha,
    branch: head.branch ?? 'HEAD',
    message: (await repo.objects.commit(head.sha)).message
  };
}
