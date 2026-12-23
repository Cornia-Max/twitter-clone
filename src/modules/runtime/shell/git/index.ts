import { clock } from '@/kernel/clock';
import { basename, dirname } from '@/kernel/vfs';
import { Fatal, options } from '../host/proc';
import { strftime } from '../lang/printf';
import { globToRegex } from '../lang/glob';
import { editScript, splitLines, unified } from '../programs/diff';
import { pager } from '../programs/less';
import { isBinaryContent } from '../programs/util';
import { mergeText } from './merge';
import { bytesOf, hashObject, parseTree, textOf } from './objects';
import { fetchHubPull, isHub } from './huggingface';
import { fetchRemote, listRemote, parseUrl, pushRemote } from './remote';
import { parseConfig, printConfig, Repo } from './repo';
import type { Proc, Program } from '../host/proc';
import type { Commit, IndexEntry, Person, TreeEntry } from './objects';
import type { Status } from './repo';

type Command = (p: Proc, args: string[], repo: Repo) => Promise<number | void>;
const fail = (message: string, status = 128): never => {
  throw new Fatal(message, status, false);
};
const short = (sha: string): string => sha.slice(0, 7);
const paint = (p: Proc, code: string, text: string): string =>
  p.isTty ? `\x1b[${code}m${text}\x1b[m` : text;
const subject = (message: string): string => message.split('\n')[0];
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ------------------------------------------------------ settings --------------------------------------------------- */

const globalPath = (p: Proc): string => `${p.env.HOME || p.host.home}/.gitconfig`;
/** Settings of this one command: git -c name=value */
const given = (p: Proc): Record<string, string> =>
  JSON.parse(p.env.GIT_CONFIG_PARAMETERS || '{}') as Record<string, string>;
const globalConfig = async (p: Proc): Promise<ReturnType<typeof parseConfig>> =>
  parseConfig(await p.fs.readText(globalPath(p)).catch(() => ''));
async function setting(p: Proc, repo: Repo | null, name: string): Promise<string | undefined> {
  const at = name.lastIndexOf('.');
  const first = name.indexOf('.');
  const section =
    first === at
      ? name.slice(0, at).toLowerCase()
      : `${name.slice(0, first).toLowerCase()}${name.slice(first, at)}`;
  const key = name.slice(at + 1).toLowerCase();
  const mine = given(p)[`${section}.${key}`];
  if (mine !== undefined) return mine;
  return (await repo?.config())?.[section]?.[key] ?? (await globalConfig(p))[section]?.[key];
}
async function identity(p: Proc, repo: Repo, role: 'AUTHOR' | 'COMMITTER'): Promise<Person> {
  const name = p.env[`GIT_${role}_NAME`] ?? (await setting(p, repo, 'user.name'));
  const email = p.env[`GIT_${role}_EMAIL`] ?? (await setting(p, repo, 'user.email'));
  if (!name || !email)
    fail(
      `${role === 'AUTHOR' ? 'Author' : 'Committer'} identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n  git config --global user.email "you@example.com"\n  git config --global user.name "Your Name"\n\nto set your account's default identity.\nOmit --global to set the identity only in this repository.\n\nfatal: unable to auto-detect email address (got '${p.host.user}@${p.host.name}.(none)')`
    );
  return {
    name: name as string,
    email: email as string,
    at: Math.floor(clock.now() / 1000),
    zone: strftime('%z', new Date(clock.now()), p.host.zone)
  };
}
const signature = (who: Person): string => `${who.name} <${who.email}> ${who.at} ${who.zone}`;
/** For the reflog, which must not stop anything when there is no identity. */
const committer = (p: Proc, repo: Repo): Promise<string> =>
  identity(p, repo, 'COMMITTER').then(
    signature,
    () => `${p.host.user} <${p.host.user}@${p.host.name}> ${Math.floor(clock.now() / 1000)} +0000`
  );

const date = (p: Proc, who: Person, format = 'default'): string => {
  const at = new Date(who.at * 1000);
  const ago = Math.max(0, clock.now() / 1000 - who.at);
  if (format === 'relative') {
    for (const [unit, size] of [
      ['year', 31_536_000],
      ['month', 2_592_000],
      ['week', 604_800],
      ['day', 86_400],
      ['hour', 3600],
      ['minute', 60]
    ] as const)
      if (ago >= size * (unit === 'minute' ? 1.5 : 1)) return `${plural(Math.floor(ago / size), unit)} ago`;
    return `${plural(Math.floor(ago), 'second')} ago`;
  }
  const zone = /^[+-]0000$/.test(who.zone) ? { offsetMinutes: 0, name: 'UTC' } : p.host.zone;
  if (format === 'iso') return strftime('%Y-%m-%d %H:%M:%S %z', at, zone);
  if (format === 'short') return strftime('%Y-%m-%d', at, zone);
  if (format === 'unix') return String(who.at);
  return strftime('%a %b %-d %H:%M:%S %Y ', at, zone) + strftime('%z', at, zone);
};

/* -------------------------------------------------------- paths ---------------------------------------------------- */

/** Path below the top of the repo, as the index names it. */
function inRepo(p: Proc, repo: Repo, name: string): string {
  const full = p.path(name).replace(/\/$/, '') || '/';
  const root = repo.root === '/' ? '' : repo.root;
  if (full === repo.root) return '';
  if (!full.startsWith(`${root}/`)) fail(`fatal: ${name}: '${name}' is outside repository at '${repo.root}'`);
  return full.slice(root.length + 1);
}
function matcher(p: Proc, repo: Repo, specs: string[]): (path: string) => boolean {
  if (!specs.length) return () => true;
  const tests = specs.map((spec) => {
    const path = inRepo(p, repo, spec);
    const glob = /[*?[]/.test(path) ? globToRegex(path) : null;
    return (file: string): boolean =>
      !path || file === path || file.startsWith(`${path}/`) || !!glob?.test(file);
  });
  return (file) => tests.some((t) => t(file));
}
/** Path as seen from the current directory. */
function shown(p: Proc, repo: Repo, path: string): string {
  const here =
    p.cwd === repo.root || !p.cwd.startsWith(repo.root)
      ? []
      : p.cwd.slice(repo.root === '/' ? 1 : repo.root.length + 1).split('/');
  const parts = path.split('/');
  while (here.length && parts.length > 1 && here[0] === parts[0]) {
    here.shift();
    parts.shift();
  }
  return '../'.repeat(here.length) + parts.join('/');
}
const readName = async (p: Proc, repo: Repo, name: string): Promise<string> =>
  (await repo.resolve(name)) ??
  fail(
    `fatal: ambiguous argument '${name}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`
  );

/* ------------------------------------------------------- output ---------------------------------------------------- */

/** Long output goes through the pager on a terminal, like git does. */
async function page(p: Proc, text: string): Promise<void> {
  if (p.isTty && p.tty && text.split('\n').length > p.tty.rows)
    await pager(p, [{ name: '', text }], { quitIfShort: true });
  else p.out(text);
}

interface Change {
  path: string;
  old: TreeEntry | null;
  now: TreeEntry | null;
  /** Content when it is not in the object store (work tree). */
  data?: Uint8Array;
}
function compare(before: Map<string, TreeEntry>, after: Map<string, TreeEntry>): Change[] {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  return paths
    .map((path) => ({ path, old: before.get(path) ?? null, now: after.get(path) ?? null }))
    .filter((c) => c.old?.sha !== c.now?.sha || c.old?.mode !== c.now?.mode);
}
async function sides(repo: Repo, change: Change): Promise<[Uint8Array, Uint8Array]> {
  const load = async (entry: TreeEntry | null): Promise<Uint8Array> =>
    entry ? (await repo.objects.read(entry.sha)).data : new Uint8Array();
  return [await load(change.old), change.data ?? (await load(change.now))];
}
async function patch(p: Proc, repo: Repo, changes: Change[], context = 3): Promise<string> {
  let out = '';
  const bold = (text: string): string => `${paint(p, '1', text)}\n`;
  for (const change of changes) {
    const { path, old, now } = change;
    const [a, b] = await sides(repo, change);
    out += bold(`diff --git a/${path} b/${path}`);
    if (!old) out += bold(`new file mode ${now?.mode}`);
    else if (!now) out += bold(`deleted file mode ${old.mode}`);
    else if (old.mode !== now.mode) out += bold(`old mode ${old.mode}`) + bold(`new mode ${now.mode}`);
    if (old?.sha === now?.sha) continue;
    out += bold(
      `index ${short(old?.sha ?? '0000000')}..${short(now?.sha ?? '0000000')}${old && now && old.mode === now.mode ? ` ${now.mode}` : ''}`
    );
    if (isBinaryContent(a) || isBinaryContent(b))
      out += `Binary files ${old ? `a/${path}` : '/dev/null'} and ${now ? `b/${path}` : '/dev/null'} differ\n`;
    else if (a.length || b.length)
      out +=
        bold(`--- ${old ? `a/${path}` : '/dev/null'}`) +
        bold(`+++ ${now ? `b/${path}` : '/dev/null'}`) +
        unified(textOf(a), textOf(b), context, p.isTty);
  }
  return out;
}
async function statistics(
  repo: Repo,
  changes: Change[]
): Promise<{ path: string; plus: number; minus: number; binary: boolean; change: Change }[]> {
  return Promise.all(
    changes.map(async (change) => {
      const [a, b] = await sides(repo, change);
      if (isBinaryContent(a) || isBinaryContent(b))
        return { path: change.path, plus: 0, minus: 0, binary: true, change };
      const edits = editScript(splitLines(textOf(a)), splitLines(textOf(b)));
      return {
        path: change.path,
        plus: edits.filter((e) => e.op === '+').length,
        minus: edits.filter((e) => e.op === '-').length,
        binary: false,
        change
      };
    })
  );
}
async function statText(
  p: Proc,
  repo: Repo,
  changes: Change[],
  only: 'all' | 'summary' = 'all'
): Promise<string> {
  const rows = await statistics(repo, changes);
  if (!rows.length) return '';
  const widest = Math.max(...rows.map((r) => r.plus + r.minus));
  const digits = Math.max(...rows.map((r) => (r.binary ? 3 : String(r.plus + r.minus).length)));
  const limit = Math.max(12, Math.min(80, p.cols) - digits - 14);
  const longest = Math.min(limit, Math.max(...rows.map((r) => r.path.length)));
  const room = Math.max(6, Math.min(80, p.cols) - longest - digits - 6);
  const scale = widest > room ? room / widest : 1;
  const lines = rows.map((r) => {
    const name = r.path.length > longest ? `...${r.path.slice(-(longest - 3))}` : r.path.padEnd(longest);
    if (r.binary) return ` ${name} | Bin`;
    const bar = (n: number): number => (n ? Math.max(1, Math.round(n * scale)) : 0);
    return ` ${name} | ${String(r.plus + r.minus).padStart(digits)} ${paint(p, '32', '+'.repeat(bar(r.plus)))}${paint(p, '31', '-'.repeat(bar(r.minus)))}`;
  });
  const [plus, minus] = [rows.reduce((n, r) => n + r.plus, 0), rows.reduce((n, r) => n + r.minus, 0)];
  const total = ` ${rows.length} file${rows.length === 1 ? '' : 's'} changed${plus || !minus ? `, ${plus} insertion${plus === 1 ? '' : 's'}(+)` : ''}${minus || !plus ? `, ${minus} deletion${minus === 1 ? '' : 's'}(-)` : ''}`;
  return `${only === 'all' ? `${lines.join('\n')}\n` : ''}${total}\n`;
}
const modeLines = (changes: Change[]): string =>
  changes
    .map((c) =>
      !c.old
        ? ` create mode ${c.now?.mode} ${c.path}\n`
        : !c.now
          ? ` delete mode ${c.old.mode} ${c.path}\n`
          : ''
    )
    .join('');

async function decorations(repo: Repo): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const add = (sha: string, name: string): void => void out.set(sha, [...(out.get(sha) ?? []), name]);
  const head = await repo.head();
  if (head.sha) add(head.sha, head.branch ? `HEAD -> ${head.branch}` : 'HEAD');
  for (const { name, sha } of await repo.refs('refs/tags/'))
    add((await repo.resolve(`refs/tags/${name}`)) ?? sha, `tag: ${name}`);
  for (const { name, sha } of await repo.refs('refs/remotes/')) add(sha, name);
  for (const { name, sha } of await repo.branches()) if (name !== head.branch) add(sha, name);
  return out;
}
const decorate = (p: Proc, names: string[] | undefined): string => {
  if (!names?.length) return '';
  const color = (name: string): string =>
    name.startsWith('HEAD -> ')
      ? `${paint(p, '1;36', 'HEAD -> ')}${paint(p, '1;32', name.slice(8))}`
      : paint(
          p,
          name.startsWith('tag: ') ? '1;33' : name === 'HEAD' ? '1;36' : name.includes('/') ? '1;31' : '1;32',
          name
        );
  return `${paint(p, '33', ' (')}${names.map(color).join(paint(p, '33', ', '))}${paint(p, '33', ')')}`;
};
function pretty(p: Proc, commit: Commit, format: string, names?: string[]): string {
  const [first, ...rest] = commit.message.trimEnd().split('\n');
  const values: Record<string, string> = {
    H: commit.sha,
    h: short(commit.sha),
    T: commit.tree,
    t: short(commit.tree),
    P: commit.parents.join(' '),
    p: commit.parents.map(short).join(' '),
    an: commit.author.name,
    ae: commit.author.email,
    ad: date(p, commit.author),
    ar: date(p, commit.author, 'relative'),
    at: String(commit.author.at),
    ai: date(p, commit.author, 'iso'),
    as: date(p, commit.author, 'short'),
    cn: commit.committer.name,
    ce: commit.committer.email,
    cd: date(p, commit.committer),
    cr: date(p, commit.committer, 'relative'),
    ct: String(commit.committer.at),
    ci: date(p, commit.committer, 'iso'),
    cs: date(p, commit.committer, 'short'),
    s: first,
    b: rest.join('\n').trimStart(),
    B: commit.message.trimEnd(),
    n: '\n',
    '%': '%',
    d: decorate(p, names),
    D: (names ?? []).join(', ')
  };
  const colors: Record<string, string> = {
    red: '31',
    green: '32',
    yellow: '33',
    blue: '34',
    magenta: '35',
    cyan: '36',
    reset: '',
    bold: '1'
  };
  return format.replace(
    /%C\((?:auto|([^)]*))\)|%C(red|green|yellow|blue|reset)|%([ac][neadrtis]|[HhTtPpsbBnDd%])/g,
    (_, a?: string, b?: string, v?: string) =>
      v
        ? values[v]
        : p.isTty && (a ?? b)
          ? `\x1b[${(a ?? b ?? '')
              .split(' ')
              .map((c) => colors[c] ?? '')
              .filter(Boolean)
              .join(';')}m`
          : ''
  );
}

