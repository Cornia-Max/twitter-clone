import { basename } from '@/kernel/vfs';
import { options } from '../host/proc';
import { Capture } from '../host/streams';
import { splitLines } from '../programs/diff';
import {
  compare,
  date,
  fail,
  identity,
  indexTree,
  matcher,
  modeLines,
  patch,
  readName,
  shown,
  short,
  statText,
  subject,
  withMoves
} from './common';
import { parseTree } from './objects';
import { parseConfig } from './repo';
import type { Command } from './common';
import type { Proc } from '../host/proc';
import type { Commit } from './objects';
import type { Repo } from './repo';

/* What is typed less often than add, commit and push, but is in every other script and answer on the internet. */

/** `git grep`: the grep of the machine over the files git knows. */
const grep: Command = async (p, args, repo) => {
  const split = args.indexOf('--');
  const { opts, all, rest } = options(
    p,
    'nilLcwhHoqvEFPGIae:A:B:C:',
    {
      'line-number': 'n',
      'ignore-case': 'i',
      'files-with-matches': 'l',
      'name-only': 'l',
      'files-without-match': 'L',
      count: 'c',
      'word-regexp': 'w',
      quiet: 'q',
      'extended-regexp': 'E',
      'fixed-strings': 'F',
      'perl-regexp': 'P',
      'only-matching': 'o',
      cached: 'cached',
      untracked: 'untracked',
      'color?': 'color',
      'context:': 'C',
      'after-context:': 'A',
      'before-context:': 'B',
      heading: 'heading',
      break: 'break',
      text: 'a'
    },
    { args: split < 0 ? args : args.slice(0, split), status: 129 }
  );
  const words = all.e ?? [rest.shift() ?? fail('fatal: no pattern given')];
  const match = matcher(p, repo, [...rest, ...(split < 0 ? [] : args.slice(split + 1))]);
  const known = (await repo.index()).filter((e) => !/^1[26]0000$/.test(e.mode)).map((e) => e.path);
  if (opts.untracked) known.push(...(await repo.status()).untracked);
  const here = p.cwd === repo.root ? '' : `${p.cwd.slice(repo.root === '/' ? 1 : repo.root.length + 1)}/`;
  const files = [...new Set(known)].filter(
    (path) => match(path) && (rest.length || split >= 0 || path.startsWith(here))
  );
  if (!files.length) return 1;
  const command = [
    'grep',
    ...'nilLcwoqvEFPa'.split('').flatMap((flag) => (opts[flag] ? [`-${flag}`] : [])),
    ...'ABC'.split('').flatMap((flag) => (typeof opts[flag] === 'string' ? [`-${flag}`, opts[flag]] : [])),
    opts.h ? '-h' : '-H',
    '-I',
    '-s',
    ...(p.isTty ? ['--color=always'] : []),
    ...words.flatMap((word) => ['-e', word]),
    '--',
    ...files.sort().map((path) => shown(p, repo, path))
  ];
  if (!opts.c) return p.exec(command);
  // Files without a hit are not counted out loud.
  const made = new Capture();
  const code = await p.exec(command, { stdout: made });
  p.out(made.text.replace(/^.*:(?:\x1b\[[\d;]*[mK])*0\n/gm, ''));
  return code;
};

/* ---------------------------------------------------- names and objects ------------------------------------------- */

const allRefs = async (repo: Repo): Promise<{ name: string; sha: string }[]> =>
  (await repo.refs('refs/'))
    .map(({ name, sha }) => ({ name: `refs/${name}`, sha }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
const shortRef = (name: string): string => name.replace(/^refs\/(heads|tags|remotes)\//, '');

const showRef: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'qs',
    {
      heads: 'heads',
      branches: 'heads',
      tags: 'tags',
      head: 'head',
      verify: 'verify',
      quiet: 'q',
      hash: 's'
    },
    { args, status: 129 }
  );
  let refs = await allRefs(repo);
  if (opts.heads || opts.tags)
    refs = refs.filter(
      ({ name }) =>
        (opts.heads && name.startsWith('refs/heads/')) || (opts.tags && name.startsWith('refs/tags/'))
    );
  if (rest.length)
    refs = refs.filter(({ name }) =>
      rest.some((word) => (opts.verify ? name === word : name === word || name.endsWith(`/${word}`)))
    );
  if (!refs.length) return opts.verify && !opts.q ? fail(`fatal: '${rest[0]}' - not a valid ref`) : 1;
  if (!opts.q) for (const { name, sha } of refs) p.line(opts.s ? sha : `${sha} ${name}`);
};
const symbolicRef: Command = async (p, args, repo) => {
  const { opts, rest } = options(p, 'qd', { short: 'short', quiet: 'q', delete: 'd' }, { args, status: 129 });
  const [name = '', target] = rest;
  if (target) return repo.put(name, `ref: ${target}\n`);
  const text = (await repo.text(name))?.trim();
  if (!text?.startsWith('ref: ')) return opts.q ? 1 : fail(`fatal: ref ${name} is not a symbolic ref`);
  p.line(opts.short ? shortRef(text.slice(5)) : text.slice(5));
};
const forEachRef: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    '',
    { 'format:': 'format', 'sort:': 'sort', 'count:': 'count' },
    { args, status: 129 }
  );
  const format = typeof opts.format === 'string' ? opts.format : '%(objectname) %(objecttype)\t%(refname)';
  const rows: { name: string; sha: string; commit: Commit }[] = [];
  for (const { name, sha } of await allRefs(repo)) {
    if (rest.length && !rest.some((w) => name === w || name.startsWith(`${w.replace(/\/$/, '')}/`))) continue;
    const target = (await repo.resolve(name)) ?? sha;
    rows.push({ name, sha, commit: await repo.objects.commit(target) });
  }
  if (typeof opts.sort === 'string') {
    const back = opts.sort.startsWith('-') ? -1 : 1;
    const byDate = /date$/.test(opts.sort);
    rows.sort(
      (a, b) => back * (byDate ? a.commit.committer.at - b.commit.committer.at : a.name < b.name ? -1 : 1)
    );
  }
  for (const { name, sha, commit: c } of rows.slice(0, opts.count ? Number(opts.count) : undefined)) {
    const values: Record<string, string> = {
      refname: name,
      'refname:short': shortRef(name),
      objectname: sha,
      'objectname:short': short(sha),
      objecttype: sha === c.sha ? 'commit' : 'tag',
      subject: subject(c.message),
      'contents:subject': subject(c.message),
      authorname: c.author.name,
      authoremail: `<${c.author.email}>`,
      committername: c.committer.name,
      authordate: date(p, c.author),
      committerdate: date(p, c.committer),
      'committerdate:relative': date(p, c.committer, 'relative'),
      'authordate:relative': date(p, c.author, 'relative'),
      'committerdate:short': date(p, c.committer, 'short'),
      'committerdate:iso': date(p, c.committer, 'iso'),
      'committerdate:unix': String(c.committer.at),
      creatordate: date(p, c.committer)
    };
    p.line(
      format.replace(/%\(([^)]+)\)|%%|%([0-9a-f]{2})/gi, (all, key?: string, code?: string) =>
        key ? (values[key] ?? '') : code ? String.fromCharCode(parseInt(code, 16)) : all === '%%' ? '%' : all
      )
    );
  }
};
const mergeBase: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'a',
    { 'is-ancestor': 'is', all: 'a', 'fork-point': 'fork' },
    { args, status: 129 }
  );
  if (rest.length < 2) return fail('usage: git merge-base [-a | --all] <commit> <commit>...', 129);
  const [a, b] = [await readName(p, repo, rest[0]), await readName(p, repo, rest[1])];
  if (opts.is) return (await repo.ancestors(b)).has(a) ? 0 : 1;
  const base = await repo.mergeBase(a, b);
  if (!base) return 1;
  p.line(base);
};
const lsTree: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'rdltz',
    { 'name-only': 'names', 'name-status': 'names', long: 'l', 'full-tree': 'full' },
    { args, status: 129 }
  );
  const [name, ...specs] = rest;
  if (!name) return fail('usage: git ls-tree [<options>] <tree-ish> [<path>...]', 129);
  const top = (await repo.objects.commit(await readName(p, repo, name))).tree;
  const match = matcher(p, repo, specs);
  const row = async (mode: string, sha: string, path: string): Promise<void> => {
    if (opts.names) return p.line(path);
    const { type, data } = await repo.objects.read(sha);
    const size = opts.l ? ` ${(type === 'blob' ? String(data.length) : '-').padStart(7)}` : '';
    p.line(`${mode.padStart(6, '0')} ${type} ${sha}${size}\t${path}`);
  };
  if (opts.r) {
    for (const [path, e] of await repo.objects.flatten(top)) if (match(path)) await row(e.mode, e.sha, path);
    return;
  }
  const inside = specs.map((s) => s.replace(/^\.\//, ''));
  const walk = async (tree: string, dir: string): Promise<void> => {
    for (const [name, e] of parseTree((await repo.objects.read(tree)).data)) {
      const path = dir + name;
      // `src` is the folder itself, `src/` what is in it.
      if (e.mode.endsWith('40000') && inside.some((s) => s.startsWith(`${path}/`)))
        await walk(e.sha, `${path}/`);
      else if (!inside.length || inside.includes(path) || (dir && inside.includes(dir)))
        await row(e.mode, e.sha, path);
    }
  };
  await walk(top, '');
};
const checkIgnore: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'vqn',
    { verbose: 'v', quiet: 'q', stdin: 'stdin' },
    { args, status: 129 }
  );
  const index = new Set((await repo.index()).map((e) => e.path));
  const { ignored } = await repo.workFiles(index);
  const words = opts.stdin ? splitLines(await p.stdin.text()) : rest;
  let found = 1;
  for (const word of words) {
    const path = p.path(word).slice(repo.root === '/' ? 1 : repo.root.length + 1);
    if (!ignored.some((i) => i.replace(/\/$/, '') === path || (i.endsWith('/') && path.startsWith(i))))
      continue;
    found = 0;
    if (!opts.q) p.line(word);
  }
  return found;
};
const countObjects: Command = async (p, args, repo) => {
  const dirs = (await repo.fs.list(`${repo.dir}/objects`)).filter((d) => /^[0-9a-f]{2}$/.test(d.name));
  let [count, size] = [0, 0];
  for (const dir of dirs)
    for (const file of await repo.fs.list(dir.path)) {
      count++;
      size += file.stored;
    }
  const kb = Math.ceil(size / 1024);
  if (args.some((a) => /^-[vH]+$/.test(a)))
    p.line(
      `count: ${count}\nsize: ${args.some((a) => a.includes('H')) ? `${(kb / 1024).toFixed(2)} MiB` : kb}\nin-pack: 0\npacks: 0\nsize-pack: 0\nprune-packable: 0\ngarbage: 0\nsize-garbage: 0`
    );
  else p.line(`${count} objects, ${kb} kilobytes`);
};
const fsck: Command = async (p, args, repo) => {
  let broken = 0;
  let count = 0;
  for (const { name, sha } of await allRefs(repo))
    for (const c of await repo.history([sha])) {
      p.job.check();
      count++;
      if (await repo.objects.has(c.tree)) continue;
      p.line(`broken link from  commit ${c.sha}\n              to    tree ${c.tree} (${name})`);
      broken++;
    }
  p.err(`Checking objects: 100% (${count}/${count}), done.\n`);
  return broken ? 2 : 0;
};

