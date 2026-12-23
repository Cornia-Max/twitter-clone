import { clock } from '@/kernel/clock';
import { basename, dirname } from '@/kernel/vfs';
import { options } from '../host/proc';
import { globToRegex } from '../lang/glob';
import { editScript, splitLines } from '../programs/diff';
import { bytesOf, hashObject, parseTree, textOf } from './objects';
import { fetchHubPull, isHub } from './huggingface';
import { combined } from './combined';
import {
  blockedText,
  committer,
  compare,
  date,
  editMessage,
  fail,
  given,
  globalConfig,
  globalPath,
  identity,
  indexTree,
  inRepo,
  letterLine,
  letterOf,
  madeBy,
  matcher,
  moment,
  modeLines,
  page,
  paint,
  patch,
  plural,
  readName,
  setting,
  settingName,
  short,
  shown,
  sides,
  signature,
  statistics,
  statText,
  subject,
  threeWay,
  withConflicts,
  withMoves,
  withoutNotes,
  ZERO
} from './common';
import { drawGraph, inGraphOrder } from './graph';
import { afterCommit, cherryPick, rebase, revert } from './sequence';
import { foldUntracked, rebasing, status, statusNotes, tracking, trackingText } from './status';
import { ABSENT, MORE } from './more';
import { fetchRemote, listRemote, parseUrl, pushRemote, pushTags } from './remote';
import { parseConfig, printConfig, Repo } from './repo';
import type { Proc, Program } from '../host/proc';
import type { Commit, IndexEntry, TreeEntry } from './objects';
import type { Change, Command } from './common';

async function decorations(repo: Repo): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const add = (sha: string, name: string): void => void out.set(sha, [...(out.get(sha) ?? []), name]);
  const head = await repo.head();
  if (head.sha) add(head.sha, head.branch ? `HEAD -> ${head.branch}` : 'HEAD');
  const backwards = <T extends { name: string }>(refs: T[]): T[] =>
    [...refs].sort((a, b) => (a.name < b.name ? 1 : -1));
  for (const { name, sha } of backwards(await repo.refs('refs/tags/')))
    add((await repo.resolve(`refs/tags/${name}`)) ?? sha, `tag: ${name}`);
  for (const { name, sha } of backwards([
    ...(await repo.refs('refs/remotes/')),
    ...(await repo.remoteHeads())
  ]))
    add(sha, name);
  for (const { name, sha } of backwards(await repo.branches())) if (name !== head.branch) add(sha, name);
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
function pretty(p: Proc, commit: Commit, format: string, names?: string[], dates?: string): string {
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
    ad: date(p, commit.author, dates),
    ar: date(p, commit.author, 'relative'),
    at: String(commit.author.at),
    ai: date(p, commit.author, 'iso'),
    aI: date(p, commit.author, 'strict'),
    cI: date(p, commit.committer, 'strict'),
    as: date(p, commit.author, 'short'),
    cn: commit.committer.name,
    ce: commit.committer.email,
    cd: date(p, commit.committer, dates),
    cr: date(p, commit.committer, 'relative'),
    ct: String(commit.committer.at),
    ci: date(p, commit.committer, 'iso'),
    cs: date(p, commit.committer, 'short'),
    s: first,
    b: rest.join('\n').trim() && `${rest.join('\n').trim()}\n`,
    B: `${commit.message.trimEnd()}\n`,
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
    /%C\((?:auto|([^)]*))\)|%C(red|green|yellow|blue|reset)|%([ac][neadrtiIs]|[HhTtPpsbBnDd%])/g,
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

async function adviseDetached(p: Proc, repo: Repo, at: string): Promise<void> {
  if ((await setting(p, repo, 'advice.detachedHead')) === 'false') return;
  p.err(
    `Note: switching to '${at}'.\n\nYou are in 'detached HEAD' state. You can look around, make experimental\nchanges and commit them, and you can discard any commits you make in this\nstate without impacting any branches by switching back to a branch.\n\nIf you want to create a new branch to retain commits you create, you may\ndo so (now or later) by using -c with the switch command. Example:\n\n  git switch -c <new-branch-name>\n\nOr undo this operation with:\n\n  git switch -\n\nTurn off this advice by setting config variable advice.detachedHead to false\n\n`
  );
}