/* ------------------------------------------------------- commands -------------------------------------------------- */

const init = async (p: Proc, args: string[]): Promise<number | void> => {
  const { opts, rest } = options(
    p,
    'qb:',
    { 'initial-branch:': 'b', quiet: 'q', bare: 'bare' },
    { args, status: 129 }
  );
  const { GIT_DIR, GIT_WORK_TREE } = p.env;
  const root = p.path(rest[0] ?? GIT_WORK_TREE ?? '.').replace(/\/$/, '') || '/';
  const dir = GIT_DIR && !rest[0] ? p.path(GIT_DIR).replace(/\/$/, '') : `${root === '/' ? '' : root}/.git`;
  if (await p.fs.exists(`${dir}/HEAD`)) return p.line(`Reinitialized existing Git repository in ${dir}/`);
  const chosen = typeof opts.b === 'string' ? opts.b : await setting(p, null, 'init.defaultBranch');
  if (!chosen && !opts.q)
    p.err(
      "hint: Using 'master' as the name for the initial branch. This default branch name\nhint: is subject to change. To configure the initial branch name to use in all\nhint: of your new repositories, which will suppress this warning, call:\nhint:\nhint: \tgit config --global init.defaultBranch <name>\nhint:\nhint: Names commonly chosen instead of 'master' are 'main', 'trunk' and\nhint: 'development'. The just-created branch can be renamed via this command:\nhint:\nhint: \tgit branch -m <name>\n"
    );
  await p.fs.mkdir(root, { parents: true });
  await Repo.create(p.fs, root, chosen ?? 'master', dir);
  if (!opts.q) p.line(`Initialized empty Git repository in ${dir}/`);
};

const clone = async (p: Proc, args: string[]): Promise<number | void> => {
  const { opts, rest } = options(
    p,
    'qb:o:',
    {
      'branch:': 'b',
      'depth:': 'depth',
      quiet: 'q',
      'single-branch': 'single',
      recursive: 'r',
      'recurse-submodules': 'r',
      'origin:': 'o',
      'filter:': 'filter',
      'no-checkout': 'n'
    },
    { args, status: 129 }
  );
  if (opts.q) p = silent(p);
  const [url, into] = rest;
  if (!url)
    fail(
      'fatal: You must specify a repository to clone.\n\nusage: git clone [<options>] [--] <repo> [<dir>]',
      129
    );
  const address = parseUrl(url);
  const name = into ?? basename(address?.repo ?? url).replace(/\.git$/, '');
  const root = p.path(name).replace(/\/$/, '');
  if ((await p.fs.exists(root)) && (!(await p.fs.isDir(root)) || (await p.fs.list(root)).length))
    fail(`fatal: destination path '${name}' already exists and is not an empty directory.`);
  const existed = await p.fs.exists(root);
  p.err(`Cloning into '${name}'...\n`);
  try {
    await p.fs.mkdir(root, { parents: true });
    const repo = await Repo.create(p.fs, root);
    const remote = typeof opts.o === 'string' ? opts.o : 'origin';
    const clean = url.replace(/^(https?:\/\/)[^@/]*@/, '$1');
    const wanted = typeof opts.b === 'string' ? opts.b : undefined;
    const got = await fetchRemote(p, repo, remote, url, {
      depth: Number(opts.depth) || undefined,
      branch: wanted
    });
    await repo.configure(
      (c) => void (c[`remote.${remote}`] = { url, fetch: `+refs/heads/*:refs/remotes/${remote}/*` })
    );
    if (!got.length && !wanted) {
      p.err('warning: You appear to have cloned an empty repository.\n');
      return;
    }
    if (wanted && !got.some((g) => g.branch === wanted))
      fail(
        `warning: Could not find remote branch ${wanted} to clone.\nfatal: Remote branch ${wanted} not found in upstream ${remote}`
      );
    const branch = wanted ?? (got.find((g) => /^(main|master)$/.test(g.branch)) ?? got[0]).branch;
    const { to } = got.find((g) => g.branch === branch) as { to: string };
    await repo.put('HEAD', `ref: refs/heads/${branch}\n`);
    await repo.setRef(`refs/heads/${branch}`, to);
    await repo.put(`refs/remotes/${remote}/HEAD`, `ref: refs/remotes/${remote}/${branch}\n`);
    await repo.configure((c) => void (c[`branch.${branch}`] = { remote, merge: `refs/heads/${branch}` }));
    await repo.log(`refs/heads/${branch}`, null, to, `clone: from ${clean}`, await committer(p, repo));
    await p.race(repo.switchTo(to, true));
  } catch (error) {
    if (!existed) await p.fs.rm(root).catch(() => undefined);
    throw error;
  }
};

const add: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'Aufvn',
    { all: 'A', update: 'u', force: 'f', verbose: 'v', 'dry-run': 'n' },
    { args, status: 129 }
  );
  if (!rest.length && !opts.A && !opts.u) {
    p.err(
      'Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?\nhint: Disable this message with "git config advice.addEmptyPathspec false"\n'
    );
    return;
  }
  const index = await repo.index();
  const tracked = new Set(index.map((e) => e.path));
  const { files, ignored } = await repo.workFiles(tracked);
  const match = matcher(p, repo, rest);
  const chosen = new Map([...files].filter(([path]) => match(path) && (!opts.u || tracked.has(path))));
  if (opts.f)
    for (const spec of rest)
      for (const entry of ignored.filter(
        (i) => match(i.replace(/\/$/, '')) || inRepo(p, repo, spec).startsWith(i)
      )) {
        const stat = await p.fs.stat(repo.full(entry.replace(/\/$/, '')), { follow: false });
        if (stat && stat.type !== 'dir') chosen.set(entry, stat);
        else if (stat)
          for await (const { stat: inner } of p.fs.walk(stat.path)) {
            const path = inner.path.slice(repo.full('').length);
            if (inner.type !== 'dir' && match(path)) chosen.set(path, inner);
          }
      }
  for (const spec of rest) {
    const only = matcher(p, repo, [spec]);
    if ([...chosen.keys()].some(only) || [...tracked].some(only) || !inRepo(p, repo, spec)) continue;
    const path = inRepo(p, repo, spec);
    if (ignored.some((i) => i.replace(/\/$/, '') === path || path.startsWith(i)))
      fail(
        `The following paths are ignored by one of your .gitignore files:\n${path}\nhint: Use -f if you really want to add them.\nhint: Disable this message with "git config advice.addIgnoredFile false"`,
        1
      );
    if (!(await p.fs.exists(p.path(spec)))) fail(`fatal: pathspec '${spec}' did not match any files`);
  }
  const current = new Map(index.filter((e) => !e.stage).map((e) => [e.path, e]));
  const conflicted = new Set(index.filter((e) => e.stage).map((e) => e.path));
  for (const [path, stat] of chosen) {
    const old = current.get(path);
    if (old && old.size === stat.stored && old.mtime === stat.mtime) continue;
    const next = await repo.entryFor(path, stat);
    if (stat.size > 100 * 2 ** 20)
      p.err(
        `warning: ${path} is ${Math.round(stat.size / 2 ** 20)} MB; GitHub rejects files over 100.00 MB without Git LFS\n`
      );
    if ((opts.v || opts.n) && next.sha !== old?.sha) p.line(`add '${path}'`);
    current.set(path, next);
    conflicted.delete(path);
  }
  for (const path of tracked)
    if (match(path) && !files.has(path)) {
      if ((opts.v || opts.n) && current.has(path)) p.line(`remove '${path}'`);
      current.delete(path);
      conflicted.delete(path);
    }
  if (!opts.n)
    await repo.setIndex([...current.values(), ...index.filter((e) => e.stage && conflicted.has(e.path))]);
};

async function tracking(
  repo: Repo,
  branch: string | null
): Promise<{ name: string; ref: string; sha: string | null; ahead: number; behind: number } | null> {
  const config = branch ? (await repo.config())[`branch.${branch}`] : undefined;
  if (!config?.remote || !config.merge) return null;
  const name = `${config.remote}/${config.merge.replace('refs/heads/', '')}`;
  const ref = `refs/remotes/${name}`;
  const [sha, mine] = [await repo.ref(ref), await repo.ref(`refs/heads/${branch}`)];
  if (!sha || !mine) return { name, ref, sha, ahead: 0, behind: 0 };
  const [ours, theirs] = [await repo.ancestors(mine), await repo.ancestors(sha)];
  return {
    name,
    ref,
    sha,
    ahead: [...ours].filter((s) => !theirs.has(s)).length,
    behind: [...theirs].filter((s) => !ours.has(s)).length
  };
}
async function trackingText(repo: Repo, branch: string | null): Promise<string> {
  const up = await tracking(repo, branch);
  if (!up) return '';
  if (!up.sha)
    return `Your branch is based on '${up.name}', but the upstream is gone.\n  (use "git branch --unset-upstream" to fixup)\n\n`;
  if (up.ahead && up.behind)
    return `Your branch and '${up.name}' have diverged,\nand have ${up.ahead} and ${up.behind} different commits each, respectively.\n  (use "git pull" if you want to integrate the remote branch with yours)\n\n`;
  if (up.ahead)
    return `Your branch is ahead of '${up.name}' by ${plural(up.ahead, 'commit')}.\n  (use "git push" to publish your local commits)\n\n`;
  if (up.behind)
    return `Your branch is behind '${up.name}' by ${plural(up.behind, 'commit')}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)\n\n`;
  return `Your branch is up to date with '${up.name}'.\n\n`;
}
/** Untracked files with whole new directories as one entry. */
async function foldUntracked(repo: Repo, state: Status): Promise<string[]> {
  const tracked = (await repo.index()).map((e) => e.path);
  const out = new Set<string>();
  for (const path of state.untracked) {
    const parts = path.split('/');
    let name = path;
    for (let i = 1; i < parts.length; i++) {
      const dir = `${parts.slice(0, i).join('/')}/`;
      if (!tracked.some((t) => t.startsWith(dir))) {
        name = dir;
        break;
      }
    }
    out.add(name);
  }
  return [...out].sort();
}
const WORDS = { A: 'new file:   ', M: 'modified:   ', D: 'deleted:    ', U: 'both modified:   ' };

const status: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'sbu:v',
    { short: 's', branch: 'b', 'porcelain?': 'porcelain', ignored: 'ignored', long: 'long' },
    { args, status: 129 }
  );
  const state = await repo.status();
  const match = matcher(p, repo, rest);
  const { branch, sha } = await repo.head();
  const untracked = (await foldUntracked(repo, state)).filter(match);
  if (opts.s || opts.porcelain) {
    if (opts.b) {
      const up = await tracking(repo, branch);
      p.line(
        `## ${sha ? '' : 'No commits yet on '}${branch ?? 'HEAD (no branch)'}${up ? `...${up.name}${up.ahead || up.behind ? ` [${[up.ahead && `ahead ${up.ahead}`, up.behind && `behind ${up.behind}`].filter(Boolean).join(', ')}]` : ''}` : ''}`
      );
    }
    const name = (path: string): string => (opts.porcelain ? path : shown(p, repo, path));
    for (const path of [...new Set([...state.staged.keys(), ...state.unstaged.keys(), ...state.conflicts])]
      .filter(match)
      .sort())
      p.line(
        state.conflicts.includes(path)
          ? `${paint(p, '31', 'UU')} ${name(path)}`
          : `${paint(p, '32', state.staged.get(path) ?? ' ')}${paint(p, '31', state.unstaged.get(path) ?? ' ')} ${name(path)}`
      );
    for (const path of untracked) p.line(`${paint(p, '31', '??')} ${name(path)}`);
    return;
  }
  let out = branch ? `On branch ${branch}\n` : `${paint(p, '31', 'HEAD detached at ')}${short(sha ?? '')}\n`;
  if (!sha) out += '\nNo commits yet\n\n';
  else out += await trackingText(repo, branch);
  const merging = await repo.ref('MERGE_HEAD');
  if (merging)
    out += state.conflicts.length
      ? 'You have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)\n\n'
      : 'All conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)\n\n';
  const list = (entries: [string, keyof typeof WORDS][], color: string): string =>
    entries
      .filter(([path]) => match(path))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([path, letter]) => `\t${paint(p, color, `${WORDS[letter]}${shown(p, repo, path)}`)}\n`)
      .join('');
  const staged = list([...state.staged], '32');
  const unstaged = list([...state.unstaged], '31');
  const conflicts = list(
    state.conflicts.map((c) => [c, 'U']),
    '31'
  );
  if (staged)
    out += `Changes to be committed:\n  (use "${sha ? 'git restore --staged <file>..." to unstage' : 'git rm --cached <file>..." to unstage'})\n${staged}\n`;
  if (conflicts) out += `Unmerged paths:\n  (use "git add <file>..." to mark resolution)\n${conflicts}\n`;
  if (unstaged)
    out += `Changes not staged for commit:\n  (use "git add${[...state.unstaged.values()].includes('D') ? '/rm' : ''} <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n${unstaged}\n`;
  if (untracked.length)
    out += `Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n${untracked.map((path) => `\t${paint(p, '31', shown(p, repo, path))}\n`).join('')}\n`;
  if (!staged && !merging)
    out += unstaged
      ? 'no changes added to commit (use "git add" and/or "git commit -a")\n'
      : untracked.length
        ? 'nothing added to commit but untracked files present (use "git add" to track)\n'
        : sha
          ? 'nothing to commit, working tree clean\n'
          : 'nothing to commit (create/copy files and use "git add" to track)\n';
  p.out(out);
};

const indexTree = (index: IndexEntry[]): Map<string, TreeEntry> =>
  new Map(index.filter((e) => !e.stage).map((e) => [e.path, { mode: e.mode, sha: e.sha }]));