/* -------------------------------------------------------- patches ------------------------------------------------- */

interface FilePatch {
  from: string | null;
  to: string | null;
  mode?: string;
  hunks: { at: number; before: string[]; after: string[]; ends: [before: boolean, after: boolean] }[];
}
/** The files of a unified diff, as git writes them. */
function readPatch(text: string, strip: number, reverse: boolean): FilePatch[] {
  const lines = text.split('\n');
  const out: FilePatch[] = [];
  const cut = (name: string): string | null => {
    const bare = name.split('\t')[0].trim();
    return bare === '/dev/null' ? null : bare.split('/').slice(strip).join('/');
  };
  let head: { from: string | null; to: string | null; mode?: string } | null = null;
  const flush = (): void => {
    if (head && (head.from !== head.to || head.mode)) out.push({ ...head, hunks: [] });
    head = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const names = /^diff --git (\S+) (\S+)$/.exec(line);
    if (names) {
      flush();
      head = { from: cut(names[1]), to: cut(names[2]) };
    } else if (head && line.startsWith('new file mode '))
      Object.assign(head, { from: null, mode: line.slice(14) });
    else if (head && line.startsWith('deleted file mode ')) head.to = null;
    else if (head && line.startsWith('new mode ')) head.mode = line.slice(9);
    if (!line.startsWith('--- ') || !lines[i + 1]?.startsWith('+++ ')) continue;
    const file: FilePatch = {
      from: cut(line.slice(4)),
      to: cut(lines[i + 1].slice(4)),
      mode: (head as FilePatch | null)?.mode,
      hunks: []
    };
    head = null;
    i += 2;
    for (let at = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i] ?? ''); at;) {
      let [old, now] = [Number(at[2] ?? 1), Number(at[4] ?? 1)];
      const hunk: FilePatch['hunks'][number] = {
        at: Number(reverse ? at[3] : at[1]),
        before: [],
        after: [],
        ends: [true, true]
      };
      i++;
      while (old > 0 || now > 0 || lines[i]?.startsWith('\\')) {
        const mark = (lines[i] ?? '')[0] ?? ' ';
        const body = (lines[i] ?? '').slice(1);
        if (mark === '\\') {
          const last = lines[i - 1][0];
          if (last !== '+') hunk.ends[0] = false;
          if (last !== '-') hunk.ends[1] = false;
          i++;
          continue;
        }
        if (mark !== '+') old--;
        if (mark !== '-') now--;
        if (mark !== '+') hunk.before.push(body);
        if (mark !== '-') hunk.after.push(body);
        i++;
      }
      if (reverse) {
        [hunk.before, hunk.after] = [hunk.after, hunk.before];
        hunk.ends.reverse();
      }
      file.hunks.push(hunk);
      at = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(lines[i] ?? '');
    }
    i--;
    if (reverse) [file.from, file.to] = [file.to, file.from];
    out.push(file);
  }
  flush();
  return out;
}
/** All or nothing: a patch with one hunk that does not fit changes no file. */
async function applyPatch(
  p: Proc,
  repo: Repo,
  text: string,
  how: { strip?: number; reverse?: boolean; check?: boolean; index?: boolean }
): Promise<string[]> {
  const files = readPatch(text, how.strip ?? 1, !!how.reverse);
  if (!files.length) fail('error: No valid patches in input (allow with "--allow-empty")');
  const writes: (() => Promise<unknown>)[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const { from, to } = file;
    const name = (from ?? to) as string;
    const old = from === null ? '' : await repo.fs.readText(repo.full(from)).catch(() => null);
    if (old === null) {
      problems.push(`error: ${name}: No such file or directory`);
      continue;
    }
    if (from === null && (await repo.fs.exists(repo.full(name)))) {
      problems.push(`error: ${name}: already exists in working directory`);
      continue;
    }
    const lines = splitLines(old);
    let ends = !old || old.endsWith('\n');
    let shift = 0;
    let bad = false;
    for (const hunk of file.hunks) {
      const start = Math.max(0, hunk.at - 1 + shift);
      const fits = (at: number): boolean =>
        at >= 0 &&
        at + hunk.before.length <= lines.length &&
        hunk.before.every((l, k) => lines[at + k] === l);
      let at = fits(start) ? start : -1;
      for (let d = 1; at < 0 && d <= lines.length; d++)
        at = fits(start - d) ? start - d : fits(start + d) ? start + d : -1;
      if (at < 0) {
        problems.push(`error: patch failed: ${name}:${hunk.at}\nerror: ${name}: patch does not apply`);
        bad = true;
        break;
      }
      const last = at + hunk.before.length === lines.length;
      lines.splice(at, hunk.before.length, ...hunk.after);
      if (last) ends = hunk.ends[1];
      shift += at - start + hunk.after.length - hunk.before.length;
    }
    if (bad) continue;
    writes.push(async () => {
      if (from !== null && from !== to) await repo.removeFile(from);
      if (to === null) return;
      await repo.fs.save(repo.full(to), lines.length ? `${lines.join('\n')}${ends ? '\n' : ''}` : '');
      if (file.mode) await repo.fs.chmod(repo.full(to), file.mode.endsWith('755') ? 0o755 : 0o644);
    });
  }
  if (problems.length) fail(problems.join('\n'), 1);
  const touched = files.flatMap(({ from, to }) => [from, to]).filter((n): n is string => !!n);
  if (how.check) return touched;
  for (const write of writes) await write();
  if (how.index) await p.exec(['git', 'add', '-A', '--', ...[...new Set(touched)].map((n) => repo.full(n))]);
  return touched;
}
const apply: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'p:Rv',
    {
      reverse: 'R',
      check: 'check',
      stat: 'stat',
      index: 'index',
      verbose: 'v',
      '3way': 'index',
      'whitespace:': 'space',
      'ignore-whitespace': 'loose'
    },
    { args, status: 129 }
  );
  const texts = rest.length ? await Promise.all(rest.map((f) => p.textOf(f))) : [await p.stdin.text()];
  const how = { strip: opts.p === undefined ? 1 : Number(opts.p), reverse: !!opts.R };
  for (const text of texts) {
    const files = await applyPatch(p, repo, text, {
      ...how,
      check: !!(opts.check || opts.stat),
      index: !!opts.index
    });
    if (opts.v) for (const name of new Set(files)) p.err(`Applied patch ${name} cleanly.\n`);
    if (opts.stat) for (const name of new Set(files)) p.line(` ${name}`);
  }
};
const fileName = (n: number, title: string): string =>
  `${String(n).padStart(4, '0')}-${title
    .replace(/[^A-Za-z0-9._]+/g, '-')
    .replace(/^-|[-.]+$/g, '')
    .slice(0, 52)}.patch`;