const clone = async (p: Proc, args: string[]): Promise<number | void> => {
  const { opts, all, rest } = options(
    p,
    'qvnb:o:c:j:l',
    {
      'branch:': 'b',
      'config:': 'c',
      'depth:': 'depth',
      quiet: 'q',
      verbose: 'v',
      progress: 'progress',
      local: 'l',
      'jobs:': 'j',
      tags: 'tags',
      'no-tags': 'untagged',
      'single-branch': 'single',
      'no-single-branch': 'single',
      'shallow-submodules': 'shallow',
      recursive: 'r',
      'recurse-submodules': 'r',
      'origin:': 'o',
      'filter:': 'filter',
      'no-checkout': 'n'
    },
    { args, status: 129 }
  );
  if (opts.q) p = silent(p);
  const [given, into] = rest;
  if (!given)
    fail(
      'fatal: You must specify a repository to clone.\n\nusage: git clone [<options>] [--] <repo> [<dir>]',
      129
    );
  const address = parseUrl(given);
  // A path is kept whole: inside the clone a relative one would lead elsewhere.
  const url = address?.kind === 'file' && !given.startsWith('file:') ? p.path(given) : given;
  const name = into ?? basename(address?.repo ?? url).replace(/\.git$/, '');
  const root = p.path(name).replace(/\/$/, '');
  if ((await p.fs.exists(root)) && (!(await p.fs.isDir(root)) || (await p.fs.list(root)).length))
    fail(`fatal: destination path '${name}' already exists and is not an empty directory.`);
  const existed = await p.fs.exists(root);
  p.err(`Cloning into '${name}'...\n`);
  try {
    await p.fs.mkdir(root, { parents: true });
    const repo = await Repo.create(p.fs, root);
    for (const given of all.c ?? []) {
      const [, name, value = 'true'] = /^([^=]*)(?:=([^]*))?$/.exec(given) as RegExpExecArray;
      const { section, key } = settingName(name);
      if (!section) fail(`error: key does not contain a section: ${name}`);
      await repo.configure((c) => void ((c[section] ??= {})[key] = value));
    }
    const remote = typeof opts.o === 'string' ? opts.o : 'origin';
    const clean = url.replace(/^(https?:\/\/)[^@/]*@/, '$1');
    const wanted = typeof opts.b === 'string' ? opts.b : undefined;
    const got = await fetchRemote(p, repo, remote, url, {
      depth: Number(opts.depth) || undefined,
      branch: wanted,
      tags: !opts.untagged
    });
    await repo.configure(
      (c) => void (c[`remote.${remote}`] = { url, fetch: `+refs/heads/*:refs/remotes/${remote}/*` })
    );
    if (!got.length && !wanted) {
      p.err('warning: You appear to have cloned an empty repository.\n');
      return;
    }
    if (wanted && !got.some((g) => g.branch === wanted)) {
      const sha =
        ((await repo.ref(`refs/tags/${wanted}`)) && (await repo.resolve(`refs/tags/${wanted}`))) ||
        fail(`fatal: Remote branch ${wanted} not found in upstream ${remote}`);
      await repo.put('HEAD', `${sha}\n`);
      await repo.log(null, null, sha, `clone: from ${clean}`, await committer(p, repo));
      if (opts.n) return;
      await p.race(repo.switchTo(sha, true));
      return adviseDetached(p, repo, sha);
    }
    const theirs =
      address?.kind === 'file' ? (await Repo.find(p.fs, p.path(address.repo)))?.head() : undefined;
    const at = (await theirs)?.branch;
    const branch =
      wanted ??
      (got.find((g) => g.branch === at) ?? got.find((g) => /^(main|master)$/.test(g.branch)) ?? got[0])
        .branch;
    const { to } = got.find((g) => g.branch === branch) as { to: string };
    await repo.put('HEAD', `ref: refs/heads/${branch}\n`);
    await repo.setRef(`refs/heads/${branch}`, to);
    await repo.put(`refs/remotes/${remote}/HEAD`, `ref: refs/remotes/${remote}/${branch}\n`);
    await repo.configure((c) => void (c[`branch.${branch}`] = { remote, merge: `refs/heads/${branch}` }));
    await repo.log(`refs/heads/${branch}`, null, to, `clone: from ${clean}`, await committer(p, repo));
    if (opts.n) return;
    await p.race(repo.switchTo(to, true));
    if (opts.r && (await p.fs.exists(`${root}/.gitmodules`)))
      await p.exec(['git', '-C', root, 'submodule', 'update', '--init', '--recursive']);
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
    if (old && repo.untouched(old, stat)) continue;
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

const commit: Command = async (p, args, repo) => {
  const { opts, all, rest } = options(
    p,
    'am:F:C:c:qvsnSoit:',
    {
      only: 'o',
      include: 'i',
      'reuse-message:': 'C',
      'reedit-message:': 'c',
      'fixup:': 'fixup',
      'squash:': 'squash',
      'reset-author': 'reset',
      'allow-empty-message': 'blank',
      'gpg-sign?': 'S',
      'no-gpg-sign': 'S',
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
  if (conflicts.length) {
    p.err(
      `error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.\n`
    );
    p.line(conflicts.map((path) => `U\t${path}`).join('\n'));
    return 128;
  }
  const head = await repo.head();
  const old = opts.amend
    ? head.sha
      ? await repo.objects.commit(head.sha)
      : fail('fatal: You have nothing to amend.')
    : null;
  const merging = await repo.ref('MERGE_HEAD');
  const picked = await repo.ref('CHERRY_PICK_HEAD');
  /** A commit made by somebody else that is being put here. */
  const theirs = picked ?? (await repo.ref('REBASE_HEAD'));
  const parent = old ? (old.parents[0] ?? null) : head.sha;
  const before = await repo.tree(parent);
  const after = indexTree(index);
  if (rest.length && !opts.i && !merging) {
    // Named files go in alone. What else has been staged stays staged.
    const match = matcher(p, repo, rest);
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      const old = before.get(path);
      if (match(path)) continue;
      if (old) after.set(path, old);
      else after.delete(path);
    }
  }
  const changes = await withMoves(repo, compare(before, after));
  if (!changes.length && !opts.empty && !merging && !old) {
    await status(p, [], repo);
    return 1;
  }
  const by = await identity(p, repo, 'COMMITTER');
  const model =
    typeof (opts.C ?? opts.c) === 'string'
      ? await repo.objects.commit(await readName(p, repo, (opts.C ?? opts.c) as string))
      : null;
  const other = model ?? old ?? (theirs ? await repo.objects.commit(theirs) : null);
  const author = { ...(other && !opts.reset ? other.author : await identity(p, repo, 'AUTHOR')) };
  if (typeof opts.date === 'string') Object.assign(author, moment(p, opts.date));
  if (typeof opts.author === 'string') {
    const [, name, email] =
      /^(.*?)\s*<(.*)>$/.exec(opts.author) ??
      fail(`fatal: --author '${opts.author}' is not 'Name <email>' and matches no existing author`);
    Object.assign(author, { name, email });
  }
  let message = all.m?.join('\n\n') ?? (typeof opts.F === 'string' ? await p.textOf(opts.F) : undefined);
  if (opts.C && model) message = model.message.trimEnd();
  for (const verb of ['fixup', 'squash'])
    if (typeof opts[verb] === 'string') {
      const { message: text } = await repo.objects.commit(await readName(p, repo, opts[verb] as string));
      message = `${verb}! ${subject(text)}${message ? `\n\n${message}` : ''}`;
    }
  if (message === undefined) {
    const prepared = old ? null : await repo.text('MERGE_MSG');
    const start = (model ?? old)?.message.trimEnd() ?? prepared?.trim() ?? '';
    message =
      opts.keep || (prepared && !p.tty && !p.env.GIT_EDITOR)
        ? opts.keep
          ? start
          : withoutNotes(start)
        : await editMessage(p, repo, start, await statusNotes(p, repo, old?.author));
  }
  if (!message.trim() && !opts.blank) fail('Aborting commit due to empty commit message.', 1);
  if (opts.s) message = `${message.trimEnd()}\n\nSigned-off-by: ${by.name} <${by.email}>`;
  const tree = await repo.objects.writeTree(after);
  const parents = old ? old.parents : [head.sha, merging].filter((s): s is string => !!s);
  const sha = await repo.objects.writeCommit({ tree, parents, author, committer: by, message });
  await repo.advance(
    sha,
    `commit${old ? ' (amend)' : !head.sha ? ' (initial)' : merging ? ' (merge)' : ''}: ${subject(message)}`,
    signature(by)
  );
  await repo.remove('MERGE_HEAD');
  await repo.remove('REBASE_HEAD');
  await afterCommit(repo);
  if (opts.q) return;
  p.out(
    `[${head.branch ?? 'detached HEAD'}${parents.length ? '' : ' (root-commit)'} ${short(sha)}] ${subject(message)}\n${madeBy(p, { author, committer: by }, !!(other ?? opts.date))}${merging ? '' : (await statText(p, repo, changes, 'summary')) + modeLines(changes)}`
  );
};

const log: Command = async (p, args, repo) => {
  const split = args.indexOf('--');
  const count = args.map((a) => (/^-\d+$/.test(a) ? `-n${a.slice(1)}` : a));
  const { opts, rest } = options(
    p,
    'n:pS:G:is',
    {
      oneline: 'oneline',
      'max-count:': 'n',
      graph: 'graph',
      all: 'all',
      stat: 'stat',
      summary: 'summary',
      patch: 'p',
      'pretty:': 'format',
      'format:': 'format',
      'decorate?': 'decorate',
      'no-decorate': 'plain',
      'author:': 'author',
      'grep:': 'grep',
      'committer:': 'committer',
      'until:': 'until',
      'before:': 'until',
      'regexp-ignore-case': 'i',
      'no-patch': 's',
      numstat: 'numstat',
      'color?': 'color',
      'since:': 'since',
      'after:': 'since',
      reverse: 'reverse',
      'abbrev-commit': 'abbrev',
      'date:': 'date',
      'name-only': 'names',
      'name-status': 'letters',
      shortstat: 'shortstat',
      'no-merges': 'nomerges',
      follow: 'follow',
      cc: 'cc',
      merges: 'merges',
      'first-parent': 'first',
      'no-pager': 'nopager',
      'topo-order': 'topo',
      'date-order': 'topo'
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
  if (opts.all)
    for (const name of ['refs/stash', 'HEAD']) starts.push(...[(await repo.resolve(name)) ?? []].flat());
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
  const until = typeof opts.until === 'string' ? sinceTime(opts.until) : Infinity;
  /** With --follow: the name the file has at this point of its past. */
  let followed = opts.follow && specs.length === 1 ? inRepo(p, repo, specs[0]) : null;
  const seen = new Map<string, Change[]>();
  const names =
    opts.plain || (!p.isTty && !opts.decorate) ? new Map<string, string[]>() : await decorations(repo);
  const changesOf = async (c: Commit): Promise<Change[]> => {
    const known = seen.get(c.sha);
    if (known || c.parents.length > 1) return known ?? [];
    const all = compare(await repo.tree(c.parents[0] ?? null), await repo.objects.flatten(c.tree));
    const changes = followed
      ? (await withMoves(repo, all)).filter((x) => x.path === followed)
      : await withMoves(
          repo,
          all.filter((x) => match(x.path))
        );
    if (followed) {
      followed = changes[0]?.from ?? followed;
      seen.set(c.sha, changes);
    }
    return changes;
  };
  /** -S: the text comes or goes. -G: a changed line matches. */
  const picks = async (c: Commit): Promise<boolean> => {
    for (const change of await changesOf(c)) {
      const [a, b] = (await sides(repo, change)).map((data) => textOf(data));
      if (typeof opts.S === 'string') {
        if (a.split(opts.S).length !== b.split(opts.S).length) return true;
      } else {
        const line = new RegExp(opts.G as string, opts.i ? 'i' : '');
        if (editScript(splitLines(a), splitLines(b)).some((e) => e.op !== ' ' && line.test(e.text)))
          return true;
      }
    }
    return false;
  };
  let commits: Commit[] = [];
  const reached = await repo.history(starts, Infinity, stops);
  const trunk = opts.first ? new Set<string>() : null;
  if (trunk) {
    const parents = new Map(reached.map((c) => [c.sha, c.parents[0]]));
    for (let sha: string | undefined = starts[0]; sha && parents.has(sha); sha = parents.get(sha))
      trunk.add(sha);
  }
  for (const c of reached) {
    // The picture is put in its own order first, and cut to length after that.
    if (commits.length >= limit && !opts.graph) break;
    p.job.check();
    if (c.committer.at < since || c.committer.at > until) continue;
    if ((opts.nomerges && c.parents.length > 1) || (opts.merges && c.parents.length < 2)) continue;
    if (trunk && !trunk.has(c.sha)) continue;
    if (
      typeof opts.author === 'string' &&
      !`${c.author.name} <${c.author.email}>`.toLowerCase().includes(opts.author.toLowerCase())
    )
      continue;
    if (typeof opts.grep === 'string' && !c.message.toLowerCase().includes(opts.grep.toLowerCase())) continue;
    if (
      typeof opts.committer === 'string' &&
      !`${c.committer.name} <${c.committer.email}>`.toLowerCase().includes(opts.committer.toLowerCase())
    )
      continue;
    if (specs.length && !(await changesOf(c)).length) continue;
    if ((opts.S !== undefined || opts.G !== undefined) && !(await picks(c))) continue;
    commits.push(c);
  }
  const kept = new Set(commits.map((c) => c.sha));
  const known = new Map(reached.map((c) => [c.sha, c]));
  /** The parents a line can be drawn to. Commits that did not touch the files are stepped over. */
  const visible = (c: Commit): string[] => {
    const seen = new Set<string>();
    const out = new Set<string>();
    const open = [...c.parents].reverse();
    for (let sha = open.pop(); sha; sha = open.pop()) {
      if (seen.has(sha)) continue;
      seen.add(sha);
      if (kept.has(sha)) out.add(sha);
      else if (specs.length) open.push(...[...(known.get(sha)?.parents ?? [])].reverse());
    }
    return [...out];
  };
  if (opts.graph) commits = inGraphOrder(commits).slice(0, limit);
  if (opts.reverse) commits = commits.reverse();
  const drawn: { sha: string; parents: string[]; text: string }[] = [];
  const custom = typeof opts.format === 'string' ? opts.format.replace(/^(t?format):/, '') : '';
  const named = /^(short|medium|full|fuller)$/.test(custom);
  /** The last word on the shape of the lines counts. */
  const last = [...args].reverse().find((a) => /^--(oneline|format|pretty)\b/.test(a)) ?? '';
  const oneline = custom === 'oneline' || last.startsWith('--oneline');
  const dates = typeof opts.date === 'string' ? opts.date : undefined;
  /** `--format=`: only what follows. */
  const bare = opts.format === '';
  const flat = bare || (!!custom && !named);
  let out = '';
  for (const c of commits) {
    const label = names.get(c.sha);
    let text: string;
    if (bare) text = '';
    else if (oneline) text = `${paint(p, '33', short(c.sha))}${decorate(p, label)} ${subject(c.message)}`;
    else if (custom && !named && custom !== 'reference') text = pretty(p, c, custom, label, dates);
    else if (custom === 'reference')
      text = `${short(c.sha)} (${subject(c.message)}, ${date(p, c.author, 'short')})`;
    else {
      const [by, on] = [c.author, c.committer].map((who) => `${who.name} <${who.email}>`);
      const people =
        custom === 'fuller'
          ? `Author:     ${by}\nAuthorDate: ${date(p, c.author, dates)}\nCommit:     ${on}\nCommitDate: ${date(p, c.committer, dates)}\n`
          : custom === 'full'
            ? `Author: ${by}\nCommit: ${on}\n`
            : custom === 'short'
              ? `Author: ${by}\n`
              : `Author: ${by}\nDate:   ${date(p, c.author, dates)}\n`;
      const merge = c.parents.length > 1 ? `Merge: ${c.parents.map(short).join(' ')}\n` : '';
      text = `${paint(p, '33', `commit ${opts.abbrev ? short(c.sha) : c.sha}`)}${decorate(p, label)}\n${merge}${people}\n${(custom ===
      'short'
        ? subject(c.message)
        : c.message
      )
        .trimEnd()
        .split('\n')
        .map((l) => `    ${l}`)
        .join('\n')}\n`;
    }
    let changes = '';
    if (opts.cc && c.parents.length > 1) changes = await mergePatch(p, repo, c);
    else if (
      !opts.s &&
      (opts.stat || opts.shortstat || opts.summary || opts.numstat || opts.p || opts.names || opts.letters)
    ) {
      const list = await changesOf(c);
      const plain = opts.names
        ? list.map((x) => `${x.path}\n`).join('')
        : opts.letters
          ? list.map(letterLine).join('')
          : opts.numstat
            ? (await statistics(repo, list)).map((x) => `${x.plus}\t${x.minus}\t${x.path}\n`).join('')
            : '';
      const stat =
        opts.stat || opts.shortstat ? await statText(p, repo, list, opts.stat ? 'all' : 'summary') : '';
      changes =
        plain +
        stat +
        (opts.summary ? modeLines(list) : '') +
        (opts.p && list.length ? (stat ? '\n' : '') + (await patch(p, repo, list)) : '');
    }
    if (changes) text = `${text.replace(/\n$/, '')}${bare ? '' : oneline ? '\n' : '\n\n'}${changes}`;
    if (opts.graph) drawn.push({ sha: c.sha, parents: visible(c), text });
    out += changes && (oneline || flat) ? text : bare ? '' : `${text}\n`;
  }
  if (opts.graph) return page(p, drawGraph(drawn, { apart: !oneline && !flat, colored: p.isTty }));
  await page(p, oneline || flat ? out : out.replace(/\n$/, ''));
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
const show: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'qs',
    {
      stat: 'stat',
      summary: 'summary',
      'name-status': 'letters',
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
        ...(opts.s || opts.q
          ? []
          : [
              ...(opts.stat || opts.summary
                ? []
                : opts.names
                  ? ['--name-only']
                  : opts.letters
                    ? ['--name-status']
                    : ['-p']),
              ...(opts.stat ? ['--stat'] : []),
              ...(opts.summary ? ['--summary'] : []),
              '--cc'
            ]),
        ...(opts.oneline ? ['--oneline'] : []),
        ...(typeof opts.format === 'string' ? [`--format=${opts.format}`] : []),
        sha
      ],
      repo
    );
  }
};

/** A file with two histories: what stands there now against both sides. */
const twoSided = (
  p: Proc,
  path: string,
  shas: string[],
  texts: string[],
  now: { sha: string; text: string },
  modes: string[]
): string => {
  const bold = (text: string): string => `${paint(p, '1', text)}\n`;
  const body = combined(texts, now.text, p.isTty);
  if (!body) return '';
  return (
    bold(`diff --cc ${path}`) +
    bold(`index ${shas.map(short).join(',')}..${short(now.sha)}`) +
    (new Set(modes).size > 1 ? bold(`mode ${modes.slice(0, -1).join(',')}..${modes.at(-1)}`) : '') +
    bold(`--- a/${path}`) +
    bold(`+++ b/${path}`) +
    body
  );
};
async function tornPatch(p: Proc, repo: Repo, index: IndexEntry[], path: string): Promise<string> {
  const [ours, theirs] = [2, 3].map((stage) => index.find((e) => e.path === path && e.stage === stage));
  const now = await repo.fs.read(repo.full(path)).catch(() => null);
  if (!ours || !theirs || !now) return `* Unmerged path ${path}\n`;
  const read = async (e: IndexEntry): Promise<string> => textOf((await repo.objects.read(e.sha)).data);
  return twoSided(
    p,
    path,
    [ours.sha, theirs.sha],
    [await read(ours), await read(theirs)],
    { sha: ZERO, text: textOf(now) },
    [ours.mode, theirs.mode, ours.mode]
  );
}
/** What a merge commit has that neither of its parents had. */
async function mergePatch(p: Proc, repo: Repo, c: Commit): Promise<string> {
  const now = await repo.objects.flatten(c.tree);
  const before = await Promise.all(c.parents.map((sha) => repo.tree(sha)));
  const read = async (sha: string | undefined): Promise<string> =>
    sha ? textOf((await repo.objects.read(sha)).data) : '';
  let out = '';
  for (const [path, entry] of now) {
    const old = before.map((tree) => tree.get(path));
    if (old.some((o) => o?.sha === entry.sha)) continue;
    out += twoSided(
      p,
      path,
      old.map((o) => o?.sha ?? ZERO),
      await Promise.all(old.map((o) => read(o?.sha))),
      { sha: entry.sha, text: await read(entry.sha) },
      [...old.map((o) => o?.mode ?? '000000'), entry.mode]
    );
  }
  return out;
}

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
      'color?': 'color',
      'diff-filter:': 'filter',
      check: 'check',
      cc: 'cc',
      base: 'base',
      ours: 'ours',
      theirs: 'theirs',
      binary: 'binary',
      'word-diff?': 'words'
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
    const sha = split < 0 && specs.length ? null : await repo.resolve(name);
    if (sha) revisions.push(sha);
    else if (split >= 0 || (await p.fs.exists(p.path(name)))) specs.push(name);
    else await readName(p, repo, name);
  }
  const match = matcher(p, repo, specs);
  const index = await repo.index();
  const side = opts.base ? 1 : opts.ours ? 2 : opts.theirs ? 3 : 0;
  /** Files in conflict are shown against both sides, unless one of them is asked for. */
  const torn = revisions.length
    ? []
    : [...new Set(index.filter((e) => e.stage).map((e) => e.path))].filter(match).sort();
  let changes: Change[];
  if (revisions.length > 1) changes = compare(await repo.tree(revisions[0]), await repo.tree(revisions[1]));
  else if (opts.staged)
    changes = compare(await repo.tree(revisions[0] ?? (await repo.head()).sha), indexTree(index));
  else {
    const before = revisions.length ? await repo.tree(revisions[0]) : indexTree(index);
    if (side) for (const e of index) if (e.stage === side) before.set(e.path, { mode: e.mode, sha: e.sha });
    const { files } = await repo.workFiles(new Set(index.map((e) => e.path)));
    changes = [];
    for (const path of [...new Set([...before.keys(), ...index.map((e) => e.path)])].sort()) {
      if (torn.includes(path) && !side) continue;
      const old = before.get(path) ?? null;
      const stat = files.get(path);
      if (!stat) {
        if (old) changes.push({ path, old, now: null });
        continue;
      }
      const entry = index.find((e) => e.path === path && !e.stage);
      if (entry && old?.sha === entry.sha && old.mode === entry.mode && repo.untouched(entry, stat)) continue;
      const { data, mode } = await repo.contentOf(stat);
      const { sha } = await hashObject('blob', data);
      if (old?.sha !== sha || old.mode !== mode) changes.push({ path, old, now: { mode, sha }, data });
    }
  }
  changes = changes.filter((c) => match(c.path));
  if (revisions.length || opts.staged) changes = await withMoves(repo, changes);
  const unmerged = side ? [] : torn;
  let conflicts = unmerged;
  if (typeof opts.filter === 'string') {
    const wanted = opts.filter;
    const takes = (letter: string): boolean =>
      wanted === wanted.toLowerCase() ? !wanted.toUpperCase().includes(letter) : wanted.includes(letter);
    changes = changes.filter((c) => takes(letterOf(c)[0]));
    if (!takes('U')) conflicts = [];
  }
  const code = (opts.code || opts.quiet) && changes.length + conflicts.length ? 1 : 0;
  if (opts.quiet) return code;
  if (opts.names)
    p.out(
      [...conflicts, ...changes.map((c) => c.path)]
        .sort()
        .map((path) => `${path}\n`)
        .join('')
    );
  else if (opts.letters)
    p.out(
      [
        ...conflicts.map((path) => `U\t${path}\n${typeof opts.filter === 'string' ? '' : `M\t${path}\n`}`),
        ...changes.map(letterLine)
      ].join('')
    );
  else if (opts.numstat)
    p.out((await statistics(repo, changes)).map((s) => `${s.plus}\t${s.minus}\t${s.path}\n`).join(''));
  else if (opts.stat || opts.shortstat)
    p.out(await statText(p, repo, changes, opts.shortstat ? 'summary' : 'all'));
  else {
    const parts = new Map<string, string>();
    for (const path of conflicts) parts.set(path, await tornPatch(p, repo, index, path));
    const context = opts.U === undefined ? 3 : Number(opts.U);
    for (const c of changes) parts.set(c.path, await patch(p, repo, [c], context));
    await page(
      p,
      [...parts]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([, text]) => text)
        .join('')
    );
  }
  return code;
};