/** Lets the player write a message in their editor. */
async function editMessage(p: Proc, repo: Repo, initial: string, notes: string): Promise<string> {
  const file = `${repo.dir}/COMMIT_EDITMSG`;
  const editor =
    p.env.GIT_EDITOR || (await setting(p, repo, 'core.editor')) || p.env.VISUAL || p.env.EDITOR || 'nano';
  if (!p.tty)
    fail(
      `error: Terminal is dumb, but EDITOR unset\nPlease supply the message using either -m or -F option.`,
      1
    );
  await repo.put(
    'COMMIT_EDITMSG',
    `${initial}\n${notes
      .split('\n')
      .map((l) => (l ? `# ${l}` : '#'))
      .join('\n')}\n`
  );
  const code = await p.exec([...editor.split(/\s+/), file]);
  if (code)
    fail(
      `error: There was a problem with the editor '${editor}'.\nPlease supply the message using either -m or -F option.`,
      1
    );
  return ((await repo.text('COMMIT_EDITMSG')) ?? '')
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n')
    .trim();
}

const commit: Command = async (p, args, repo) => {
  const { opts, all, rest } = options(
    p,
    'am:F:qvsnS',
    {
      'message:': 'm',
      all: 'a',
      amend: 'amend',
      'allow-empty': 'empty',
      'no-edit': 'keep',
      'file:': 'F',
      quiet: 'q',
      'author:': 'author',
      'date:': 'date',
      'no-verify': 'n',
      signoff: 's'
    },
    { args, status: 129 }
  );
  if (opts.a) await add(p, ['-u'], repo);
  if (rest.length) await add(p, rest, repo);
  const index = await repo.index();
  const conflicts = [...new Set(index.filter((e) => e.stage).map((e) => e.path))];
  if (conflicts.length)
    fail(
      `error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.`
    );
  const head = await repo.head();
  const old = opts.amend
    ? head.sha
      ? await repo.objects.commit(head.sha)
      : fail('fatal: You have nothing to amend.')
    : null;
  const merging = await repo.ref('MERGE_HEAD');
  const parent = old ? (old.parents[0] ?? null) : head.sha;
  const before = await repo.tree(parent);
  const after = indexTree(index);
  const changes = compare(before, after);
  if (!changes.length && !opts.empty && !merging && !old) {
    await status(p, [], repo);
    return 1;
  }
  const by = await identity(p, repo, 'COMMITTER');
  const author = old ? old.author : await identity(p, repo, 'AUTHOR');
  if (typeof opts.author === 'string') {
    const [, name, email] =
      /^(.*?)\s*<(.*)>$/.exec(opts.author) ??
      fail(`fatal: --author '${opts.author}' is not 'Name <email>' and matches no existing author`);
    Object.assign(author, { name, email });
  }
  let message = all.m?.join('\n\n') ?? (typeof opts.F === 'string' ? await p.textOf(opts.F) : undefined);
  if (message === undefined) {
    const start = old?.message.trimEnd() ?? (merging ? ((await repo.text('MERGE_MSG')) ?? '').trim() : '');
    const summary = changes.map((c) => `\t${WORDS[!c.old ? 'A' : !c.now ? 'D' : 'M']}${c.path}`).join('\n');
    message =
      opts.keep || (merging && !p.tty)
        ? start
        : await editMessage(
            p,
            repo,
            start,
            `Please enter the commit message for your changes. Lines starting\nwith '#' will be ignored, and an empty message aborts the commit.\n\nOn branch ${head.branch ?? short(head.sha ?? '')}\nChanges to be committed:\n${summary}\n`
          );
  }
  if (!message.trim()) fail('Aborting commit due to empty commit message.', 1);
  if (opts.s) message = `${message.trimEnd()}\n\nSigned-off-by: ${by.name} <${by.email}>`;
  const tree = await repo.objects.writeTree(after);
  const parents = old ? old.parents : [head.sha, merging].filter((s): s is string => !!s);
  const sha = await repo.objects.writeCommit({ tree, parents, author, committer: by, message });
  await repo.advance(
    sha,
    `commit${old ? ' (amend)' : !head.sha ? ' (initial)' : merging ? ' (merge)' : ''}: ${subject(message)}`,
    signature(by)
  );
  for (const name of ['MERGE_HEAD', 'MERGE_MSG', 'ORIG_HEAD', 'CHERRY_PICK_HEAD']) await repo.remove(name);
  if (opts.q) return;
  p.out(
    `[${head.branch ?? 'detached HEAD'}${parents.length ? '' : ' (root-commit)'} ${short(sha)}] ${subject(message)}\n${old ? ` Date: ${date(p, author)}\n` : ''}${merging ? '' : (await statText(p, repo, changes, 'summary')) + modeLines(changes)}`
  );
};

const log: Command = async (p, args, repo) => {
  const split = args.indexOf('--');
  const count = args.map((a) => (/^-\d+$/.test(a) ? `-n${a.slice(1)}` : a));
  const { opts, rest } = options(
    p,
    'n:p',
    {
      oneline: 'oneline',
      'max-count:': 'n',
      graph: 'graph',
      all: 'all',
      stat: 'stat',
      patch: 'p',
      'pretty:': 'format',
      'format:': 'format',
      'decorate?': 'decorate',
      'no-decorate': 'plain',
      'author:': 'author',
      'grep:': 'grep',
      'since:': 'since',
      'after:': 'since',
      reverse: 'reverse',
      'abbrev-commit': 'abbrev',
      'date:': 'date',
      'name-only': 'names',
      'name-status': 'letters',
      shortstat: 'shortstat',
      'no-merges': 'nomerges',
      follow: 'follow'
    },
    { args: split < 0 ? count : count.slice(0, split), status: 129 }
  );
  const specs = split < 0 ? [] : args.slice(split + 1);
  const head = await repo.head();
  const starts: string[] = [];
  const stops = new Set<string>();
  if (opts.all)
    for (const prefix of ['refs/heads/', 'refs/remotes/', 'refs/tags/'])
      for (const { name } of await repo.refs(prefix))
        starts.push((await repo.resolve(prefix + name)) as string);
  for (const name of rest) {
    const range = /^(.*?)\.\.\.?(.*)$/.exec(name);
    const sha = range ? null : await repo.resolve(name);
    if (range) {
      for (const s of await repo.ancestors(await readName(p, repo, range[1] || 'HEAD'))) stops.add(s);
      starts.push(await readName(p, repo, range[2] || 'HEAD'));
    } else if (sha) starts.push(sha);
    else if (await p.fs.exists(p.path(name))) specs.push(name);
    else await readName(p, repo, name);
  }
  if (!starts.length) {
    if (!head.sha) fail(`fatal: your current branch '${head.branch}' does not have any commits yet`);
    starts.push(head.sha as string);
  }
  const match = matcher(p, repo, specs);
  const limit = opts.n === undefined ? Infinity : Number(opts.n);
  const since = typeof opts.since === 'string' ? sinceTime(opts.since) : 0;
  const names =
    opts.plain || (!p.isTty && !opts.decorate) ? new Map<string, string[]>() : await decorations(repo);
  const changesOf = async (c: Commit): Promise<Change[]> =>
    c.parents.length > 1
      ? []
      : compare(await repo.tree(c.parents[0] ?? null), await repo.objects.flatten(c.tree)).filter((x) =>
          match(x.path)
        );
  let commits: Commit[] = [];
  for (const c of await repo.history(starts, Infinity, stops)) {
    if (commits.length >= limit) break;
    if (since && c.author.at < since) continue;
    if (opts.nomerges && c.parents.length > 1) continue;
    if (
      typeof opts.author === 'string' &&
      !`${c.author.name} <${c.author.email}>`.toLowerCase().includes(opts.author.toLowerCase())
    )
      continue;
    if (typeof opts.grep === 'string' && !c.message.toLowerCase().includes(opts.grep.toLowerCase())) continue;
    if (specs.length && !(await changesOf(c)).length) continue;
    commits.push(c);
  }
  if (opts.reverse) commits = commits.reverse();
  const rails = opts.graph ? graph(commits) : null;
  const custom = typeof opts.format === 'string' ? opts.format.replace(/^(t?format):/, '') : '';
  const oneline = opts.oneline || custom === 'oneline';
  let out = '';
  for (const [i, c] of commits.entries()) {
    const label = names.get(c.sha);
    let text: string;
    if (oneline) text = `${paint(p, '33', short(c.sha))}${decorate(p, label)} ${subject(c.message)}`;
    else if (custom && !/^(short|medium|full|fuller)$/.test(custom)) text = pretty(p, c, custom, label);
    else {
      const merge = c.parents.length > 1 ? `Merge: ${c.parents.map(short).join(' ')}\n` : '';
      text = `${paint(p, '33', `commit ${opts.abbrev ? short(c.sha) : c.sha}`)}${decorate(p, label)}\n${merge}Author: ${c.author.name} <${c.author.email}>\nDate:   ${date(p, c.author, typeof opts.date === 'string' ? opts.date : undefined)}\n\n${c.message
        .trimEnd()
        .split('\n')
        .map((l) => `    ${l}`)
        .join('\n')}\n`;
    }
    if (opts.stat || opts.shortstat || opts.p || opts.names || opts.letters) {
      const changes = await changesOf(c);
      const gap = oneline || custom ? '\n' : '\n\n';
      if (changes.length)
        text = `${text.replace(/\n$/, '')}${gap}${opts.names ? changes.map((x) => `${x.path}\n`).join('') : opts.letters ? changes.map((x) => `${!x.old ? 'A' : !x.now ? 'D' : 'M'}\t${x.path}\n`).join('') : opts.p ? await patch(p, repo, changes) : await statText(p, repo, changes, opts.shortstat ? 'summary' : 'all')}`;
    }
    if (rails) {
      const { lead, node, fork, rest: below } = rails[i];
      const [head, ...body] = text.replace(/\n$/, '').split('\n');
      const last = !oneline && !custom && i < commits.length - 1 ? [''] : [];
      const lines = [...body, ...last].map((l, k) => colorRail(p, k || !fork ? below : fork) + l);
      if (fork && !lines.length) lines.push(colorRail(p, fork));
      text = [...lead.map((l) => colorRail(p, l)), colorRail(p, node) + head, ...lines]
        .map((l) => l.trimEnd())
        .join('\n');
    }
    out += `${text}\n`;
  }
  await page(p, oneline || custom || rails ? out : out.replace(/\n$/, ''));
};
const sinceTime = (text: string): number => {
  const match = /^(\d+)[ .]?(minute|hour|day|week|month|year)s?(?:[ .]ago)?$/.exec(text);
  const seconds = match
    ? Number(match[1]) *
      ({ minute: 60, hour: 3600, day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000 }[match[2]] ??
        0)
    : 0;
  return match
    ? clock.now() / 1000 - seconds
    : text === 'yesterday'
      ? clock.now() / 1000 - 86_400
      : (Date.parse(text) || 0) / 1000;
};
const colorRail = (p: Proc, rail: string): string =>
  p.isTty ? rail.replace(/[|\\/]/g, (c) => `\x1b[31m${c}\x1b[m`) : rail;
/** Lanes of `log --graph`: which column every commit is in, and the joins between lines. */
function graph(commits: Commit[]): { lead: string[]; node: string; fork: string | null; rest: string }[] {
  let lanes: string[] = [];
  return commits.map((c) => {
    const lead: string[] = [];
    let at = lanes.indexOf(c.sha);
    if (at < 0) at = lanes.push(c.sha) - 1;
    // Lanes that meet in this commit close first.
    for (let k = lanes.length - 1; k > at; k--)
      if (lanes[k] === c.sha) {
        lead.push(
          lanes
            .map((_, i) => (i < k ? '|' : i === k ? '/' : ' /'))
            .join(' ')
            .replace(/ \//, '/')
        );
        lanes.splice(k, 1);
      }
    const node = lanes.map((_, i) => (i === at ? '* ' : '| ')).join('') + (c.parents.length > 1 ? '  ' : '');
    const [first, ...more] = c.parents;
    if (first) lanes[at] = first;
    else lanes = lanes.filter((_, i) => i !== at);
    for (const parent of more) if (!lanes.includes(parent)) lanes.splice(at + 1, 0, parent);
    const rest = lanes.map(() => '| ').join('');
    return {
      lead,
      node,
      fork: more.length
        ? `${lanes
            .slice(0, at + 1)
            .map(() => '|')
            .join(' ')}\\${lanes
            .slice(at + 1)
            .map((_, i) => (i ? ' \\' : ''))
            .join('')}  `
        : null,
      rest
    };
  });
}

const show: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'qs',
    {
      stat: 'stat',
      'name-only': 'names',
      oneline: 'oneline',
      'no-patch': 's',
      'pretty:': 'format',
      'format:': 'format'
    },
    { args, status: 129 }
  );
  for (const name of rest.length ? rest : ['HEAD']) {
    const file = /^([^:]*):(.+)$/.exec(name);
    if (file) {
      const path = file[2].replace(/^\.\//, '');
      // ':file' is what has been staged.
      const entry: { sha: string } | undefined = file[1]
        ? (await repo.tree(await readName(p, repo, file[1]))).get(path)
        : (await repo.index()).find((e) => e.path === path);
      if (!entry)
        return fail(
          file[1]
            ? `fatal: path '${file[2]}' does not exist in '${file[1]}'`
            : `fatal: path '${file[2]}' ${(await p.fs.exists(`${repo.root}/${path}`)) ? 'exists on disk, but not in the index' : 'does not exist (neither on disk nor in the index)'}`
        );
      p.stdout.write((await repo.objects.read(entry.sha)).data);
      continue;
    }
    const sha = await readName(p, repo, name);
    await log(
      p,
      [
        '-n1',
        ...(opts.s || opts.q ? [] : [opts.stat ? '--stat' : opts.names ? '--name-only' : '-p']),
        ...(opts.oneline ? ['--oneline'] : []),
        ...(typeof opts.format === 'string' ? [`--format=${opts.format}`] : []),
        sha
      ],
      repo
    );
  }
};

const diff: Command = async (p, args, repo) => {
  const split = args.indexOf('--');
  const { opts, rest } = options(
    p,
    'U:wbp',
    {
      staged: 'staged',
      cached: 'staged',
      stat: 'stat',
      'name-only': 'names',
      'name-status': 'letters',
      shortstat: 'shortstat',
      numstat: 'numstat',
      'unified:': 'U',
      'exit-code': 'code',
      quiet: 'quiet',
      'color?': 'color'
    },
    { args: split < 0 ? args : args.slice(0, split), status: 129 }
  );
  const revisions: string[] = [];
  const specs = split < 0 ? [] : args.slice(split + 1);
  for (const name of rest) {
    const range = /^(.*?)(\.\.\.?)(.*)$/.exec(name);
    if (range && (range[1] || range[3])) {
      const [a, b] = [
        await readName(p, repo, range[1] || 'HEAD'),
        await readName(p, repo, range[3] || 'HEAD')
      ];
      revisions.push(range[2] === '...' ? ((await repo.mergeBase(a, b)) ?? a) : a, b);
      continue;
    }
    const sha = specs.length ? null : await repo.resolve(name);
    if (sha) revisions.push(sha);
    else if (split >= 0 || (await p.fs.exists(p.path(name)))) specs.push(name);
    else await readName(p, repo, name);
  }
  const match = matcher(p, repo, specs);
  const index = await repo.index();
  let changes: Change[];
  if (revisions.length > 1) changes = compare(await repo.tree(revisions[0]), await repo.tree(revisions[1]));
  else if (opts.staged)
    changes = compare(await repo.tree(revisions[0] ?? (await repo.head()).sha), indexTree(index));
  else {
    const before = revisions.length ? await repo.tree(revisions[0]) : indexTree(index);
    const { files } = await repo.workFiles(new Set(index.map((e) => e.path)));
    changes = [];
    for (const path of [...new Set([...before.keys(), ...index.map((e) => e.path)])].sort()) {
      const old = before.get(path) ?? null;
      const stat = files.get(path);
      if (!stat) {
        if (old) changes.push({ path, old, now: null });
        continue;
      }
      const entry = index.find((e) => e.path === path && !e.stage);
      if (entry && old?.sha === entry.sha && entry.size === stat.stored && entry.mtime === stat.mtime)
        continue;
      const { data, mode } = await repo.contentOf(stat);
      const { sha } = await hashObject('blob', data);
      if (old?.sha !== sha || old.mode !== mode) changes.push({ path, old, now: { mode, sha }, data });
    }
  }
  changes = changes.filter((c) => match(c.path));
  const code = (opts.code || opts.quiet) && changes.length ? 1 : 0;
  if (opts.quiet) return code;
  if (opts.names) p.out(changes.map((c) => `${c.path}\n`).join(''));
  else if (opts.letters)
    p.out(changes.map((c) => `${!c.old ? 'A' : !c.now ? 'D' : 'M'}\t${c.path}\n`).join(''));
  else if (opts.numstat)
    p.out((await statistics(repo, changes)).map((s) => `${s.plus}\t${s.minus}\t${s.path}\n`).join(''));
  else if (opts.stat || opts.shortstat)
    p.out(await statText(p, repo, changes, opts.shortstat ? 'summary' : 'all'));
  else await page(p, await patch(p, repo, changes, opts.U === undefined ? 3 : Number(opts.U)));
  return code;
};

const validBranch = (name: string): boolean =>
  /^(?!-|\/|.*(\.\.|\/\/|@\{|\\))[^\s~^:?*[\x7f]+(?<!\/|\.|\.lock)$/.test(name);

const branch: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'arvdDmMfu:lq',
    {
      quiet: 'q',
      all: 'a',
      remotes: 'r',
      delete: 'd',
      move: 'm',
      'show-current': 'current',
      'set-upstream-to:': 'u',
      'unset-upstream': 'unset',
      list: 'l',
      force: 'f',
      'format:': 'format',
      verbose: 'v'
    },
    { args, status: 129 }
  );
  if (opts.q) p = silent(p);
  const head = await repo.head();
  if (opts.current) return head.branch ? p.line(head.branch) : 0;
  if (typeof opts.u === 'string' || opts.unset) {
    const name = rest[0] ?? head.branch ?? '';
    if (opts.unset) return repo.configure((c) => void delete c[`branch.${name}`]);
    const target = opts.u as string;
    if (!(await repo.ref(`refs/remotes/${target}`)))
      fail(
        `error: the requested upstream branch '${target}' does not exist\nhint: If you are planning on basing your work on an upstream\nhint: branch that already exists at the remote, you may need to\nhint: run "git fetch" to retrieve it.`,
        1
      );
    const [remote, ...ref] = target.split('/');
    await repo.configure(
      (c) => void (c[`branch.${name}`] = { remote, merge: `refs/heads/${ref.join('/')}` })
    );
    return p.line(`branch '${name}' set up to track '${target}'.`);
  }
  if (opts.d || opts.D) {
    let failed = 0;
    for (const name of rest) {
      const ref = opts.r ? `refs/remotes/${name}` : `refs/heads/${name}`;
      const sha = await repo.ref(ref);
      if (!sha) p.err(`error: branch '${name}' not found\n`);
      else if (name === head.branch)
        p.err(`error: cannot delete branch '${name}' used by worktree at '${repo.root}'\n`);
      else if (!opts.D && !opts.f && !(head.sha && (await repo.ancestors(head.sha)).has(sha)))
        p.err(
          `error: the branch '${name}' is not fully merged.\nhint: If you are sure you want to delete it, run 'git branch -D ${name}'\n`
        );
      else {
        await repo.remove(ref);
        await repo.configure((c) => void delete c[`branch.${name}`]);
        p.line(`Deleted ${opts.r ? 'remote-tracking ' : ''}branch ${name} (was ${short(sha)}).`);
        continue;
      }
      failed = 1;
    }
    return failed;
  }
  if (opts.m || opts.M) {
    const to = rest.at(-1);
    const from = rest.length > 1 ? rest[0] : head.branch;
    if (!to || !from) return fail('fatal: branch name required');
    if (!validBranch(to)) fail(`fatal: '${to}' is not a valid branch name`);
    if (from !== to && !opts.M && (await repo.ref(`refs/heads/${to}`)))
      fail(`fatal: a branch named '${to}' already exists`);
    const sha = await repo.ref(`refs/heads/${from}`);
    if (!sha && from !== head.branch)
      fail(`error: refname refs/heads/${from} not found\nfatal: Branch rename failed`);
    if (sha && from !== to) {
      await repo.remove(`refs/heads/${from}`);
      await repo.setRef(`refs/heads/${to}`, sha);
    }
    if (from === head.branch) await repo.put('HEAD', `ref: refs/heads/${to}\n`);
    return repo.configure((c) => {
      if (!c[`branch.${from}`] || from === to) return;
      c[`branch.${to}`] = c[`branch.${from}`];
      delete c[`branch.${from}`];
    });
  }
  if (rest.length && !opts.l) {
    const [name, start = 'HEAD'] = rest;
    if (!validBranch(name)) fail(`fatal: '${name}' is not a valid branch name`);
    if (!opts.f && (await repo.ref(`refs/heads/${name}`)))
      fail(`fatal: a branch named '${name}' already exists`);
    const sha = await repo.resolve(start);
    if (!sha)
      return fail(
        start === 'HEAD'
          ? `fatal: not a valid object name: '${head.branch}'`
          : `fatal: not a valid object name: '${start}'`
      );
    return repo.setRef(`refs/heads/${name}`, sha);
  }
  const rows: { name: string; text: string; sha: string; mark: string; color: string }[] = [];
  if (!opts.r) {
    if (!head.branch && head.sha)
      rows.push({
        name: '',
        text: `(HEAD detached at ${short(head.sha)})`,
        sha: head.sha,
        mark: '* ',
        color: '32'
      });
    for (const { name, sha } of await repo.branches())
      rows.push({
        name,
        text: name,
        sha,
        mark: name === head.branch ? '* ' : '  ',
        color: name === head.branch ? '32' : ''
      });
  }
  if (opts.a || opts.r)
    for (const { name, sha } of await repo.refs('refs/remotes/'))
      rows.push({ name: '', text: `${opts.a ? 'remotes/' : ''}${name}`, sha, mark: '  ', color: '31' });
  const width = Math.max(0, ...rows.map((r) => r.text.length));
  for (const r of rows) {
    const label = r.color
      ? paint(p, r.color, opts.v ? r.text.padEnd(width) : r.text)
      : opts.v
        ? r.text.padEnd(width)
        : r.text;
    if (!opts.v) p.line(r.mark + label);
    else {
      const up = r.name ? await tracking(repo, r.name) : null;
      const delta =
        up && (up.ahead || up.behind)
          ? [up.ahead && `ahead ${up.ahead}`, up.behind && `behind ${up.behind}`].filter(Boolean).join(', ')
          : '';
      const more =
        args.some((a) => /^-\w*vv/.test(a)) && up
          ? `[${paint(p, '34', up.name)}${delta ? `: ${delta}` : ''}] `
          : delta
            ? `[${delta}] `
            : '';
      p.line(
        `${r.mark}${label} ${short(r.sha)} ${more}${subject((await repo.objects.commit(r.sha)).message)}`
      );
    }
  }
};

function blockedText(result: { blocked: string[]; untracked: string[] }, verb: 'checkout' | 'merge'): string {
  const parts: string[] = [];
  if (result.blocked.length)
    parts.push(
      `error: Your local changes to the following files would be overwritten by ${verb}:\n${result.blocked.map((f) => `\t${f}\n`).join('')}Please commit your changes or stash them before you ${verb === 'merge' ? 'merge' : 'switch branches'}.`
    );
  if (result.untracked.length)
    parts.push(
      `error: The following untracked working tree files would be overwritten by ${verb}:\n${result.untracked.map((f) => `\t${f}\n`).join('')}Please move or remove them before you ${verb === 'merge' ? 'merge' : 'switch branches'}.`
    );
  return `${parts.join('\n')}\nAborting`;
}
/** A clone of a real repository has its default branch only; another one comes the first time it is named. */
async function seek(p: Proc, repo: Repo, branch: string): Promise<void> {
  const url = (await repo.config())['remote.origin']?.url;
  const address = url ? parseUrl(url) : null;
  if (!address || !/(^|\.)github\.com$/.test(address.host) || !validBranch(branch)) return;
  if ((await repo.ref(`refs/remotes/origin/${branch}`)) || (await repo.fs.exists(repo.full(branch)))) return;
  await fetchRemote(silent(p), repo, 'origin', url as string, { branch }).catch(() => undefined);
}
async function switchBranch(
  p: Proc,
  repo: Repo,
  name: string,
  input: { create?: boolean; reset?: boolean; start?: string; detach?: boolean; force?: boolean }
): Promise<void> {
  const head = await repo.head();
  let target = name;
  let track: string | null = null;
  if (input.create) {
    if (!validBranch(name)) fail(`fatal: '${name}' is not a valid branch name`);
    if (!input.reset && (await repo.ref(`refs/heads/${name}`)))
      fail(`fatal: a branch named '${name}' already exists`);
    target = input.start ?? 'HEAD';
    if (input.start && (await repo.ref(`refs/remotes/${input.start}`))) track = input.start;
    if (!head.sha && !input.start) {
      await repo.put('HEAD', `ref: refs/heads/${name}\n`);
      return p.err(`Switched to a new branch '${name}'\n`);
    }
  } else if (
    !input.detach &&
    !(await repo.ref(`refs/heads/${name}`)) &&
    (await repo.ref(`refs/remotes/origin/${name}`))
  ) {
    track = `origin/${name}`;
    target = track;
  }
  const local = !input.create && !input.detach && !!(await repo.ref(`refs/heads/${name}`));
  if (local && name === head.branch) {
    p.err(`Already on '${name}'\n`);
    return p.out(
      (await trackingText(repo, name)).trimEnd().replace(/$/, (await tracking(repo, name)) ? '\n' : '')
    );
  }
  const sha = await readName(p, repo, target);
  const result = await repo.switchTo(sha, input.force);
  if (result.blocked.length || result.untracked.length) fail(blockedText(result, 'checkout'), 1);
  const who = await committer(p, repo);
  await repo.log(null, head.sha, sha, `checkout: moving from ${head.branch ?? head.sha} to ${name}`, who);
  /** Local changes that came along. */
  const carried = async (): Promise<void> => {
    const state = await repo.status();
    for (const [path, letter] of new Map([...state.staged, ...state.unstaged])) p.line(`${letter}\t${path}`);
  };
  if (!input.create && !local && !track) {
    const { message } = await repo.objects.commit(sha);
    await repo.put('HEAD', `${sha}\n`);
    await carried();
    if (!head.branch) p.err(`Previous HEAD position was ${short(head.sha ?? '')}\n`);
    return p.err(
      `${input.detach ? '' : `Note: switching to '${name}'.\n\nYou are in 'detached HEAD' state. You can look around, make experimental\nchanges and commit them, and you can discard any commits you make in this\nstate without impacting any branches by switching back to a branch.\n\n`}HEAD is now at ${short(sha)} ${subject(message)}\n`
    );
  }
  if (!local) await repo.setRef(`refs/heads/${name}`, sha);
  await repo.put('HEAD', `ref: refs/heads/${name}\n`);
  if (!input.create || input.start) await carried();
  if (track) {
    const [remote, ...ref] = track.split('/');
    await repo.configure(
      (c) => void (c[`branch.${name}`] = { remote, merge: `refs/heads/${ref.join('/')}` })
    );
    p.line(`branch '${name}' set up to track '${track}'.`);
  }
  p.err(`Switched to ${local ? '' : 'a new '}branch '${name}'\n`);
  if (local) p.out((await trackingText(repo, name)).replace(/\n\n$/, '\n'));
}

/** Puts files back from the index or a commit. */
async function restoreFiles(
  p: Proc,
  repo: Repo,
  specs: string[],
  from: string | null,
  input: { staged: boolean; worktree: boolean }
): Promise<number> {
  const index = await repo.index();
  const source = from
    ? await repo.tree(from)
    : input.staged
      ? await repo.tree((await repo.head()).sha)
      : indexTree(index);
  const match = matcher(p, repo, specs);
  for (const spec of specs) {
    const only = matcher(p, repo, [spec]);
    if (![...source.keys(), ...index.map((e) => e.path)].some(only))
      fail(`error: pathspec '${spec}' did not match any file(s) known to git`, 1);
  }
  const next = new Map(index.map((e) => [`${e.path}\0${e.stage}`, e]));
  let count = 0;
  for (const path of new Set([...source.keys(), ...index.map((e) => e.path)])) {
    if (!match(path)) continue;
    const entry = source.get(path);
    const old = next.get(`${path}\0${0}`);
    if (input.staged || from) for (const stage of [0, 1, 2, 3]) next.delete(`${path}\0${stage}`);
    if (entry && input.worktree) {
      const placed = await repo.checkoutFile(path, entry);
      next.set(`${path}\0${0}`, placed);
      count++;
    } else if (entry)
      next.set(
        `${path}\0${0}`,
        old?.sha === entry.sha ? old : { path, ...entry, size: 0, mtime: 0, stage: 0 }
      );
    else if (input.worktree && from) await repo.removeFile(path);
  }
  await repo.setIndex([...next.values()]);
  return count;
}

/** The same program with -q: only what goes wrong is told. */
const silent = (p: Proc): Proc =>
  Object.create(p, { err: { value: () => undefined }, line: { value: () => undefined } }) as Proc;
const checkout: Command = async (p, args, repo) => {
  const split = args.indexOf('--');
  const { opts, rest } = options(
    p,
    'b:B:fqt',
    {
      detach: 'detach',
      force: 'f',
      quiet: 'q',
      progress: 'progress',
      'orphan:': 'orphan',
      track: 't',
      ours: 'ours',
      theirs: 'theirs'
    },
    { args: split < 0 ? args : args.slice(0, split), status: 129 }
  );
  if (opts.q) p = silent(p);
  const specs = split < 0 ? [] : args.slice(split + 1);
  if (typeof opts.b === 'string' || typeof opts.B === 'string')
    return switchBranch(p, repo, (opts.b ?? opts.B) as string, {
      create: true,
      reset: !!opts.B,
      start: rest[0]
    });
  if (opts.ours || opts.theirs) {
    const index = await repo.index();
    for (const spec of [...rest, ...specs]) {
      const path = inRepo(p, repo, spec);
      const entry = index.find((e) => e.path === path && e.stage === (opts.ours ? 2 : 3));
      if (!entry) fail(`error: path '${path}' does not have ${opts.ours ? 'our' : 'their'} version`, 1);
      await repo.checkoutFile(path, entry as IndexEntry);
    }
    return p.err(`Updated ${plural(rest.length + specs.length, 'path')} from the index\n`);
  }
  if (opts.detach && !rest.length) rest.push('HEAD');
  if (split < 0 && rest.length) {
    const [name] = rest;
    // The place where we are already: only changed files are put back, and only with -f.
    if (rest.length === 1 && name === 'HEAD' && !opts.detach && !opts.f) return;
    if (rest.length === 1 && name === 'HEAD' && !opts.detach) {
      const { sha: here } = await repo.head();
      if (here) await repo.switchTo(here, true);
      return;
    }
    if (rest.length === 1 && !(await repo.resolve(name))) await seek(p, repo, name);
    if (rest.length === 1 && ((await repo.resolve(name)) || (await repo.ref(`refs/remotes/origin/${name}`))))
      return switchBranch(p, repo, name, { force: !!opts.f, detach: !!opts.detach });
    const sha = rest.length > 1 ? await repo.resolve(name) : null;
    specs.push(...(sha ? rest.slice(1) : rest));
    if (sha)
      return void p.err(
        `Updated ${plural(await restoreFiles(p, repo, specs, sha, { staged: true, worktree: true }), 'path')} from ${short(sha)}\n`
      );
  } else if (rest.length && specs.length) {
    const sha = await readName(p, repo, rest[0]);
    return void p.err(
      `Updated ${plural(await restoreFiles(p, repo, specs, sha, { staged: true, worktree: true }), 'path')} from ${short(sha)}\n`
    );
  }
  if (!specs.length) return status(p, ['-s'], repo);
  p.err(
    `Updated ${plural(await restoreFiles(p, repo, specs, null, { staged: false, worktree: true }), 'path')} from the index\n`
  );
};
const switchCommand: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'c:C:df',
    { 'create:': 'c', 'force-create:': 'C', detach: 'd', 'discard-changes': 'f' },
    { args, status: 129 }
  );
  const name = (opts.c ?? opts.C) as string | undefined;
  if (name) return switchBranch(p, repo, name, { create: true, reset: !!opts.C, start: rest[0] });
  if (!rest.length) fail('fatal: missing branch or commit argument');
  if (!opts.d && !(await repo.resolve(rest[0]))) await seek(p, repo, rest[0]);
  if (
    !opts.d &&
    !(await repo.ref(`refs/heads/${rest[0]}`)) &&
    !(await repo.ref(`refs/remotes/origin/${rest[0]}`))
  )
    fail(
      (await repo.resolve(rest[0]))
        ? `fatal: a branch is expected, got commit '${rest[0]}'\nhint: If you want to detach HEAD at the commit, try again with the --detach option.`
        : `fatal: invalid reference: ${rest[0]}`
    );
  return switchBranch(p, repo, rest[0], { detach: !!opts.d, force: !!opts.f });
};
const restore: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'SWs:',
    { staged: 'S', worktree: 'W', 'source:': 's' },
    { args: args.filter((a) => a !== '--'), status: 129 }
  );
  if (!rest.length) fail('fatal: you must specify path(s) to restore');
  await restoreFiles(p, repo, rest, typeof opts.s === 'string' ? await readName(p, repo, opts.s) : null, {
    staged: !!opts.S,
    worktree: !opts.S || !!opts.W
  });
};
const reset: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'q',
    { soft: 'soft', mixed: 'mixed', hard: 'hard', quiet: 'q' },
    { args: args.filter((a) => a !== '--'), status: 129 }
  );
  const head = await repo.head();
  const sha = rest.length ? await repo.resolve(rest[0]) : head.sha;
  const specs = rest.slice(rest.length && sha && !(await p.fs.exists(p.path(rest[0]))) ? 1 : 0);
  if (specs.length || (rest.length && !sha)) {
    if (opts.hard) fail('fatal: Cannot do hard reset with paths.');
    await restoreFiles(
      p,
      repo,
      specs.length ? specs : rest,
      specs.length && specs.length < rest.length ? sha : null,
      { staged: true, worktree: false }
    );
  } else {
    if (opts.hard) await repo.switchTo(sha, true);
    else if (!opts.soft) {
      const old = new Map((await repo.index()).map((e) => [e.path, e]));
      await repo.setIndex(
        [...(await repo.tree(sha))].map(([path, entry]) =>
          old.get(path)?.sha === entry.sha && !old.get(path)?.stage
            ? (old.get(path) as IndexEntry)
            : { path, ...entry, size: 0, mtime: 0, stage: 0 }
        )
      );
    }
    if (sha && sha !== head.sha)
      await repo.advance(sha, `reset: moving to ${rest[0]}`, await committer(p, repo));
    await repo.remove('MERGE_HEAD');
    if (opts.hard && sha)
      return p.line(`HEAD is now at ${short(sha)} ${subject((await repo.objects.commit(sha)).message)}`);
  }
  if (opts.soft || opts.q) return;
  const { unstaged } = await repo.status();
  if (unstaged.size)
    p.line(
      `Unstaged changes after reset:\n${[...unstaged].map(([path, letter]) => `${letter}\t${path}`).join('\n')}`
    );
};

/** Merges a commit into the work tree and index. Returns the paths left in conflict, or what stood in the way. */
async function threeWay(
  repo: Repo,
  input: { base: string | null; theirs: string; label: string }
): Promise<{ conflicts: string[]; messages: string[] }> {
  const head = await repo.head();
  const [base, ours, theirs] = [
    await repo.tree(input.base),
    await repo.tree(head.sha),
    await repo.tree(input.theirs)
  ];
  const state = await repo.status();
  const text = async (entry?: TreeEntry): Promise<string> =>
    entry ? textOf((await repo.objects.read(entry.sha)).data) : '';
  const next = new Map((await repo.index()).map((e) => [e.path, [e]]));
  const work: (() => Promise<void>)[] = [];
  const conflicts: string[] = [];
  const messages: string[] = [];
  const dirty: string[] = [];
  for (const path of [...new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])].sort()) {
    const [b, o, t] = [base.get(path), ours.get(path), theirs.get(path)];
    if (t?.sha === b?.sha || o?.sha === t?.sha) continue;
    if (state.staged.has(path) || state.unstaged.has(path) || (!o && state.untracked.includes(path)))
      dirty.push(path);
    if (o?.sha === b?.sha) {
      work.push(async () => {
        if (t) next.set(path, [await repo.checkoutFile(path, t)]);
        else {
          await repo.removeFile(path);
          next.delete(path);
        }
      });
      continue;
    }
    const stages = [b, o, t].flatMap((entry, i): IndexEntry[] =>
      entry ? [{ path, ...entry, size: 0, mtime: 0, stage: i + 1 }] : []
    );
    if (!o || !t) {
      conflicts.push(path);
      messages.push(
        `CONFLICT (modify/delete): ${path} deleted in ${o ? input.label : 'HEAD'} and modified in ${o ? 'HEAD' : input.label}.  Version ${o ? 'HEAD' : input.label} of ${path} left in tree.`
      );
      work.push(async () => {
        if (t) await repo.checkoutFile(path, t);
        next.set(path, stages);
      });
      continue;
    }
    const merged = mergeText(await text(b), await text(o), await text(t), ['HEAD', input.label]);
    messages.push(`Auto-merging ${path}`);
    if (merged.conflicts) {
      conflicts.push(path);
      messages.push(`CONFLICT (${b ? 'content' : 'add/add'}): Merge conflict in ${path}`);
    }
    work.push(async () => {
      if (merged.conflicts) {
        await repo.fs.save(repo.full(path), merged.text);
        next.set(path, stages);
      } else
        next.set(path, [
          await repo.checkoutFile(path, {
            mode: o.mode,
            sha: await repo.objects.write('blob', bytesOf(merged.text))
          })
        ]);
    });
  }
  if (dirty.length) fail(blockedText({ blocked: dirty, untracked: [] }, 'merge'), 1);
  for (const step of work) await step();
  await repo.setIndex([...next.values()].flat());
  return { conflicts, messages };
}

const merge: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'm:q',
    {
      abort: 'abort',
      'no-ff': 'noff',
      'ff-only': 'only',
      'message:': 'm',
      'no-edit': 'keep',
      squash: 'squash',
      continue: 'go',
      'no-commit': 'nocommit'
    },
    { args, status: 129 }
  );
  const head = await repo.head();
  if (opts.abort) {
    if (!(await repo.ref('MERGE_HEAD'))) fail('fatal: There is no merge to abort (MERGE_HEAD missing).');
    await repo.switchTo(head.sha, true);
    await repo.remove('MERGE_HEAD');
    return repo.remove('MERGE_MSG');
  }
  if (opts.go) return commit(p, [], repo);
  if (await repo.ref('MERGE_HEAD'))
    fail(
      'error: Merging is not possible because you have unmerged files.\nfatal: Exiting because of an unresolved conflict.'
    );
  const name =
    rest[0] ?? (await tracking(repo, head.branch))?.name ?? fail('fatal: No remote for the current branch.');
  const theirs = await repo.resolve(name);
  if (!theirs) return fail(`merge: ${name} - not something we can merge`, 1);
  return mergeCommit(p, repo, name, theirs, opts);
};
async function mergeCommit(
  p: Proc,
  repo: Repo,
  name: string,
  theirs: string,
  opts: Record<string, string | true>
): Promise<number | void> {
  const head = await repo.head();
  const who = await committer(p, repo);
  if (head.sha && (await repo.ancestors(head.sha)).has(theirs)) return p.line('Already up to date.');
  const changes = compare(await repo.tree(head.sha), await repo.tree(theirs));
  if (!head.sha || (!opts.noff && !opts.squash && (await repo.ancestors(theirs)).has(head.sha))) {
    const result = await repo.switchTo(theirs);
    if (head.sha) p.line(`Updating ${short(head.sha)}..${short(theirs)}`);
    if (result.blocked.length || result.untracked.length) fail(blockedText(result, 'merge'), 1);
    await repo.advance(theirs, `merge ${name}: Fast-forward`, who);
    return p.out(`Fast-forward\n${await statText(p, repo, changes)}${modeLines(changes)}`);
  }
  if (opts.only)
    fail(
      "hint: Diverging branches can't be fast-forwarded, you need to either:\nhint:\nhint: \tgit merge --no-ff\nhint:\nhint: or:\nhint:\nhint: \tgit rebase\nhint:\nfatal: Not possible to fast-forward, aborting."
    );
  const base = await repo.mergeBase(head.sha, theirs);
  if (!base) fail('fatal: refusing to merge unrelated histories');
  const by = await identity(p, repo, 'COMMITTER');
  const { conflicts, messages } = await threeWay(repo, { base, theirs, label: name });
  if (messages.length) p.line(messages.join('\n'));
  const remote = /^([^/]+)\/(.+)$/.exec(name);
  const message =
    typeof opts.m === 'string'
      ? opts.m
      : `Merge ${remote && (await repo.ref(`refs/remotes/${name}`)) ? 'remote-tracking ' : ''}branch '${name}'${head.branch && !/^(main|master)$/.test(head.branch) ? ` into ${head.branch}` : ''}`;
  if (opts.squash) return p.line('Squash commit -- not updating HEAD');
  await repo.put('MERGE_HEAD', `${theirs}\n`);
  await repo.put('MERGE_MSG', `${message}\n`);
  if (conflicts.length) {
    p.line('Automatic merge failed; fix conflicts and then commit the result.');
    return 1;
  }
  if (opts.nocommit) return p.line('Automatic merge went well; stopped before committing as requested');
  const sha = await repo.objects.writeCommit({
    tree: await repo.objects.writeTree(indexTree(await repo.index())),
    parents: [head.sha, theirs],
    author: by,
    committer: by,
    message
  });
  await repo.advance(sha, `merge ${name}: Merge made by the 'ort' strategy.`, who);
  await repo.remove('MERGE_HEAD');
  await repo.remove('MERGE_MSG');
  const made = compare(await repo.tree(head.sha), await repo.tree(sha));
  p.out(`Merge made by the 'ort' strategy.\n${await statText(p, repo, made)}${modeLines(made)}`);
}

/** Copies commits onto another base one by one. Stops at the first conflict and puts everything back. */
async function replay(
  p: Proc,
  repo: Repo,
  commits: Commit[],
  onto: string,
  verb: 'rebase' | 'cherry-pick'
): Promise<number> {
  const start = await repo.head();
  const by = await identity(p, repo, 'COMMITTER');
  if (verb === 'rebase') {
    const result = await repo.switchTo(onto);
    if (result.blocked.length || result.untracked.length)
      fail('error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.', 1);
    await repo.advance(onto, `rebase (start): checkout ${short(onto)}`, signature(by));
  }
  for (const c of commits) {
    const { conflicts, messages } = await threeWay(repo, {
      base: c.parents[0] ?? null,
      theirs: c.sha,
      label: `${short(c.sha)} (${subject(c.message)})`
    });
    if (conflicts.length) {
      p.line(messages.join('\n'));
      p.err(`error: could not apply ${short(c.sha)}... ${subject(c.message)}\n`);
      if (verb === 'cherry-pick') {
        await repo.put('CHERRY_PICK_HEAD', `${c.sha}\n`);
        await repo.put('MERGE_MSG', c.message);
        p.err(
          'hint: After resolving the conflicts, mark them with\nhint: "git add/rm <pathspec>", then run\nhint: "git commit"\n'
        );
        return 1;
      }
      await repo.switchTo(start.sha, true);
      if (start.sha) await repo.advance(start.sha, 'rebase (abort): returning', signature(by));
      p.err(
        `Rebase stopped and undone: use "git merge" to resolve the conflict in ${conflicts.join(', ')}.\n`
      );
      return 1;
    }
    const sha = await repo.objects.writeCommit({
      tree: await repo.objects.writeTree(indexTree(await repo.index())),
      parents: [(await repo.head()).sha as string],
      author: c.author,
      committer: by,
      message: c.message
    });
    await repo.advance(sha, `${verb}: ${subject(c.message)}`, signature(by));
    if (verb === 'cherry-pick')
      p.line(
        `[${start.branch ?? 'detached HEAD'} ${short(sha)}] ${subject(c.message)}\n Date: ${date(p, c.author)}`
      );
  }
  return 0;
}
const rebase: Command = async (p, args, repo) => {
  if (args[0]?.startsWith('-'))
    fail(
      args[0] === '--abort'
        ? 'fatal: No rebase in progress?'
        : `error: this git can rebase onto a branch, but not with '${args[0]}'`
    );
  const head = await repo.head();
  const name =
    args[0] ??
    (await tracking(repo, head.branch))?.name ??
    fail(
      `There is no tracking information for the current branch.\nPlease specify which branch you want to rebase against.`,
      1
    );
  const onto = await readName(p, repo, name);
  if (!head.sha) return;
  if ((await repo.ancestors(head.sha)).has(onto))
    return p.line(`Current branch ${head.branch} is up to date.`);
  const mine = (await repo.history([head.sha], Infinity, await repo.ancestors(onto)))
    .filter((c) => c.parents.length < 2)
    .reverse();
  const code = await replay(p, repo, mine, onto, 'rebase');
  if (!code) p.err(`Successfully rebased and updated refs/heads/${head.branch}.\n`);
  return code;
};
const cherryPick: Command = async (p, args, repo) => {
  if (!args.length) fail('usage: git cherry-pick <commit>...', 129);
  const commits: Commit[] = [];
  for (const name of args) commits.push(await repo.objects.commit(await readName(p, repo, name)));
  return replay(p, repo, commits, '', 'cherry-pick');
};
const revert: Command = async (p, args, repo) => {
  const [name] = args.filter((a) => !a.startsWith('-'));
  if (!name) fail('usage: git revert [--no-edit] <commit>', 129);
  const c = await repo.objects.commit(await readName(p, repo, name));
  const by = await identity(p, repo, 'COMMITTER');
  const parent = c.parents[0];
  if (!parent) return fail('fatal: cannot revert the first commit');
  const { conflicts, messages } = await threeWay(repo, {
    base: c.sha,
    theirs: parent,
    label: `parent of ${short(c.sha)} (${subject(c.message)})`
  });
  const message = `Revert "${subject(c.message)}"\n\nThis reverts commit ${c.sha}.`;
  if (conflicts.length) {
    p.line(messages.join('\n'));
    await repo.put('MERGE_MSG', message);
    return fail(`error: could not revert ${short(c.sha)}... ${subject(c.message)}`, 1);
  }
  const head = await repo.head();
  const sha = await repo.objects.writeCommit({
    tree: await repo.objects.writeTree(indexTree(await repo.index())),
    parents: [head.sha as string],
    author: by,
    committer: by,
    message
  });
  await repo.advance(sha, `revert: ${subject(message)}`, signature(by));
  p.out(
    `[${head.branch ?? 'detached HEAD'} ${short(sha)}] ${subject(message)}\n${await statText(p, repo, compare(await repo.tree(head.sha), await repo.tree(sha)), 'summary')}`
  );
};

const remote: Command = async (p, args, repo) => {
  const [verb, name, url] = args.filter((a) => a !== '-v' && a !== '--verbose');
  const config = await repo.config();
  const remotes = Object.keys(config)
    .filter((k) => k.startsWith('remote.'))
    .map((k) => k.slice(7));
  const need = (): void => void (remotes.includes(name) || fail(`error: No such remote '${name}'`, 2));
  switch (verb) {
    case undefined:
      for (const r of remotes)
        p.out(
          args.length
            ? `${r}\t${config[`remote.${r}`].url} (fetch)\n${r}\t${config[`remote.${r}`].url} (push)\n`
            : `${r}\n`
        );
      return;
    case 'add':
      if (!name || !url) fail('usage: git remote add [<options>] <name> <url>', 129);
      if (remotes.includes(name)) fail(`error: remote ${name} already exists.`, 3);
      return repo.configure(
        (c) => void (c[`remote.${name}`] = { url, fetch: `+refs/heads/*:refs/remotes/${name}/*` })
      );
    case 'remove':
    case 'rm':
      need();
      for (const { name: ref } of await repo.refs(`refs/remotes/${name}/`))
        await repo.remove(`refs/remotes/${name}/${ref}`);
      return repo.configure((c) => {
        delete c[`remote.${name}`];
        for (const key of Object.keys(c))
          if (key.startsWith('branch.') && c[key].remote === name) delete c[key];
      });
    case 'set-url':
      need();
      return repo.configure((c) => void (c[`remote.${name}`].url = url));
    case 'get-url':
      need();
      return p.line(config[`remote.${name}`].url);
    case 'rename':
      need();
      return repo.configure((c) => {
        c[`remote.${url}`] = { ...c[`remote.${name}`], fetch: `+refs/heads/*:refs/remotes/${url}/*` };
        delete c[`remote.${name}`];
      });
    case 'show': {
      need();
      const branches = (await repo.refs(`refs/remotes/${name}/`)).map((r) => `    ${r.name} tracked`);
      return p.line(
        `* remote ${name}\n  Fetch URL: ${config[`remote.${name}`].url}\n  Push  URL: ${config[`remote.${name}`].url}\n  Remote branch${branches.length === 1 ? '' : 'es'}:\n${branches.join('\n')}`
      );
    }
    default:
      fail(`error: unknown subcommand: \`${verb}'\nusage: git remote [-v | --verbose]`, 129);
  }
};

async function remoteUrl(repo: Repo, name: string): Promise<string> {
  const url = (await repo.config())[`remote.${name}`]?.url;
  if (url) return url;
  if (/[:/]/.test(name)) return name;
  return fail(
    `fatal: '${name}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`
  );
}
async function fetchAll(p: Proc, repo: Repo, name: string, branch?: string): Promise<void> {
  const url = await remoteUrl(repo, name);
  const moved = await fetchRemote(p, repo, name, url, { branch });
  if (!moved.length) return;
  const width = Math.max(10, ...moved.map((m) => m.branch.length));
  p.err(
    `From ${url
      .replace(/^(https?:\/\/)[^@/]*@/, '$1')
      .replace(/\.git$/, '')
      .replace(
        /^https?:\/\//,
        'https://'
      )}\n${moved.map((m) => (m.from ? `   ${short(m.from)}..${short(m.to)}  ${m.branch.padEnd(width)} -> ${name}/${m.branch}` : ` * [new branch]      ${m.branch.padEnd(width)} -> ${name}/${m.branch}`)).join('\n')}\n`
  );
}
const defaultRemote = async (repo: Repo): Promise<string> => {
  const { branch: name } = await repo.head();
  const config = await repo.config();
  return (
    config[`branch.${name}`]?.remote ??
    (config['remote.origin']
      ? 'origin'
      : (Object.keys(config)
          .find((k) => k.startsWith('remote.'))
          ?.slice(7) ?? 'origin'))
  );
};
const fetchCommand: Command = async (p, args, repo) => {
  const [name = await defaultRemote(repo), ...specs] = args.filter((a) => !a.startsWith('-'));
  const named = specs
    .map((spec) => spec.replace(/^\+|:.*$/g, ''))
    .filter((spec) => !spec.startsWith('refs/pr/'));
  for (const branch of named.length ? named : [undefined]) await fetchAll(p, repo, name, branch);
  for (const spec of specs) {
    const [, from, into] = /^\+?(refs\/pr\/\d+)(?::(?:refs\/heads\/)?(.+))?$/.exec(spec) ?? [];
    if (!from) continue;
    const url = await remoteUrl(repo, name);
    const address = parseUrl(url);
    const sha = address && isHub(address) && (await fetchHubPull(p, repo, address, name, from));
    if (!sha) return fail(`fatal: couldn't find remote ref ${from}`);
    await repo.setRef('FETCH_HEAD', sha);
    if (into) await repo.setRef(`refs/heads/${into}`, sha);
    p.err(
      `From ${url.replace(/^(https?:\/\/)[^@/]*@/, '$1')}\n * ${into ? '[new ref]  ' : 'branch     '}       ${from} -> ${into ?? 'FETCH_HEAD'}\n`
    );
  }
};
const pull: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'rq',
    { rebase: 'r', 'ff-only': 'only', 'no-rebase': 'merge', 'no-edit': 'keep', ff: 'ff' },
    { args, status: 129 }
  );
  const head = await repo.head();
  const name = rest[0] ?? (await defaultRemote(repo));
  const up = (await repo.config())[`branch.${head.branch}`];
  const wanted = rest[1] ?? up?.merge?.replace('refs/heads/', '');
  await fetchAll(p, repo, name, wanted);
  if (!wanted)
    fail(
      `There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\nSee git-pull(1) for details.\n\n    git pull <remote> <branch>\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=${name}/<branch> ${head.branch}\n`,
      1
    );
  const ref = `${name}/${wanted}`;
  const sha = await repo.ref(`refs/remotes/${ref}`);
  if (!sha) return fail(`fatal: couldn't find remote ref ${wanted}`, 1);
  const apart =
    head.sha && !(await repo.ancestors(head.sha)).has(sha) && !(await repo.ancestors(sha)).has(head.sha);
  const byRebase = opts.r || (await setting(p, repo, 'pull.rebase')) === 'true';
  if (
    apart &&
    !byRebase &&
    !opts.merge &&
    !opts.only &&
    (await setting(p, repo, 'pull.rebase')) === undefined
  )
    fail(
      'hint: You have divergent branches and need to specify how to reconcile them.\nhint: You can do so by running one of the following commands sometime before\nhint: your next pull:\nhint:\nhint:   git config pull.rebase false  # merge\nhint:   git config pull.rebase true   # rebase\nhint:   git config pull.ff only       # fast-forward only\nhint:\nhint: You can replace "git config" with "git config --global" to set a default\nhint: preference for all repositories. You can also pass --rebase, --no-rebase,\nhint: or --ff-only on the command line to override the configured default per\nhint: invocation.\nfatal: Need to specify how to reconcile divergent branches.'
    );
  if (byRebase && apart) return rebase(p, [ref], repo);
  return mergeCommit(p, repo, ref, sha, opts);
};
const push: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'ufdq',
    { 'set-upstream': 'u', force: 'f', 'force-with-lease': 'f', delete: 'd', tags: 'tags', all: 'all' },
    { args, status: 129 }
  );
  const head = await repo.head();
  const name = rest[0] ?? (await defaultRemote(repo));
  const config = await repo.config();
  if (!rest.length && !Object.keys(config).some((k) => k.startsWith('remote.')))
    fail(
      'fatal: No configured push destination.\nEither specify the URL from the command-line or configure a remote repository using\n\n    git remote add <name> <url>\n\nand then push using the remote name\n\n    git push <name>\n'
    );
  const url = await remoteUrl(repo, name);
  const specs = rest.slice(1);
  if (!specs.length) {
    if (!head.branch)
      return fail(
        `fatal: You are not currently on a branch.\nTo push the history leading to the current (detached HEAD)\nstate now, use\n\n    git push ${name} HEAD:<name-of-remote-branch>\n`
      );
    if (
      !config[`branch.${head.branch}`]?.merge &&
      !opts.u &&
      (await setting(p, repo, 'push.autoSetupRemote')) !== 'true' &&
      !opts.all
    )
      return fail(
        `fatal: The current branch ${head.branch} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream ${name} ${head.branch}\n\nTo have this happen automatically for branches without a tracking\nupstream, see 'push.autoSetupRemote' in 'git help config'.\n`
      );
    specs.push(...(opts.all ? (await repo.branches()).map((b) => b.name) : [head.branch]));
  }
  for (const raw of specs) {
    const force = !!opts.f || raw.startsWith('+');
    const [from, to = from] = raw.replace(/^\+/, '').split(':');
    const target = (to === 'HEAD' ? (head.branch ?? '') : to).replace('refs/heads/', '');
    const deleting = !!opts.d || !from;
    const sha = deleting ? null : await repo.resolve(from);
    if (!deleting && !sha)
      fail(`error: src refspec ${from} does not match any\nerror: failed to push some refs to '${url}'`, 1);
    const { from: old } = await pushRemote(p, repo, { url, local: from, branch: target, sha, force, name });
    const plain = url.replace(/^(https?:\/\/)[^@/]*@/, '$1');
    if (deleting) {
      p.err(`To ${plain}\n - [deleted]         ${target}\n`);
      await repo.remove(`refs/remotes/${name}/${target}`);
      continue;
    }
    if (old === sha) p.err('Everything up-to-date\n');
    else
      p.err(
        `To ${plain}\n${!old ? ` * [new branch]      ${from} -> ${target}` : force && !((await repo.objects.has(old)) && (await repo.ancestors(sha as string)).has(old)) ? ` + ${short(old)}...${short(sha as string)} ${from} -> ${target} (forced update)` : `   ${short(old)}..${short(sha as string)}  ${from} -> ${target}`}\n`
      );
    if (config[`remote.${name}`]) {
      await repo.setRef(`refs/remotes/${name}/${target}`, sha as string);
      if (opts.u || (!config[`branch.${from}`]?.merge && specs.length === 1 && !rest[1])) {
        await repo.configure(
          (c) =>
            void (c[`branch.${from === 'HEAD' ? head.branch : from}`] = {
              remote: name,
              merge: `refs/heads/${target}`
            })
        );
        p.line(`branch '${from === 'HEAD' ? head.branch : from}' set up to track '${name}/${target}'.`);
      }
    }
  }
};

const configCommand = async (p: Proc, args: string[]): Promise<number | void> => {
  const { opts, rest } = options(
    p,
    'le',
    {
      global: 'global',
      local: 'local',
      system: 'system',
      list: 'l',
      unset: 'unset',
      get: 'get',
      'show-origin': 'origin',
      edit: 'e'
    },
    { args, status: 129 }
  );
  const repo = await Repo.of(p);
  if (opts.l) {
    const print = (config: ReturnType<typeof parseConfig>): void =>
      Object.entries(config).forEach(([s, values]) =>
        Object.entries(values).forEach(([k, v]) => p.line(`${s}.${k}=${v}`))
      );
    if (!opts.local) print(await globalConfig(p));
    if (repo && !opts.global) print(await repo.config());
    return;
  }
  const file = opts.global ? globalPath(p) : repo ? `${repo.dir}/config` : null;
  if (opts.e) return p.exec([p.env.EDITOR || 'nano', file ?? fail('fatal: not in a git directory')]);
  const [name, value] = rest;
  if (!name) fail('usage: git config [<options>]', 129);
  if (!name.includes('.')) fail(`error: key does not contain a section: ${name}`, 1);
  if (value === undefined && !opts.unset) {
    const found = opts.global ? await setting(p, null, name) : await setting(p, repo, name);
    return found === undefined ? 1 : p.line(found);
  }
  if (!file) return fail('fatal: not in a git directory');
  const config = parseConfig(await p.fs.readText(file).catch(() => ''));
  const at = name.lastIndexOf('.');
  const first = name.indexOf('.');
  const section =
    first === at
      ? name.slice(0, at).toLowerCase()
      : `${name.slice(0, first).toLowerCase()}${name.slice(first, at)}`;
  const key = name.slice(at + 1).toLowerCase();
  if (opts.unset) {
    if (config[section]?.[key] === undefined) return 5;
    delete config[section][key];
  } else (config[section] ??= {})[key] = value;
  await p.fs.save(file, printConfig(config));
};

const rm: Command = async (p, args, repo) => {
  const { opts, rest } = options(p, 'rfq', { cached: 'cached', force: 'f' }, { args, status: 129 });
  const index = await repo.index();
  const state = await repo.status();
  for (const spec of rest) {
    const match = matcher(p, repo, [spec]);
    const hits = index.filter((e) => match(e.path));
    if (!hits.length) fail(`fatal: pathspec '${spec}' did not match any files`);
    if (!opts.r && !hits.some((h) => h.path === inRepo(p, repo, spec)) && !/[*?[]/.test(spec))
      fail(`fatal: not removing '${spec}' recursively without -r`);
    const risky =
      opts.f || opts.cached
        ? []
        : hits.filter((h) => state.staged.has(h.path) || state.unstaged.get(h.path) === 'M');
    if (risky.length)
      fail(
        `error: the following file${risky.length === 1 ? ' has' : 's have'} local modifications:\n${risky.map((r) => `    ${r.path}`).join('\n')}\n(use --cached to keep the file, or -f to force removal)`,
        1
      );
  }
  const match = matcher(p, repo, rest);
  if (!rest.length) return fail('fatal: No pathspec was given. Which files should I remove?');
  for (const entry of index.filter((e) => match(e.path))) {
    if (!opts.cached) await repo.removeFile(entry.path);
    if (!opts.q) p.line(`rm '${entry.path}'`);
  }
  await repo.setIndex(index.filter((e) => !match(e.path)));
};
const mv: Command = async (p, args, repo) => {
  const [from, to] = args.filter((a) => !a.startsWith('-'));
  if (!from || !to) fail('usage: git mv [<options>] <source>... <destination>', 129);
  const source = inRepo(p, repo, from);
  const index = await repo.index();
  if (!index.some((e) => e.path === source || e.path.startsWith(`${source}/`)))
    fail(`fatal: not under version control, source=${from}, destination=${to}`);
  let target = p.path(to);
  if (await p.fs.isDir(target)) target = `${target}/${basename(p.path(from))}`;
  else if (await p.fs.exists(target)) fail(`fatal: destination exists, source=${from}, destination=${to}`);
  if (!(await p.fs.isDir(dirname(target))))
    fail(`fatal: renaming '${from}' failed: No such file or directory`);
  await p.fs.rename(p.path(from), target);
  const goal = inRepo(p, repo, target);
  await repo.setIndex(
    index.map((e) =>
      e.path === source || e.path.startsWith(`${source}/`)
        ? { ...e, path: goal + e.path.slice(source.length), mtime: 0 }
        : e
    )
  );
};

const stash: Command = async (p, args, repo) => {
  const [verb = 'push', ...rest] = args[0]?.startsWith('-') ? ['push', ...args] : args;
  const head = await repo.head();
  const all = await repo.stashes();
  const at = Number(/\d+/.exec(rest[0] ?? '')?.[0] ?? 0);
  const drop = async (): Promise<void> => {
    const lines = ((await repo.text('logs/refs/stash')) ?? '').split('\n').filter(Boolean);
    const [gone] = lines.splice(lines.length - 1 - at, 1);
    await repo.put('logs/refs/stash', lines.map((l) => `${l}\n`).join(''));
    if (lines.length) await repo.setRef('refs/stash', lines[lines.length - 1].split(' ')[1]);
    else await repo.remove('refs/stash');
    p.line(`Dropped refs/stash@{${at}} (${gone.split(' ')[1]})`);
  };
  if (verb === 'push' || verb === 'save') {
    const { opts, rest: words } = options(
      p,
      'um:k',
      { 'include-untracked': 'u', 'message:': 'm', 'keep-index': 'k' },
      { args: rest, status: 129 }
    );
    if (!head.sha) return fail('You do not have the initial commit yet', 1);
    const state = await repo.status();
    if (!state.staged.size && !state.unstaged.size && !(opts.u && state.untracked.length))
      return p.line('No local changes to save');
    const index = await repo.index();
    const by = await identity(p, repo, 'COMMITTER');
    const { files } = await repo.workFiles(new Set(index.map((e) => e.path)));
    const tree = new Map<string, TreeEntry>();
    for (const path of [...index.map((e) => e.path), ...(opts.u ? state.untracked : [])]) {
      const stat = files.get(path);
      if (stat) tree.set(path, await repo.entryFor(path, stat).then(({ mode, sha }) => ({ mode, sha })));
    }
    const where = `${head.branch ?? '(no branch)'}: ${short(head.sha)} ${subject((await repo.objects.commit(head.sha)).message)}`;
    const text = typeof opts.m === 'string' ? opts.m : verb === 'save' ? words.join(' ') : '';
    const message = text ? `On ${head.branch ?? '(no branch)'}: ${text}` : `WIP on ${where}`;
    const staged = await repo.objects.writeCommit({
      tree: await repo.objects.writeTree(indexTree(index)),
      parents: [head.sha],
      author: by,
      committer: by,
      message: `index on ${where}`
    });
    const sha = await repo.objects.writeCommit({
      tree: await repo.objects.writeTree(tree),
      parents: [head.sha, staged],
      author: by,
      committer: by,
      message
    });
    await repo.put(
      'logs/refs/stash',
      `${(await repo.text('logs/refs/stash')) ?? ''}${(await repo.ref('refs/stash')) ?? '0'.repeat(40)} ${sha} ${signature(by)}\t${message}\n`
    );
    await repo.setRef('refs/stash', sha);
    if (opts.u) for (const path of state.untracked) await repo.removeFile(path);
    await repo.switchTo(head.sha, true);
    return p.line(`Saved working directory and index state ${message}`);
  }
  if (verb === 'list') return all.forEach((s, i) => p.line(`stash@{${i}}: ${s.message}`));
  if (verb === 'clear') {
    await repo.remove('refs/stash');
    return repo.remove('logs/refs/stash');
  }
  if (!all[at])
    return fail(all.length ? `error: stash@{${at}} is not a valid reference` : 'No stash entries found.', 1);
  if (verb === 'drop') return drop();
  const saved = await repo.objects.commit(all[at].sha);
  if (verb === 'show')
    return p.out(
      rest.includes('-p')
        ? await patch(
            p,
            repo,
            compare(await repo.tree(saved.parents[0]), await repo.objects.flatten(saved.tree))
          )
        : await statText(
            p,
            repo,
            compare(await repo.tree(saved.parents[0]), await repo.objects.flatten(saved.tree))
          )
    );
  if (verb !== 'pop' && verb !== 'apply')
    return fail(
      `fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${verb}'`
    );
  const { conflicts, messages } = await threeWay(repo, {
    base: saved.parents[0],
    theirs: saved.sha,
    label: 'Stashed changes'
  });
  if (messages.length) p.line(messages.join('\n'));
  if (!conflicts.length) {
    // The changes come back unstaged, new files excepted.
    const tree = await repo.tree(head.sha);
    await repo.setIndex(
      (await repo.index()).map((e) =>
        tree.has(e.path) && tree.get(e.path)?.sha !== e.sha
          ? { ...e, ...(tree.get(e.path) as TreeEntry), mtime: 0 }
          : e
      )
    );
  }
  await status(p, [], repo);
  if (conflicts.length) {
    p.line('The stash entry is kept in case you need it again.');
    return 1;
  }
  if (verb === 'pop') await drop();
};
const tag: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'am:dln:f',
    { annotate: 'a', 'message:': 'm', delete: 'd', list: 'l', force: 'f' },
    { args, status: 129 }
  );
  if (!rest.length || opts.l)
    return (await repo.refs('refs/tags/'))
      .filter((t) => !rest[0] || globToRegex(rest[0]).test(t.name))
      .forEach((t) => p.line(t.name));
  if (opts.d) {
    for (const name of rest) {
      const sha = (await repo.ref(`refs/tags/${name}`)) ?? fail(`error: tag '${name}' not found.`, 1);
      await repo.remove(`refs/tags/${name}`);
      p.line(`Deleted tag '${name}' (was ${short(sha)})`);
    }
    return;
  }
  const [name, at = 'HEAD'] = rest;
  if (!opts.f && (await repo.ref(`refs/tags/${name}`))) fail(`fatal: tag '${name}' already exists`);
  if (!validBranch(name)) fail(`fatal: '${name}' is not a valid tag name.`);
  const sha = await readName(p, repo, at);
  if (!opts.a && opts.m === undefined) return repo.setRef(`refs/tags/${name}`, sha);
  const message =
    typeof opts.m === 'string'
      ? opts.m
      : await editMessage(p, repo, '', `Write a message for tag:\n  ${name}`);
  if (!message) fail('fatal: no tag message?');
  await repo.setRef(
    `refs/tags/${name}`,
    await repo.objects.write(
      'tag',
      bytesOf(
        `object ${sha}\ntype commit\ntag ${name}\ntagger ${signature(await identity(p, repo, 'COMMITTER'))}\n\n${message}\n`
      )
    )
  );
};
const revParse: Command = async (p, args, repo) => {
  for (const arg of args) {
    if (arg === '--show-toplevel') p.line(repo.root);
    else if (arg === '--git-dir') p.line(repo.dir === `${p.cwd}/.git` ? '.git' : repo.dir);
    else if (arg === '--absolute-git-dir' || arg === '--git-common-dir') p.line(repo.dir);
    else if (arg === '--show-prefix')
      p.line(p.cwd === repo.root ? '' : `${p.cwd.slice(repo.root.length + 1)}/`);
    else if (arg === '--show-cdup') p.line('../'.repeat(p.cwd.slice(repo.root.length).split('/').length - 1));
    else if (arg === '--is-inside-work-tree') p.line('true');
    else if (
      arg === '--is-inside-git-dir' ||
      arg === '--is-bare-repository' ||
      arg === '--is-shallow-repository'
    )
      p.line('false');
    else if (arg === '--abbrev-ref') continue;
    else if (/^--(short|verify)/.test(arg)) continue;
    else if (args.includes('--abbrev-ref'))
      p.line(arg === 'HEAD' ? ((await repo.head()).branch ?? 'HEAD') : arg);
    else
      p.line(
        args.some((a) => a.startsWith('--short'))
          ? short(await readName(p, repo, arg))
          : await readName(p, repo, arg)
      );
  }
};
const lsFiles: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'som',
    { others: 'o', stage: 's', modified: 'm', 'exclude-standard': 'x' },
    { args, status: 129 }
  );
  const match = matcher(p, repo, rest.length ? rest : p.cwd === repo.root ? [] : ['.']);
  if (opts.o || opts.m) {
    const state = await repo.status();
    return (opts.o ? state.untracked : [...state.unstaged.keys()])
      .filter(match)
      .forEach((path) => p.line(shown(p, repo, path)));
  }
  for (const e of await repo.index())
    if (match(e.path)) p.line(opts.s ? `${e.mode} ${e.sha} ${e.stage}\t${e.path}` : shown(p, repo, e.path));
};
const revList: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'n:',
    { count: 'count', all: 'all', 'max-count:': 'n' },
    { args, status: 129 }
  );
  const starts = opts.all ? await Promise.all((await repo.refs('refs/heads/')).map((r) => r.sha)) : [];
  let hidden = new Set<string>();
  for (const name of rest) {
    const [from, to] = name.includes('..') ? name.split('..') : ['', name];
    if (from || name.startsWith('^'))
      hidden = await repo.ancestors(await readName(p, repo, from || name.slice(1)));
    if (!name.startsWith('^')) starts.push(await readName(p, repo, to || 'HEAD'));
  }
  if (!starts.length) fail('usage: git rev-list [<options>] <commit>... [--] [<path>...]', 129);
  const found = await repo.history(starts, opts.n ? Number(opts.n) : Infinity, hidden);
  if (opts.count) p.line(String(found.length));
  else for (const c of found) p.line(c.sha);
};
const describe: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    '',
    { tags: 'tags', always: 'always', 'dirty?': 'dirty', 'abbrev:': 'abbrev', long: 'long' },
    { args, status: 129 }
  );
  const start = await readName(p, repo, rest[0] ?? 'HEAD');
  const tags = new Map<string, string>();
  for (const { name } of await repo.refs('refs/tags/'))
    tags.set((await repo.resolve(`refs/tags/${name}`)) ?? '', name);
  const line = await repo.history([start]);
  const at = line.findIndex((c) => tags.has(c.sha));
  if (at < 0 && !opts.always) fail('fatal: No names found, cannot describe anything.');
  const state = opts.dirty ? await repo.status() : null;
  const name =
    at < 0 ? short(start) : `${tags.get(line[at].sha)}${at || opts.long ? `-${at}-g${short(start)}` : ''}`;
  p.line(name + (state && state.staged.size + state.unstaged.size ? '-dirty' : ''));
};
async function hashFiles(p: Proc, args: string[]): Promise<void> {
  const { opts, rest } = options(p, 'wt:', { stdin: 'stdin' }, { args, status: 129 });
  if (opts.stdin) p.line((await hashObject('blob', await p.stdin.bytes())).sha);
  for (const name of rest) {
    const data = await p.fs
      .read(p.path(name))
      .catch(() => fail(`fatal: could not open '${name}' for reading: No such file or directory`));
    p.line((await hashObject('blob', data)).sha);
  }
}
/** Every object is a file of its own here and stays one: there is nothing to pack. */
const gc: Command = async (p, args) => {
  options(
    p,
    'q',
    { auto: 'auto', aggressive: 'a', 'prune?': 'p', 'no-prune': 'n', quiet: 'q', force: 'f' },
    { args, status: 129 }
  );
};
const reflog: Command = async (p, args, repo) => {
  if (args[0] === 'expire' || args[0] === 'delete') {
    if (args.some((a) => /^--expire(-unreachable)?=(now|all)$/.test(a))) await repo.put('logs/HEAD', '');
    return;
  }
  const lines = ((await repo.text('logs/HEAD')) ?? '').split('\n').filter(Boolean).reverse();
  const names = await decorations(repo);
  await page(
    p,
    lines
      .map(
        (l, i) =>
          `${paint(p, '33', l.slice(41, 48))}${decorate(p, names.get(l.slice(41, 81)))} HEAD@{${i}}: ${l.slice(l.indexOf('\t') + 1)}\n`
      )
      .join('')
  );
};
const catFile: Command = async (p, args, repo) => {
  const [mode, name] = args;
  const file = /^([^:]*):(.+)$/.exec(name ?? '');
  const sha = file
    ? (await repo.tree(await readName(p, repo, file[1] || 'HEAD'))).get(file[2])?.sha
    : await repo.resolve(name ?? '');
  if (!sha) return fail(`fatal: Not a valid object name ${name ?? ''}`);
  const object = await repo.objects.read(sha);
  if (mode === '-t') return p.line(object.type);
  if (mode === '-s') return p.line(String(object.data.length));
  if (object.type !== 'tree') return void p.stdout.write(object.data);
  for (const [entry, { mode: m, sha: s }] of parseTree(object.data))
    p.line(`${m.padStart(6, '0')} ${m === '40000' ? 'tree' : 'blob'} ${s}\t${entry}`);
};
const clean: Command = async (p, args, repo) => {
  const { opts, rest } = options(p, 'fdnxq', { force: 'f', 'dry-run': 'n' }, { args, status: 129 });
  if (!opts.f && !opts.n) fail('fatal: clean.requireForce is true and -f not given: refusing to clean');
  const state = await repo.status();
  const match = matcher(p, repo, rest);
  for (const path of [...(await foldUntracked(repo, state)), ...(opts.x ? state.ignored : [])].filter(
    match
  )) {
    if (path.endsWith('/') && !opts.d) continue;
    p.line(`${opts.n ? 'Would remove' : 'Removing'} ${shown(p, repo, path)}`);
    if (!opts.n) await p.fs.rm(repo.full(path.replace(/\/$/, '')));
  }
};
const blame: Command = async (p, args, repo) => {
  const [name] = args.filter((a) => !a.startsWith('-'));
  if (!name) fail('usage: git blame [<options>] <file>', 129);
  const path = inRepo(p, repo, name);
  const head = await repo.head();
  if (!head.sha || !(await repo.tree(head.sha)).has(path))
    return fail(`fatal: no such path '${path}' in HEAD`);
  const load = async (sha: string | undefined): Promise<string[] | null> => {
    const entry = sha ? (await repo.tree(sha)).get(path) : undefined;
    return entry ? splitLines(textOf((await repo.objects.read(entry.sha)).data)) : null;
  };
  const lines = (await load(head.sha)) as string[];
  const owner: (Commit | undefined)[] = lines.map(() => undefined);
  let at = await repo.objects.commit(head.sha);
  let map = lines.map((_, i) => i);
  let text = lines;
  for (;;) {
    const parent = at.parents[0];
    const old = await load(parent);
    const kept = new Map<number, number>();
    if (old) {
      let [a, b] = [0, 0];
      for (const { op } of editScript(old, text)) {
        if (op === ' ') kept.set(b, a);
        if (op !== '+') a++;
        if (op !== '-') b++;
      }
    }
    map = map.map((pos, i) => {
      if (pos < 0) return pos;
      const next = kept.get(pos);
      if (next === undefined) owner[i] = at;
      return next ?? -1;
    });
    if (!old || map.every((m) => m < 0)) break;
    text = old;
    at = await repo.objects.commit(parent);
  }
  const wide = Math.max(...owner.map((o) => o?.author.name.length ?? 0));
  await page(
    p,
    lines
      .map((l, i) => {
        const c = owner[i] as Commit;
        return `${c.parents.length ? c.sha.slice(0, 8) : `^${c.sha.slice(0, 7)}`} (${c.author.name.padEnd(wide)} ${date(p, c.author, 'iso')} ${String(i + 1).padStart(String(lines.length).length)}) ${l}\n`;
      })
      .join('')
  );
};
const shortlog: Command = async (p, args, repo) => {
  const { sha } = await repo.head();
  const people = new Map<string, string[]>();
  for (const c of sha ? await repo.history([sha]) : [])
    people.set(c.author.name, [...(people.get(c.author.name) ?? []), subject(c.message)]);
  const rows = [...people].sort((a, b) =>
    args.some((x) => /^-\w*n/.test(x)) ? b[1].length - a[1].length : a[0] < b[0] ? -1 : 1
  );
  for (const [name, list] of rows)
    p.out(
      args.some((x) => /^-\w*s/.test(x))
        ? `${String(list.length).padStart(6)}\t${name}\n`
        : `${name} (${list.length}):\n${list
            .reverse()
            .map((l) => `      ${l}\n`)
            .join('')}\n`
    );
};

const COMMANDS: Record<string, Command> = {
  add,
  stage: add,
  status,
  commit,
  log,
  show,
  diff,
  branch,
  checkout,
  switch: switchCommand,
  restore,
  reset,
  merge,
  rebase,
  'cherry-pick': cherryPick,
  revert,
  remote,
  fetch: fetchCommand,
  pull,
  push,
  rm,
  mv,
  stash,
  tag,
  'rev-parse': revParse,
  'ls-files': lsFiles,
  reflog,
  gc,
  'rev-list': revList,
  describe,
  'cat-file': catFile,
  clean,
  blame,
  shortlog
};
const lsRemote = async (p: Proc, args: string[]): Promise<number | void> => {
  const { opts, rest } = options(
    p,
    'htq',
    { heads: 'h', branches: 'h', tags: 't', quiet: 'q', refs: 'r', 'exit-code': 'e', symref: 's' },
    { args, status: 129 }
  );
  const [where, ...wanted] = rest;
  const repo = await Repo.of(p);
  if (!where && !repo) fail('fatal: No remote configured to list refs from.');
  const url = repo ? await remoteUrl(repo, where ?? (await defaultRemote(repo))) : (where as string);
  if (!where && !opts.q) p.err(`From ${url.replace(/^(https?:\/\/)[^@/]*@/, '$1')}\n`);
  const lines = (await listRemote(p, repo, url)).filter(
    ({ name }) =>
      (!(opts.h || opts.r) || name !== 'HEAD') &&
      (!opts.t || opts.h) &&
      (!wanted.length || wanted.some((w) => name === w || name.endsWith(`/${w}`)))
  );
  for (const { sha, name } of lines) p.line(`${sha}\t${name}`);
  if (!lines.length && opts.e) return 2;
};
const ANYWHERE: Record<string, (p: Proc, args: string[]) => Promise<number | void>> = {
  'ls-remote': lsRemote,
  init,
  clone,
  config: configCommand,
  'hash-object': hashFiles
};
const USAGE = `usage: git [-v | --version] [-h | --help] [-C <path>] [-c <name>=<value>]
           <command> [<args>]

These are common Git commands used in various situations:

start a working area (see also: git help tutorial)
   clone     Clone a repository into a new directory
   init      Create an empty Git repository or reinitialize an existing one

work on the current change (see also: git help everyday)
   add       Add file contents to the index
   mv        Move or rename a file, a directory, or a symlink
   restore   Restore working tree files
   rm        Remove files from the working tree and from the index

examine the history and state (see also: git help revisions)
   diff      Show changes between commits, commit and working tree, etc
   log       Show commit logs
   show      Show various types of objects
   status    Show the working tree status

grow, mark and tweak your common history
   branch    List, create, or delete branches
   commit    Record changes to the repository
   merge     Join two or more development histories together
   rebase    Reapply commits on top of another base tip
   reset     Reset current HEAD to the specified state
   switch    Switch branches
   tag       Create, list, delete or verify a tag object signed with GPG

collaborate (see also: git help workflows)
   fetch     Download objects and refs from another repository
   pull      Fetch from and integrate with another repository or a local branch
   push      Update remote refs along with associated objects`;

function closest(word: string): string[] {
  const distance = (a: string, b: string): number => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++)
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  };
  return [...Object.keys(COMMANDS), ...Object.keys(ANYWHERE)].filter((c) => distance(word, c) <= 2);
}

export const git: Program = async (p) => {
  let { args } = p;
  let proc = p;
  while (args[0]?.startsWith('-')) {
    const [flag] = args;
    if (flag === '--version' || flag === '-v') return p.line('git version 2.43.0');
    if (flag === '-C') {
      const cwd = proc.path(args[1] ?? '.');
      if (!(await p.fs.isDir(cwd))) fail(`fatal: cannot change to '${args[1]}': No such file or directory`);
      proc = Object.create(proc, { cwd: { value: cwd } }) as Proc;
      args = args.slice(2);
    } else if (flag === '-c') {
      const [, name = '', value = 'true'] = /^([^=]*)(?:=([\s\S]*))?$/.exec(args[1] ?? '') ?? [];
      if (!name.includes('.'))
        fail(`error: key does not contain a section: ${name}\nfatal: unable to parse command-line config`);
      // Section and key take capitals and small letters alike, what is between them does not.
      const key = name.replace(/^[^.]+|[^.]+$/g, (part) => part.toLowerCase());
      const GIT_CONFIG_PARAMETERS = JSON.stringify({ ...given(proc), [key]: value });
      proc = Object.create(proc, { env: { value: { ...proc.env, GIT_CONFIG_PARAMETERS } } }) as Proc;
      args = args.slice(2);
    } else if (/^--(git-dir|work-tree)(=|$)/.test(flag)) {
      const [name, inline] = [
        flag.split('=')[0],
        flag.includes('=') ? flag.slice(flag.indexOf('=') + 1) : null
      ];
      const value = inline ?? args[1];
      if (!value) fail(`fatal: no directory given for '${name}' option`, 129);
      const variable = name === '--git-dir' ? 'GIT_DIR' : 'GIT_WORK_TREE';
      proc = Object.create(proc, { env: { value: { ...proc.env, [variable]: proc.path(value) } } }) as Proc;
      args = args.slice(inline === null ? 2 : 1);
    } else if (
      /^--(no-pager|paginate|no-optional-locks|no-replace-objects|literal-pathspecs)$|^-[pP]$/.test(flag)
    )
      args = args.slice(1);
    else if (flag === '--exec-path') return p.line('/usr/lib/git-core');
    else if (flag === '--help' || flag === '-h') return p.line(USAGE);
    else fail(`unknown option: ${flag}\n${USAGE}`, 129);
  }
  let [verb, ...rest] = args;
  if (!verb || verb === 'help') {
    p.line(USAGE);
    return verb ? 0 : 1;
  }
  const alias =
    COMMANDS[verb] || ANYWHERE[verb] ? undefined : await setting(proc, await Repo.of(proc), `alias.${verb}`);
  if (alias?.startsWith('!')) return p.exec(['bash', '-c', `${alias.slice(1)} ${rest.join(' ')}`]);
  if (alias) [verb, ...rest] = [...alias.split(/\s+/), ...rest];
  if (verb === 'lfs') {
    if (!p.host.hasPackage('git-lfs'))
      return fail(
        "git: 'lfs' is not a git command. See 'git --help'.\n\nThe most similar command is\n\tlog",
        1
      );
    return rest[0] === 'install'
      ? p.line('Git LFS initialized.')
      : p.line('git-lfs/3.4.1 (GitHub; linux amd64; go 1.22.2)');
  }
  const free = ANYWHERE[verb];
  if (free) return free(proc, rest);
  const command = COMMANDS[verb];
  if (!command) {
    const near = closest(verb);
    return fail(
      `git: '${verb}' is not a git command. See 'git --help'.${near.length ? `\n\nThe most similar command${near.length === 1 ? ' is' : 's are'}\n${near.map((n) => `\t${n}`).join('\n')}` : ''}`,
      1
    );
  }
  const repo = await Repo.of(proc);
  if (!repo) return fail('fatal: not a git repository (or any of the parent directories): .git');
  return command(proc, rest, repo);
};