const formatPatch: Command = async (p, args, repo) => {
  const { opts, rest } = options(
    p,
    'o:n:1',
    { stdout: 'stdout', 'output-directory:': 'o', root: 'root' },
    { args: args.map((a) => (/^-\d+$/.test(a) ? `-n${a.slice(1)}` : a)), status: 129 }
  );
  const [name = opts.n ? 'HEAD' : fail('fatal: format-patch needs a commit')] = rest;
  const range = /^(.*?)\.\.(.*)$/.exec(name);
  const to = await readName(p, repo, range ? range[2] || 'HEAD' : opts.n ? name : 'HEAD');
  const stop = opts.n
    ? new Set<string>()
    : await repo.ancestors(await readName(p, repo, range ? range[1] : name));
  const commits = (await repo.history([to], opts.n ? Number(opts.n) : Infinity, stop))
    .filter((c) => c.parents.length < 2)
    .reverse();
  const plain = Object.create(p, { isTty: { value: false } }) as Proc;
  for (const [i, c] of commits.entries()) {
    const changes = await withMoves(
      repo,
      compare(await repo.tree(c.parents[0] ?? null), await repo.objects.flatten(c.tree))
    );
    const [title, ...body] = c.message.trimEnd().split('\n');
    const mark = commits.length > 1 ? `[PATCH ${i + 1}/${commits.length}]` : '[PATCH]';
    const text = `From ${c.sha} Mon Sep 17 00:00:00 2001\nFrom: ${c.author.name} <${c.author.email}>\nDate: ${date(p, c.author, 'mail')}\nSubject: ${mark} ${title}\n\n${body.join('\n').trim() ? `${body.join('\n').trim()}\n` : ''}---\n${await statText(plain, repo, changes)}${modeLines(changes)}\n${await patch(plain, repo, changes)}-- \n2.43.0\n\n`;
    if (opts.stdout) p.out(text);
    else {
      const file = `${typeof opts.o === 'string' ? `${opts.o.replace(/\/$/, '')}/` : ''}${fileName(i + 1, title)}`;
      await p.fs.save(p.path(file), text);
      p.line(file);
    }
  }
};
/** Commits out of mails with patches, as `format-patch` and the .patch pages of GitHub write them. */
const am: Command = async (p, args, repo) => {
  const { rest } = options(
    p,
    'sq3k',
    { signoff: 's', '3way': '3', quiet: 'q', abort: 'abort' },
    { args, status: 129 }
  );
  const text = rest.length
    ? (await Promise.all(rest.map((f) => p.textOf(f)))).join('\n')
    : await p.stdin.text();
  const mails = text.split(/^(?=From [0-9a-f]{40} )/m).filter((m) => m.trim());
  if (!mails.length || !/^From: /m.test(mails[0])) fail('Patch format detection failed.');
  for (const mail of mails) {
    const [, head = '', body = ''] = /^([\s\S]*?)\n\n([\s\S]*)$/.exec(mail) ?? [];
    const flat = head.replace(/\n[ \t]+/g, ' ');
    const get = (key: string): string => new RegExp(`^${key}: (.*)$`, 'm').exec(flat)?.[1] ?? '';
    const [, name = '', email = ''] = /^"?(.*?)"?\s*<(.*)>$/.exec(get('From')) ?? [];
    const title = get('Subject').replace(/^\[[^\]]*\]\s*/, '');
    const [notes, ...diff] = body.split(/^---$/m);
    p.line(`Applying: ${title}`);
    await applyPatch(p, repo, diff.join('---'), { index: true });
    const by = await identity(p, repo, 'COMMITTER');
    const { sha: parent } = await repo.head();
    const sent = Date.parse(get('Date'));
    const sha = await repo.objects.writeCommit({
      tree: await repo.objects.writeTree(indexTree(await repo.index())),
      parents: parent ? [parent] : [],
      author: {
        name: name || by.name,
        email: email || by.email,
        at: sent ? Math.floor(sent / 1000) : by.at,
        zone: / ([+-]\d{4})$/.exec(get('Date'))?.[1] ?? by.zone
      },
      committer: by,
      message: `${title}\n${notes.trim() ? `\n${notes.trim()}\n` : ''}`
    });
    await repo.advance(sha, `am: ${title}`, `${by.name} <${by.email}> ${by.at} ${by.zone}`);
  }
};