const validBranch = (name: string): boolean =>
  /^(?!-|\/|.*(\.\.|\/\/|@\{|\\))[^\s~^:?*[\x7f]+(?<!\/|\.|\.lock)$/.test(name);

const branch: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'arvdDmMfu:lqct',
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
      verbose: 'v',
      copy: 'c',
      'track?': 't',
      'no-track': 'notrack',
      'sort:': 'sort',
      'merged?': 'merged',
      'no-merged?': 'unmerged',
      'contains?': 'contains',
      'color?': 'color'
    },
    {
      // The commit after --merged and its like may stand apart.
      args: args.flatMap((a, i) =>
        /^--(no-merged|merged|contains)$/.test(args[i - 1] ?? '') && !a.startsWith('-')
          ? []
          : /^--(no-merged|merged|contains)$/.test(a)
            ? [`${a}=${args[i + 1]?.startsWith('-') ? 'HEAD' : (args[i + 1] ?? 'HEAD')}`]
            : [a]
      ),
      status: 129
    }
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
          `error: the branch '${name}' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D ${name}'\n`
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
  if (opts.c) {
    const [from, to] = rest.length > 1 ? rest : [head.branch ?? 'HEAD', rest[0]];
    if (!to || !validBranch(to)) return fail(`fatal: '${to ?? ''}' is not a valid branch name`);
    if (await repo.ref(`refs/heads/${to}`)) fail(`fatal: a branch named '${to}' already exists`);
    return repo.setRef(`refs/heads/${to}`, await readName(p, repo, from));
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
  const chosen = opts.merged ?? opts.unmerged ?? opts.contains;
  if (rest.length && !opts.l && !chosen) {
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
  let rows: { name: string; text: string; sha: string; mark: string; color: string; to?: string }[] = [];
  if (!opts.r) {
    const moving = await rebasing(repo);
    if (!head.branch && head.sha)
      rows.push({
        name: '',
        text: moving
          ? `(no branch, rebasing ${moving.branch ?? 'detached HEAD'})`
          : `(HEAD detached at ${short(head.sha)})`,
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
    for (const { name, sha, to } of [
      ...(await repo.remoteHeads()),
      ...(await repo.refs('refs/remotes/')).map((ref) => ({ ...ref, to: undefined }))
    ].sort((a, b) => (a.name < b.name ? -1 : 1)))
      rows.push({ name: '', text: `${opts.a ? 'remotes/' : ''}${name}`, sha, mark: '  ', color: '31', to });
  if (opts.l && rest.length) rows = rows.filter((r) => rest.some((glob) => globToRegex(glob).test(r.text)));
  if (chosen) {
    const sha = await readName(p, repo, typeof chosen === 'string' ? chosen : 'HEAD');
    const reached = await repo.ancestors(sha);
    const takes = await Promise.all(
      rows.map(async (r) =>
        opts.contains
          ? (await repo.ancestors(r.sha)).has(sha)
          : reached.has(r.sha) === (opts.merged !== undefined)
      )
    );
    rows = rows.filter((_, i) => takes[i]);
  }
  if (typeof opts.sort === 'string' && /date/.test(opts.sort)) {
    const at = new Map<string, number>();
    for (const r of rows) at.set(r.sha, (await repo.objects.commit(r.sha)).committer.at);
    const back = opts.sort.startsWith('-') ? -1 : 1;
    rows.sort((a, b) => back * ((at.get(a.sha) ?? 0) - (at.get(b.sha) ?? 0)));
  }
  const width = Math.max(0, ...rows.map((r) => r.text.length));
  for (const r of rows) {
    if (typeof opts.format === 'string') {
      p.line(
        opts.format
          .replace(/%\(refname:short\)/g, r.text.replace(/^remotes\//, ''))
          .replace(
            /%\(refname\)/g,
            `refs/${r.color === '31' ? 'remotes' : 'heads'}/${r.text.replace(/^remotes\//, '')}`
          )
          .replace(/%\(objectname:short\)/g, short(r.sha))
          .replace(/%\(objectname\)/g, r.sha)
          .replace(/%\(HEAD\)/g, r.mark[0])
      );
      continue;
    }
    const label = r.color
      ? paint(p, r.color, opts.v ? r.text.padEnd(width) : r.text)
      : opts.v
        ? r.text.padEnd(width)
        : r.text;
    if (r.to) p.line(`${r.mark}${label} -> ${r.to}`);
    else if (!opts.v) p.line(r.mark + label);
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
  if (name === '-' && !input.create) {
    const last = ((await repo.text('logs/HEAD')) ?? '')
      .split('\n')
      .reverse()
      .find((l) => l.includes('\tcheckout: moving from '));
    name = /moving from (\S+) to /.exec(last ?? '')?.[1] ?? fail('fatal: invalid reference: @{-1}');
  }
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
  const torn = input.force ? [] : (await repo.index()).filter((e) => e.stage).map((e) => e.path);
  if (torn.length)
    fail(
      `${[...new Set(torn)].map((path) => `${path}: needs merge\n`).join('')}error: you need to resolve your current index first`,
      1
    );
  const result = await repo.switchTo(sha, input.force);
  if (result.blocked.length || result.untracked.length) fail(blockedText(result, 'checkout'), 1);
  const who = await committer(p, repo);
  await repo.log(null, head.sha, sha, `checkout: moving from ${head.branch ?? head.sha} to ${name}`, who);
  /** Local changes that came along. */
  const carried = async (): Promise<void> => {
    const state = await repo.status();
    for (const [path, letter] of new Map([...state.staged, ...state.unstaged])) p.line(`${letter}\t${path}`);
  };
  const before =
    head.sha && head.sha !== sha
      ? `Previous HEAD position was ${short(head.sha)} ${subject((await repo.objects.commit(head.sha)).message)}\n`
      : '';
  if (!input.create && !local && !track) {
    const { message } = await repo.objects.commit(sha);
    await repo.put('HEAD', `${sha}\n`);
    await carried();
    if (!head.branch && before) p.err(before);
    if (!input.detach && head.branch) await adviseDetached(p, repo, name);
    return p.err(`HEAD is now at ${short(sha)} ${subject(message)}\n`);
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
  if (!head.branch && head.sha !== sha) p.err(before);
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
  Object.create(
    p,
    Object.fromEntries(['err', 'out', 'line'].map((name) => [name, { value: () => undefined }]))
  ) as Proc;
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
    if (rest.length === 1 && name !== '-' && !(await repo.resolve(name))) await seek(p, repo, name);
    if (
      rest.length === 1 &&
      (name === '-' || (await repo.resolve(name)) || (await repo.ref(`refs/remotes/origin/${name}`)))
    )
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
    'c:C:dfqt',
    {
      quiet: 'q',
      progress: 'progress',
      track: 't',
      force: 'f',
      merge: 'merge',
      'orphan:': 'orphan',
      'create:': 'c',
      'force-create:': 'C',
      detach: 'd',
      'discard-changes': 'f'
    },
    { args, status: 129 }
  );
  if (opts.q) p = silent(p);
  for (const [file, word, verb] of [
    ['MERGE_HEAD', 'merging', 'merge'],
    ['rebase-merge/onto', 'rebasing', 'rebase'],
    ['CHERRY_PICK_HEAD', 'cherry-picking', 'cherry-pick'],
    ['REVERT_HEAD', 'reverting', 'revert']
  ])
    if (!opts.f && (await repo.ref(file)))
      fail(`fatal: cannot switch branch while ${word}\nConsider "git ${verb} --quit" or "git worktree add".`);
  const name = (opts.c ?? opts.C) as string | undefined;
  if (name) return switchBranch(p, repo, name, { create: true, reset: !!opts.C, start: rest[0] });
  if (!rest.length) fail('fatal: missing branch or commit argument');
  if (rest[0] === '-') return switchBranch(p, repo, '-', { detach: !!opts.d, force: !!opts.f });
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
    for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'MERGE_MSG'])
      await repo.remove(name);
    if (opts.q) return;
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

const merge: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'm:qX:s:',
    {
      abort: 'abort',
      quiet: 'q',
      'no-ff': 'noff',
      'ff-only': 'only',
      'message:': 'm',
      'no-edit': 'keep',
      squash: 'squash',
      ff: 'ff',
      'strategy-option:': 'X',
      'allow-unrelated-histories': 'unrelated',
      quit: 'quit',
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
  if (opts.quit) {
    await repo.remove('MERGE_HEAD');
    return repo.remove('MERGE_MSG');
  }
  const merging = await repo.ref('MERGE_HEAD');
  if (opts.go)
    return merging ? commit(p, [], repo) : fail('fatal: There is no merge in progress (MERGE_HEAD missing).');
  if ((await repo.index()).some((e) => e.stage))
    fail(
      "error: Merging is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict."
    );
  if (merging)
    fail(
      'fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.'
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
  const loud = p;
  if (opts.q) p = silent(p);
  if (head.sha && (await repo.ancestors(head.sha)).has(theirs)) return p.line('Already up to date.');
  const changes = await withMoves(repo, compare(await repo.tree(head.sha), await repo.tree(theirs)));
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
  if (!base && !opts.unrelated) fail('fatal: refusing to merge unrelated histories');
  const by = await identity(p, repo, 'COMMITTER');
  const { conflicts, messages } = await threeWay(repo, {
    base,
    theirs,
    label: name,
    favor: opts.X === 'ours' || opts.X === 'theirs' ? opts.X : undefined
  });
  // Which files needed work is said even when asked to be quiet.
  if (messages.length) loud.line(messages.join('\n'));
  const remote = /^([^/]+)\/(.+)$/.exec(name);
  const message =
    typeof opts.m === 'string'
      ? opts.m
      : `Merge ${remote && (await repo.ref(`refs/remotes/${name}`)) ? 'remote-tracking ' : ''}branch '${name}'${head.branch && !/^(main|master)$/.test(head.branch) ? ` into ${head.branch}` : ''}`;
  if (opts.squash) {
    await repo.put('MERGE_MSG', withConflicts(`Squashed commit of the following:\n\n${message}`, conflicts));
    p.line('Squash commit -- not updating HEAD');
    if (!conflicts.length) return p.line('Automatic merge went well; stopped before committing as requested');
    p.line('Automatic merge failed; fix conflicts and then commit the result.');
    return 1;
  }
  await repo.put('MERGE_HEAD', `${theirs}\n`);
  await repo.put('MERGE_MSG', withConflicts(message, conflicts));
  if (conflicts.length) {
    loud.line('Automatic merge failed; fix conflicts and then commit the result.');
    return 1;
  }
  if (opts.nocommit) return p.line('Automatic merge went well; stopped before committing as requested');
  const sha = await repo.objects.writeCommit({
    tree: await repo.objects.writeTree(indexTree(await repo.index())),
    parents: [head.sha, theirs],
    author: await identity(p, repo, 'AUTHOR'),
    committer: by,
    message
  });
  await repo.advance(sha, `merge ${name}: Merge made by the 'ort' strategy.`, who);
  await repo.remove('MERGE_HEAD');
  await repo.remove('MERGE_MSG');
  const made = await withMoves(repo, compare(await repo.tree(head.sha), await repo.tree(sha)));
  p.out(`Merge made by the 'ort' strategy.\n${await statText(p, repo, made)}${modeLines(made)}`);
}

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
  const tags: string[] = [];
  const moved = await fetchRemote(p, repo, name, url, { branch, onTag: (tag) => void tags.push(tag) });
  if (!moved.length && !tags.length) return;
  const width = Math.max(10, ...moved.map((m) => m.branch.length));
  p.err(
    `From ${url
      .replace(/^(https?:\/\/)[^@/]*@/, '$1')
      .replace(/\.git$/, '')
      .replace(
        /^https?:\/\//,
        'https://'
      )}\n${[...moved.map((m) => (m.from ? `   ${short(m.from)}..${short(m.to)}  ${m.branch.padEnd(width)} -> ${name}/${m.branch}` : ` * [new branch]      ${m.branch.padEnd(width)} -> ${name}/${m.branch}`)), ...tags.map((tag) => ` * [new tag]         ${tag.padEnd(width)} -> ${tag}`)].join('\n')}\n`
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
    {
      'set-upstream': 'u',
      force: 'f',
      'force-with-lease': 'f',
      delete: 'd',
      tags: 'tags',
      'follow-tags': 'follow',
      all: 'all'
    },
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
  if (!specs.length && !opts.tags) {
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
  const plain = url.replace(/^(https?:\/\/)[^@/]*@/, '$1');
  // One report for everything that went over, as git prints it.
  const report: string[] = [];
  const followed: string[] = [];
  const tags: { from: string; to: string; sha: string | null }[] = [];
  const tag = (from: string, to: string, sha: string | null): void =>
    void (tags.some((t) => t.to === to) || tags.push({ from, to, sha }));
  for (const raw of specs) {
    const force = !!opts.f || raw.startsWith('+');
    const [from, to = from] = raw.replace(/^\+/, '').split(':');
    const target = (to === 'HEAD' ? (head.branch ?? '') : to).replace(/^refs\/(heads|tags)\//, '');
    const deleting = !!opts.d || !from;
    const named = from.replace('refs/tags/', '');
    const ownTag = await repo.ref(`refs/tags/${named}`);
    if (deleting && (to.startsWith('refs/tags/') || !(await repo.ref(`refs/remotes/${name}/${target}`)))) {
      const gone = await pushTags(p, repo, { url, tags: [{ from: '', to: target, sha: null }], force });
      if (gone) {
        report.push(...gone);
        continue;
      }
    }
    if (!deleting && ownTag && !(await repo.ref(`refs/heads/${from}`)) && !to.startsWith('refs/heads/')) {
      tag(named, target, ownTag);
      continue;
    }
    const sha = deleting ? null : await repo.resolve(from);
    if (!deleting && !sha)
      fail(`error: src refspec ${from} does not match any\nerror: failed to push some refs to '${url}'`, 1);
    const { from: old } = await pushRemote(p, repo, { url, local: from, branch: target, sha, force, name });
    if (deleting) {
      report.push(` - [deleted]         ${target}`);
      await repo.remove(`refs/remotes/${name}/${target}`);
      continue;
    }
    if (old !== sha)
      report.push(
        `${!old ? ` * [new branch]      ${from} -> ${target}` : force && !((await repo.objects.has(old)) && (await repo.ancestors(sha as string)).has(old)) ? ` + ${short(old)}...${short(sha as string)} ${from} -> ${target} (forced update)` : `   ${short(old)}..${short(sha as string)}  ${from} -> ${target}`}`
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
        followed.push(
          `branch '${from === 'HEAD' ? head.branch : from}' set up to track '${name}/${target}'.`
        );
      }
    }
    if (opts.follow)
      for (const { name: own, sha: at } of await repo.refs('refs/tags/')) {
        const commit = await repo.objects.peeled(at);
        if (commit && commit !== at && (await repo.ancestors(sha as string)).has(commit)) tag(own, own, at);
      }
  }
  if (opts.tags) for (const { name: own, sha } of await repo.refs('refs/tags/')) tag(own, own, sha);
  if (tags.length) report.push(...((await pushTags(p, repo, { url, tags, force: !!opts.f })) ?? []));
  if (report.length) p.err(`To ${plain}\n${report.join('\n')}\n`);
  for (const line of followed) p.line(line);
  if (!report.length) p.err('Everything up-to-date\n');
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
  const { section, key } = settingName(name);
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
  const at = Number(/\d+/.exec(rest.find((a) => !a.startsWith('-')) ?? '')?.[0] ?? 0);
  const quiet = rest.some((a) => a === '-q' || a === '--quiet');
  const drop = async (): Promise<void> => {
    const lines = ((await repo.text('logs/refs/stash')) ?? '').split('\n').filter(Boolean);
    const [gone] = lines.splice(lines.length - 1 - at, 1);
    await repo.put('logs/refs/stash', lines.map((l) => `${l}\n`).join(''));
    if (lines.length) await repo.setRef('refs/stash', lines[lines.length - 1].split(' ')[1]);
    else await repo.remove('refs/stash');
    if (!quiet) p.line(`Dropped refs/stash@{${at}} (${gone.split(' ')[1]})`);
  };
  if (verb === 'push' || verb === 'save') {
    const { opts, rest: words } = options(
      p,
      'um:kqa',
      { 'include-untracked': 'u', all: 'u', 'message:': 'm', 'keep-index': 'k', quiet: 'q' },
      { args: rest, status: 129 }
    );
    if (!head.sha) return fail('You do not have the initial commit yet', 1);
    const state = await repo.status();
    if (state.conflicts.length) {
      p.line(state.conflicts.map((path) => `${path}: needs merge`).join('\n'));
      return 1;
    }
    /** Only these files, when some were named. */
    const mine = matcher(p, repo, verb === 'push' ? words : []);
    const untracked = opts.u ? state.untracked.filter(mine) : [];
    if (![...state.staged.keys(), ...state.unstaged.keys()].some(mine) && !untracked.length)
      return p.line('No local changes to save');
    const index = await repo.index();
    const by = await identity(p, repo, 'COMMITTER');
    const { files } = await repo.workFiles(new Set(index.map((e) => e.path)));
    const tree = new Map<string, TreeEntry>();
    const before = await repo.tree(head.sha);
    for (const path of [...index.map((e) => e.path), ...untracked]) {
      const old = before.get(path);
      if (!mine(path)) {
        if (old) tree.set(path, old);
        continue;
      }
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
    for (const path of untracked) await repo.removeFile(path);
    if (words.length && verb === 'push') {
      const next = new Map(index.map((e) => [e.path, e]));
      for (const path of [...state.staged.keys(), ...state.unstaged.keys()].filter(mine)) {
        const old = before.get(path);
        if (old) next.set(path, await repo.checkoutFile(path, old));
        else {
          await repo.removeFile(path);
          next.delete(path);
        }
      }
      await repo.setIndex([...next.values()]);
    } else await repo.switchTo(head.sha, true);
    if (opts.k)
      for (const e of index) if (state.staged.has(e.path) && mine(e.path)) await repo.checkoutFile(e.path, e);
    if (opts.k) await repo.setIndex(index);
    if (!opts.q) p.line(`Saved working directory and index state ${message}`);
    return;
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
  if (verb === 'branch') {
    const [name] = rest;
    if (!name) return fail('No branch name specified', 1);
    await switchBranch(p, repo, name, { create: true, start: saved.parents[0] });
    return stash(p, ['pop'], repo);
  }
  if (verb !== 'pop' && verb !== 'apply')
    return fail(
      `fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${verb}'`
    );
  const kept = 'The stash entry is kept in case you need it again.';
  const torn = [...new Set((await repo.index()).filter((e) => e.stage).map((e) => e.path))];
  if (torn.length) {
    p.line(`${torn.map((path) => `${path}: needs merge\n`).join('')}${kept}`);
    return 1;
  }
  const { conflicts, messages } = await threeWay(repo, {
    base: saved.parents[0],
    theirs: saved.sha,
    label: 'Stashed changes',
    mine: 'Updated upstream'
  }).catch((error: unknown) => {
    if (verb === 'pop') p.line(kept);
    throw error;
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
  if (!quiet) await status(p, [], repo);
  if (conflicts.length) {
    p.line(kept);
    return 1;
  }
  if (verb === 'pop') await drop();
};
const tag: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'am:dln:f',
    {
      annotate: 'a',
      'message:': 'm',
      delete: 'd',
      list: 'l',
      force: 'f',
      'sort:': 'sort',
      'points-at:': 'points',
      'contains:': 'contains',
      'merged?': 'merged'
    },
    { args: args.map((a) => (a === '-n' ? '-n1' : a)), status: 129 }
  );
  if (!rest.length || opts.l || opts.n) {
    const sort = typeof opts.sort === 'string' ? opts.sort : '';
    const back = sort.startsWith('-') ? -1 : 1;
    const points = typeof opts.points === 'string' ? await readName(p, repo, opts.points) : null;
    const rows: { name: string; at: number; text: string }[] = [];
    for (const { name, sha } of await repo.refs('refs/tags/')) {
      if (rest[0] && !globToRegex(rest[0]).test(name)) continue;
      const commit = await repo.objects.commit((await repo.resolve(`refs/tags/${name}`)) ?? sha);
      if (points && commit.sha !== points) continue;
      if (
        typeof opts.contains === 'string' &&
        !(await repo.ancestors(commit.sha)).has(await readName(p, repo, opts.contains))
      )
        continue;
      const text =
        commit.sha === sha
          ? commit.message
          : textOf((await repo.objects.read(sha)).data).replace(/^[\s\S]*?\n\n/, '');
      rows.push({ name, at: commit.committer.at, text: subject(text) });
    }
    if (/version:|v:/.test(sort))
      rows.sort((a, b) => back * a.name.localeCompare(b.name, 'en', { numeric: true }));
    else if (/date/.test(sort)) rows.sort((a, b) => back * (a.at - b.at));
    else if (back < 0) rows.reverse();
    return page(p, rows.map((r) => (opts.n ? `${r.name.padEnd(15)} ${r.text}\n` : `${r.name}\n`)).join(''));
  }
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
    'somudcz',
    {
      others: 'o',
      stage: 's',
      modified: 'm',
      unmerged: 'u',
      deleted: 'd',
      cached: 'c',
      'exclude-standard': 'x',
      'error-unmatch': 'strict'
    },
    { args, status: 129 }
  );
  const match = matcher(p, repo, rest.length ? rest : p.cwd === repo.root ? [] : ['.']);
  const end = opts.z ? '\0' : '\n';
  const lines: string[] = [];
  if (opts.o || opts.m || opts.d) {
    const state = await repo.status();
    if (opts.o) lines.push(...state.untracked);
    if (opts.m) lines.push(...state.unstaged.keys());
    if (opts.d) lines.push(...[...state.unstaged].filter(([, l]) => l === 'D').map(([path]) => path));
  }
  const index = await repo.index();
  if (opts.strict)
    for (const spec of rest) {
      const one = matcher(p, repo, [spec]);
      if (!index.some((e) => one(e.path)))
        fail(
          `error: pathspec '${spec}' did not match any file(s) known to git\nDid you forget to 'git add'?`,
          1
        );
    }
  if (opts.u || opts.s) {
    for (const e of index)
      if (match(e.path) && (!opts.u || e.stage))
        p.out(`${e.mode} ${e.sha} ${e.stage}\t${shown(p, repo, e.path)}${end}`);
    return;
  }
  if (opts.c || !(opts.o || opts.m || opts.d)) lines.push(...index.map((e) => e.path));
  p.out(
    [...new Set(lines)]
      .filter(match)
      .map((path) => shown(p, repo, path) + end)
      .join('')
  );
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
  let light = 0;
  for (const { name, sha } of await repo.refs('refs/tags/')) {
    const target = (await repo.resolve(`refs/tags/${name}`)) ?? '';
    if (opts.tags || target !== sha) tags.set(target, name);
    else light++;
  }
  const line = await repo.history([start]);
  const at = line.findIndex((c) => tags.has(c.sha));
  const extra = at < 0 ? 0 : line.length - (await repo.ancestors(line[at].sha)).size;
  if (at < 0 && !opts.always)
    fail(
      light
        ? `fatal: No annotated tags can describe '${start}'.\nHowever, there were unannotated tags: try --tags.`
        : 'fatal: No names found, cannot describe anything.'
    );
  const state = opts.dirty ? await repo.status() : null;
  const name =
    at < 0
      ? short(start)
      : `${tags.get(line[at].sha)}${extra || opts.long ? `-${extra}-g${short(start)}` : ''}`;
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
  const names = p.isTty ? await decorations(repo) : new Map<string, string[]>();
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
  const { opts, rest } = options(
    p,
    'slewL:MC',
    { 'show-email': 'e', 'date:': 'date' },
    { args: args.filter((a) => a !== '--'), status: 129 }
  );
  const name = rest.pop() ?? fail('usage: git blame [<options>] [<rev-opts>] [<rev>] [--] <file>', 129);
  let path = inRepo(p, repo, name);
  const start = rest[0] ? await readName(p, repo, rest[0]) : (await repo.head()).sha;
  if (!start || !(await repo.tree(start)).has(path))
    return fail(`fatal: no such path '${path}' in ${rest[0] ?? 'HEAD'}`);
  const load = async (sha: string | undefined): Promise<string[] | null> => {
    const entry = sha ? (await repo.tree(sha)).get(path) : undefined;
    return entry ? splitLines(textOf((await repo.objects.read(entry.sha)).data)) : null;
  };
  const lines = (await load(start)) as string[];
  const owner: (Commit | undefined)[] = lines.map(() => undefined);
  const origin = lines.map(() => path);
  let at = await repo.objects.commit(start);
  let map = lines.map((_, i) => i);
  let text = lines;
  for (;;) {
    p.job.check();
    const current = path;
    const parent = at.parents[0];
    // Where the file does not exist yet it may have had another name.
    if (parent && !(await repo.tree(parent)).has(path))
      path =
        (await withMoves(repo, compare(await repo.tree(parent), await repo.objects.flatten(at.tree)))).find(
          (c) => c.path === path
        )?.from ?? path;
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
      if (next === undefined) [owner[i], origin[i]] = [at, current];
      return next ?? -1;
    });
    if (!old || map.every((m) => m < 0)) break;
    text = old;
    at = await repo.objects.commit(parent);
  }
  const who = (c: Commit): string => (opts.e ? `<${c.author.email}>` : c.author.name);
  const wide = Math.max(...owner.map((o) => who(o as Commit).length));
  const width = String(lines.length).length;
  const moved = origin.some((name) => name !== origin[0]);
  const far = Math.max(...origin.map((name) => name.length));
  const [first = 1, last = lines.length] =
    typeof opts.L === 'string'
      ? opts.L.split(',').map((n, i, all) =>
          n.startsWith('+') ? Number(all[0]) + Number(n) - 1 : n ? Number(n) : i ? lines.length : 1
        )
      : [];
  if (first > lines.length) fail(`fatal: file ${path} has only ${plural(lines.length, 'line')}`);
  await page(
    p,
    lines
      .map((l, i) => {
        const c = owner[i] as Commit;
        const size = opts.l ? 40 : 8;
        const sha = c.parents.length ? c.sha.slice(0, size) : `^${c.sha.slice(0, size - 1)}`;
        const by = opts.s
          ? ''
          : `(${who(c).padEnd(wide)} ${date(p, c.author, typeof opts.date === 'string' ? opts.date : 'iso')} `;
        const file = moved ? `${origin[i].padEnd(far)} ` : '';
        return `${sha} ${file}${by}${String(i + 1).padStart(width)}) ${l}\n`;
      })
      .slice(first - 1, last)
      .join('')
  );
};
const shortlog: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'nse',
    { numbered: 'n', summary: 's', email: 'e', all: 'all', 'no-merges': 'nomerges' },
    { args, status: 129 }
  );
  const range = /^(.*?)\.\.(.*)$/.exec(rest[0] ?? '');
  const start = opts.all
    ? (await repo.refs('refs/heads/')).map((r) => r.sha)
    : [await readName(p, repo, range ? range[2] || 'HEAD' : (rest[0] ?? 'HEAD'))];
  const stop = range ? await repo.ancestors(await readName(p, repo, range[1])) : undefined;
  const people = new Map<string, string[]>();
  for (const c of await repo.history(start, Infinity, stop)) {
    if (opts.nomerges && c.parents.length > 1) continue;
    const name = opts.e ? `${c.author.name} <${c.author.email}>` : c.author.name;
    people.set(name, [...(people.get(name) ?? []), subject(c.message)]);
  }
  const rows = [...people].sort((a, b) => (opts.n ? b[1].length - a[1].length : a[0] < b[0] ? -1 : 1));
  for (const [name, list] of rows)
    p.out(
      opts.s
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
  shortlog,
  whatchanged: (p, args, repo) => log(p, ['--no-merges', '--stat', ...args], repo),
  ...MORE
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
      ((!opts.t && !opts.h) ||
        (opts.h && name.startsWith('refs/heads/')) ||
        (opts.t && name.startsWith('refs/tags/'))) &&
      (!opts.r || !name.endsWith('^{}')) &&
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
  if (ABSENT.has(verb)) return fail(`[mirrorworld] git ${verb} is not part of the git of this world.`, 1);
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