/* -------------------------------------------------------- bisect -------------------------------------------------- */

const bisect: Command = async (p, args, repo) => {
  const [verb = 'help', ...rest] = args;
  const read = async (): Promise<{ bad: string | null; good: string[]; skip: string[] }> =>
    JSON.parse((await repo.text('BISECT_STATE')) ?? 'null') as {
      bad: string | null;
      good: string[];
      skip: string[];
    };
  const start = await repo.text('BISECT_START');
  const next = async (): Promise<number | void> => {
    const { bad, good, skip } = await read();
    if (!bad || !good.length)
      return p.line(
        bad
          ? 'status: waiting for good commit(s), bad commit known'
          : good.length
            ? `status: waiting for bad commit, ${good.length} good commit${good.length > 1 ? 's' : ''} known`
            : 'status: waiting for both good and bad commits'
      );
    const stop = new Set<string>();
    for (const sha of good) for (const s of await repo.ancestors(sha)) stop.add(s);
    const left = await repo.history([bad], Infinity, stop);
    if (left.length <= 1) {
      p.line(`${bad} is the first bad commit`);
      return p.exec(['git', '--no-pager', 'show', '--stat', bad]);
    }
    /** How many of the commits in question each one contains. */
    const weight = new Map<string, number>();
    const inQuestion = new Map(left.map((c) => [c.sha, c]));
    for (const c of [...left].reverse()) {
      p.job.check();
      const parents = c.parents.filter((sha) => inQuestion.has(sha));
      if (parents.length < 2) {
        weight.set(c.sha, (weight.get(parents[0]) ?? 0) + 1);
        continue;
      }
      const seen = new Set([c.sha]);
      for (const sha of seen)
        for (const next of inQuestion.get(sha)?.parents ?? []) if (inQuestion.has(next)) seen.add(next);
      weight.set(c.sha, seen.size);
    }
    const open = left
      .slice(1)
      .filter((c) => !skip.includes(c.sha))
      .reverse();
    if (!open.length) {
      p.line(
        `There are only 'skip'ped commits left to test.\nThe first bad commit could be any of:\n${left.map((c) => c.sha).join('\n')}\nWe cannot bisect more!`
      );
      return 2;
    }
    const half = (c: Commit): number =>
      Math.min(weight.get(c.sha) ?? 0, left.length - (weight.get(c.sha) ?? 0));
    const middle = open.reduce((best, c) => (half(c) > half(best) ? c : best));
    const after = left.length - (weight.get(middle.sha) ?? 0) - 1;
    const power = Math.floor(Math.log2(left.length));
    const steps = left.length < 3 ? 0 : 2 ** power < 3 * (left.length - 2 ** power) ? power : power - 1;
    p.line(
      `Bisecting: ${after} revision${after === 1 ? '' : 's'} left to test after this (roughly ${steps} step${steps === 1 ? '' : 's'})`
    );
    const code = await p.exec(['git', 'checkout', '--quiet', middle.sha]);
    if (!code) p.line(`[${middle.sha}] ${subject(middle.message)}`);
    return code;
  };
  const mark = async (word: 'bad' | 'good' | 'skip', names: string[]): Promise<number | void> => {
    if (start === null) return fail('You need to start by "git bisect start"\n', 1);
    const state = await read();
    for (const name of names.length ? names : ['HEAD']) {
      const sha = await readName(p, repo, name);
      if (word === 'bad') state.bad = sha;
      else state[word].push(sha);
      await repo.put('BISECT_LOG', `${(await repo.text('BISECT_LOG')) ?? ''}git bisect ${word} ${sha}\n`);
    }
    await repo.put('BISECT_STATE', JSON.stringify(state));
    return next();
  };
  const end = async (): Promise<void> => {
    for (const name of ['BISECT_START', 'BISECT_STATE', 'BISECT_LOG']) await repo.remove(name);
  };
  if (verb === 'start') {
    const head = await repo.head();
    if (start === null) await repo.put('BISECT_START', `${head.branch ?? head.sha}\n`);
    const [bad, ...good] = await Promise.all(rest.map((name) => readName(p, repo, name)));
    await repo.put('BISECT_STATE', JSON.stringify({ bad: bad ?? null, good, skip: [] }));
    await repo.put(
      'BISECT_LOG',
      `git bisect start${rest.length ? ` ${rest.map((r) => `'${r}'`).join(' ')}` : ''}\n`
    );
    return next();
  }
  if (verb === 'bad' || verb === 'new') return mark('bad', rest);
  if (verb === 'good' || verb === 'old') return mark('good', rest);
  if (verb === 'skip') return mark('skip', rest);
  if (verb === 'log')
    return start === null ? fail('We are not bisecting.', 1) : p.out((await repo.text('BISECT_LOG')) ?? '');
  if (verb === 'reset') {
    if (start === null) return p.line('We are not bisecting.');
    await end();
    return p.exec(['git', 'checkout', rest[0] ?? start.trim()]);
  }
  if (verb === 'run') {
    if (start === null) return fail('You need to start by "git bisect start"\n', 1);
    for (;;) {
      p.job.check();
      const before = (await repo.head()).sha;
      p.line(`running ${rest.map((r) => `'${r}'`).join(' ')}`);
      const code = await p.exec(rest);
      if (code > 127)
        return fail(`bisect run failed: exit code ${code} from '${rest.join(' ')}' is < 0 or >= 128`, 1);
      const result = await mark(code === 125 ? 'skip' : code ? 'bad' : 'good', []);
      if (result) return result;
      if ((await repo.head()).sha === before) return p.line('bisect found first bad commit');
    }
  }
  return fail('usage: git bisect [start|bad|good|skip|reset|log|run]', 1);
};

/* ------------------------------------------------------ submodules ------------------------------------------------ */

const shellQuote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

const submodule: Command = async (p, args, repo) => {
  const [verb = 'status', ...rest] = args.filter((a) => a !== '--quiet' && a !== '-q');
  const { opts, rest: names } = options(
    p,
    'b:',
    {
      init: 'init',
      recursive: 'recursive',
      remote: 'remote',
      'depth:': 'depth',
      force: 'f',
      'jobs:': 'j',
      'branch:': 'b'
    },
    { args: rest, status: 129 }
  );
  if (verb === 'add') {
    const [url, into] = names;
    if (!url) return fail('usage: git submodule add <repository> [<path>]', 1);
    const path = into ?? basename(url).replace(/\.git$/, '');
    const code = await p.exec(['git', 'clone', url, repo.full(path)]);
    if (code) return code;
    const old = await repo.fs.readText(repo.full('.gitmodules')).catch(() => '');
    await repo.fs.save(
      repo.full('.gitmodules'),
      `${old}[submodule "${path}"]\n\tpath = ${path}\n\turl = ${url}\n`
    );
    await repo.configure((c) => void (c[`submodule.${path}`] = { url, active: 'true' }));
    return p.exec(['git', 'add', repo.full('.gitmodules')]);
  }
  const listed = Object.entries(parseConfig(await repo.fs.readText(repo.full('.gitmodules')).catch(() => '')))
    .filter(([name]) => name.startsWith('submodule.'))
    .map(([name, { path = '', url = '', branch }]) => ({ name: name.slice(10), path, url, branch }))
    .filter(({ path }) => !names.length || names.some((n) => p.path(n) === repo.full(path)));
  const origin = (await repo.config())['remote.origin']?.url ?? '';
  const address = (url: string): string => {
    if (!/^\.\.?\//.test(url)) return url;
    const parts = origin.replace(/\/$/, '').split('/');
    for (const step of url.split('/'))
      if (step === '..') parts.pop();
      else if (step !== '.') parts.push(step);
    return parts.join('/');
  };
  const there = async (path: string): Promise<string | null> => {
    const sub = new (repo.constructor as typeof Repo)(repo.fs, repo.full(path));
    return (await repo.fs.exists(`${repo.full(path)}/.git/HEAD`)) ? (await sub.head()).sha : null;
  };
  if (verb === 'status') {
    for (const { path } of listed) {
      const sha = await there(path);
      p.line(sha ? ` ${sha} ${path}` : `-${'0'.repeat(40)} ${path}`);
    }
    return;
  }
  if (verb === 'init' || opts.init)
    for (const { name, path, url } of listed) {
      if ((await repo.config())[`submodule.${name}`]) continue;
      await repo.configure((c) => void (c[`submodule.${name}`] = { active: 'true', url: address(url) }));
      p.err(`Submodule '${name}' (${address(url)}) registered for path '${path}'\n`);
    }
  if (verb === 'init') return;
  if (verb === 'foreach') {
    for (const { path } of listed) {
      if (!(await there(path))) continue;
      p.line(`Entering '${path}'`);
      const code = await p.exec([
        'sh',
        '-c',
        `cd ${shellQuote(repo.full(path))} && ${names.join(' ') || rest.join(' ')}`
      ]);
      if (code) return code;
    }
    return;
  }
  if (verb === 'sync') return;
  if (verb !== 'update') return fail(`usage: git submodule [status|init|update|add|foreach|sync]`, 1);
  const config = await repo.config();
  for (const { name, path, url, branch } of listed) {
    if (!config[`submodule.${name}`] || (await there(path))) continue;
    const code = await p.exec([
      'git',
      'clone',
      ...(opts.depth ? ['--depth', opts.depth as string] : []),
      ...(branch && opts.remote ? ['-b', branch] : []),
      ...(opts.recursive ? ['--recursive'] : []),
      address(url),
      repo.full(path)
    ]);
    if (code)
      return fail(`fatal: clone of '${address(url)}' into submodule path '${repo.full(path)}' failed`, 1);
    p.line(`Submodule path '${path}': checked out '${(await there(path)) ?? ''}'`);
    p.err(
      `[mirrorworld] ${path}: the newest commit of its branch. Which one belongs here is not part of the download.\n`
    );
  }
};

export const MORE: Record<string, Command> = {
  grep,
  'show-ref': showRef,
  'symbolic-ref': symbolicRef,
  'for-each-ref': forEachRef,
  'merge-base': mergeBase,
  'ls-tree': lsTree,
  'check-ignore': checkIgnore,
  'count-objects': countObjects,
  fsck,
  apply,
  'format-patch': formatPatch,
  am,
  bisect,
  submodule
};
/** Commands of git that exist, but not here. They are no typing mistakes. */
export const ABSENT = new Set(
  'archive bundle cherry commit-tree credential daemon diff-tree difftool fast-export fast-import filter-branch gui instaweb maintenance mergetool notes range-diff read-tree replace rerere send-email sparse-checkout svn update-index update-ref verify-commit verify-tag worktree write-tree'.split(
    ' '
  )
);
