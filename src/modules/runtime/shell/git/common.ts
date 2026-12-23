import { clock } from '@/kernel/clock';
import { basename } from '@/kernel/vfs';
import { Fatal } from '../host/proc';
import { strftime } from '../lang/printf';
import { globToRegex } from '../lang/glob';
import { editScript, splitLines, unified } from '../programs/diff';
import { pager } from '../programs/less';
import { isBinaryContent } from '../programs/util';
import { mergeText } from './merge';
import { bytesOf, textOf } from './objects';
import { parseConfig } from './repo';
import type { Proc } from '../host/proc';
import type { IndexEntry, Person, TreeEntry } from './objects';
import type { Repo } from './repo';

export type Command = (p: Proc, args: string[], repo: Repo) => Promise<number | void>;
export const fail = (message: string, status = 128): never => {
  throw new Fatal(message, status, false);
};
export const short = (sha: string): string => sha.slice(0, 7);
/** The lines under `[main 1a2b3c4] …` when a commit is not simply one's own, made now. */
export const madeBy = (p: Proc, c: { author: Person; committer: Person }, dated: boolean): string =>
  (c.author.name !== c.committer.name || c.author.email !== c.committer.email
    ? ` Author: ${c.author.name} <${c.author.email}>\n`
    : '') + (dated ? ` Date: ${date(p, c.author)}\n` : '');
export const paint = (p: Proc, code: string, text: string): string =>
  p.isTty && text ? `\x1b[${code}m${text}\x1b[m` : text;
export const subject = (message: string): string => message.split('\n')[0];
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ------------------------------------------------------ settings --------------------------------------------------- */

export const globalPath = (p: Proc): string => `${p.env.HOME || p.host.home}/.gitconfig`;
/** Settings of this one command: git -c name=value */
export const given = (p: Proc): Record<string, string> =>
  JSON.parse(p.env.GIT_CONFIG_PARAMETERS || '{}') as Record<string, string>;
export const globalConfig = async (p: Proc): Promise<ReturnType<typeof parseConfig>> =>
  parseConfig(await p.fs.readText(globalPath(p)).catch(() => ''));
/** `remote.Origin.URL`: the part between the first and the last dot keeps its case. */
export function settingName(name: string): { section: string; key: string } {
  const at = name.lastIndexOf('.');
  const first = name.indexOf('.');
  const section =
    first === at
      ? name.slice(0, at).toLowerCase()
      : `${name.slice(0, first).toLowerCase()}${name.slice(first, at)}`;
  const key = name.slice(at + 1).toLowerCase();
  return { section, key };
}
export async function setting(p: Proc, repo: Repo | null, name: string): Promise<string | undefined> {
  const { section, key } = settingName(name);
  const mine = given(p)[`${section}.${key}`];
  if (mine !== undefined) return mine;
  return (await repo?.config())?.[section]?.[key] ?? (await globalConfig(p))[section]?.[key];
}
const now = (p: Proc): { at: number; zone: string } => ({
  at: Math.floor(clock.now() / 1000),
  zone: strftime('%z', new Date(clock.now()), p.host.zone)
});
/** A date as git takes it: seconds with a zone, or any usual way to write one. */
export function moment(p: Proc, text: string): { at: number; zone: string } {
  const raw = /^@?(\d{8,})(?: ([+-]\d{4}))?$/.exec(text.trim());
  if (raw) return { at: Number(raw[1]), zone: raw[2] ?? '+0000' };
  if (/^(now|today)$/.test(text.trim())) return now(p);
  const at = Date.parse(text.replace(/^(\d{4}-\d\d-\d\d) (\d)/, '$1T$2').replace(/ ([+-]\d{4})$/, '$1'));
  if (Number.isNaN(at)) fail(`fatal: invalid date format: ${text}`);
  return { at: Math.floor(at / 1000), zone: /([+-]\d{4})$/.exec(text)?.[1] ?? now(p).zone };
}
export async function identity(p: Proc, repo: Repo, role: 'AUTHOR' | 'COMMITTER'): Promise<Person> {
  const name = p.env[`GIT_${role}_NAME`] ?? (await setting(p, repo, 'user.name'));
  const email = p.env[`GIT_${role}_EMAIL`] ?? (await setting(p, repo, 'user.email'));
  if (!name || !email)
    fail(
      `${role === 'AUTHOR' ? 'Author' : 'Committer'} identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n  git config --global user.email "you@example.com"\n  git config --global user.name "Your Name"\n\nto set your account's default identity.\nOmit --global to set the identity only in this repository.\n\nfatal: unable to auto-detect email address (got '${p.host.user}@${p.host.name}.(none)')`
    );
  const given = p.env[`GIT_${role}_DATE`];
  return { name: name as string, email: email as string, ...(given ? moment(p, given) : now(p)) };
}
export const signature = (who: Person): string => `${who.name} <${who.email}> ${who.at} ${who.zone}`;
/** For the reflog, which must not stop anything when there is no identity. */
export const committer = (p: Proc, repo: Repo): Promise<string> =>
  identity(p, repo, 'COMMITTER').then(
    signature,
    () => `${p.host.user} <${p.host.user}@${p.host.name}> ${Math.floor(clock.now() / 1000)} +0000`
  );

export const date = (p: Proc, who: Person, format = 'default'): string => {
  const at = new Date(who.at * 1000);
  const ago = Math.max(0, clock.now() / 1000 - who.at);
  if (format === 'relative') {
    const say = (n: number, unit: string): string => `${plural(n, unit)} ago`;
    const seconds = Math.floor(ago);
    if (seconds < 90) return say(seconds, 'second');
    const minutes = Math.floor((seconds + 30) / 60);
    if (minutes < 90) return say(minutes, 'minute');
    const hours = Math.floor((minutes + 30) / 60);
    if (hours < 36) return say(hours, 'hour');
    const days = Math.floor((hours + 12) / 24);
    if (days < 14) return say(days, 'day');
    if (days < 70) return say(Math.floor((days + 3) / 7), 'week');
    if (days < 365) return say(Math.floor((days + 15) / 30), 'month');
    if (days >= 1825) return say(Math.floor((days + 183) / 365), 'year');
    const months = Math.floor((days * 24 + 365) / 730);
    const rest = months % 12;
    return `${plural(Math.floor(months / 12), 'year')}${rest ? `, ${plural(rest, 'month')}` : ''} ago`;
  }
  // Everybody's commits carry the clock of the place where they were made.
  const [, sign = '+', h = '0', m = '0'] = /^([+-])(\d\d)(\d\d)$/.exec(who.zone) ?? [];
  const zone = { offsetMinutes: (sign === '-' ? -1 : 1) * (Number(h) * 60 + Number(m)), name: who.zone };
  if (format === 'iso') return strftime('%Y-%m-%d %H:%M:%S %z', at, zone);
  if (format === 'iso-strict' || format === 'strict')
    return strftime('%Y-%m-%dT%H:%M:%S', at, zone) + strftime('%z', at, zone).replace(/(\d\d)$/, ':$1');
  if (format === 'mail' || format === 'rfc') return strftime('%a, %-d %b %Y %H:%M:%S %z', at, zone);
  if (format.startsWith('format:')) return strftime(format.slice(7), at, zone);
  if (format === 'short') return strftime('%Y-%m-%d', at, zone);
  if (format === 'unix') return String(who.at);
  return strftime('%a %b %-d %H:%M:%S %Y ', at, zone) + strftime('%z', at, zone);
};

/* -------------------------------------------------------- paths ---------------------------------------------------- */

/** Path below the top of the repo, as the index names it. */
export function inRepo(p: Proc, repo: Repo, name: string): string {
  const full = p.path(name).replace(/\/$/, '') || '/';
  const root = repo.root === '/' ? '' : repo.root;
  if (full === repo.root) return '';
  if (!full.startsWith(`${root}/`)) fail(`fatal: ${name}: '${name}' is outside repository at '${repo.root}'`);
  return full.slice(root.length + 1);
}
export function matcher(p: Proc, repo: Repo, specs: string[]): (path: string) => boolean {
  if (!specs.length) return () => true;
  /** `:!docs` and `:(exclude)docs`: everything but this. */
  const without = specs.flatMap((s) => /^:(?:[!^]|\(exclude\))(.*)$/.exec(s)?.[1] ?? []);
  if (without.length) {
    const wanted = matcher(
      p,
      repo,
      specs.filter((s) => !/^:([!^]|\(exclude\))/.test(s))
    );
    const left = matcher(p, repo, without);
    return (file) => wanted(file) && !left(file);
  }
  const tests = specs.map((spec) => {
    const path = inRepo(p, repo, spec);
    const glob = /[*?[]/.test(path) ? globToRegex(path) : null;
    return (file: string): boolean =>
      !path || file === path || file.startsWith(`${path}/`) || !!glob?.test(file);
  });
  return (file) => tests.some((t) => t(file));
}
/** Path as seen from the current directory. */
export function shown(p: Proc, repo: Repo, path: string): string {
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
export const readName = async (p: Proc, repo: Repo, name: string): Promise<string> =>
  (await repo.resolve(name)) ??
  fail(
    `fatal: ambiguous argument '${name}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`
  );

/* ------------------------------------------------------- output ---------------------------------------------------- */

/** Long output goes through the pager on a terminal, like git does. */
export async function page(p: Proc, text: string): Promise<void> {
  if (p.isTty && p.tty && text.split('\n').length > p.tty.rows)
    await pager(p, [{ name: '', text }], { quitIfShort: true });
  else p.out(text);
}

export interface Change {
  path: string;
  /** Where the file was before it was moved, and how much of it stayed the same (percent). */
  from?: string;
  alike?: number;
  old: TreeEntry | null;
  now: TreeEntry | null;
  /** Content when it is not in the object store (work tree). */
  data?: Uint8Array;
}
export function compare(before: Map<string, TreeEntry>, after: Map<string, TreeEntry>): Change[] {
  const paths = [...new Set([...before.keys(), ...after.keys()])].sort();
  return paths
    .map((path) => ({ path, old: before.get(path) ?? null, now: after.get(path) ?? null }))
    .filter((c) => c.old?.sha !== c.now?.sha || c.old?.mode !== c.now?.mode);
}
/** How many bytes of a file are in lines of this content: what git measures likeness with. */
function linesOf(data: Uint8Array): Map<string, number> {
  const out = new Map<string, number>();
  const text = Array.from({ length: Math.ceil(data.length / 8192) }, (_, i) =>
    String.fromCharCode(...data.subarray(i * 8192, (i + 1) * 8192))
  ).join('');
  for (const [piece] of text.matchAll(/[^\n]{0,63}\n|[^\n]{64}|[^\n]+$/g))
    out.set(piece, (out.get(piece) ?? 0) + piece.length);
  return out;
}
/** Files that were moved, also when they were changed a little on the way. */
export async function withMoves(repo: Repo, changes: Change[]): Promise<Change[]> {
  const link = (mode?: string): boolean => mode === '120000';
  let gone = changes.filter((c) => !c.now && !link(c.old?.mode));
  let fresh = changes.filter((c) => !c.old && !link(c.now?.mode));
  if (!gone.length || !fresh.length) return changes;
  const moved = new Map<Change, Change>();
  const pair = (from: Change, to: Change, alike: number): void => {
    moved.set(to, { ...to, old: from.old, from: from.path, alike });
    gone = gone.filter((c) => c !== from);
    fresh = fresh.filter((c) => c !== to);
  };
  const named = (a: Change, b: Change): boolean => basename(a.path) === basename(b.path);
  for (const to of fresh) {
    const same = gone.filter((c) => c.old?.sha === to.now?.sha);
    if (same.length) pair(same.find((c) => named(c, to)) ?? same[0], to, 100);
  }
  if (gone.length * fresh.length <= 10_000) {
    const known = new Map<Change, { size: number; lines: Map<string, number> } | null>();
    const load = async (c: Change): Promise<{ size: number; lines: Map<string, number> } | null> => {
      if (!known.has(c)) {
        const entry = (c.old ?? c.now) as TreeEntry;
        const data = c.data ?? (await repo.objects.read(entry.sha)).data;
        known.set(
          c,
          data.length && data.length < 2 ** 20 ? { size: data.length, lines: linesOf(data) } : null
        );
      }
      return known.get(c) ?? null;
    };
    const pairs: { from: Change; to: Change; alike: number }[] = [];
    for (const from of gone)
      for (const to of fresh) {
        const [a, b] = [await load(from), await load(to)];
        if (!a || !b || Math.min(a.size, b.size) * 2 < Math.max(a.size, b.size)) continue;
        let kept = 0;
        for (const [line, bytes] of a.lines) kept += Math.min(bytes, b.lines.get(line) ?? 0);
        const alike = Math.floor((kept * 100) / Math.max(a.size, b.size));
        if (alike >= 50) pairs.push({ from, to, alike });
      }
    pairs.sort((a, b) => b.alike - a.alike || Number(named(b.from, b.to)) - Number(named(a.from, a.to)));
    for (const { from, to, alike } of pairs)
      if (gone.includes(from) && fresh.includes(to)) pair(from, to, alike);
  }
  const used = new Set([...moved.values()].map((c) => c.from));
  return changes.filter((c) => c.now || !used.has(c.path)).map((c) => moved.get(c) ?? c);
}
/** `src/{old => new}/file`, the short way to write a move. */
export function moveName({ from, path }: Change): string {
  if (!from) return path;
  const [a, b] = [from.split('/'), path.split('/')];
  let start = 0;
  while (start < Math.min(a.length, b.length) - 1 && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  if (!start && !end) return `${from} => ${path}`;
  const middle = (parts: string[]): string => parts.slice(start, parts.length - end).join('/');
  return [...a.slice(0, start), `{${middle(a)} => ${middle(b)}}`, ...a.slice(a.length - end)].join('/');
}
export const letterOf = (c: Change): string =>
  c.from ? `R${String(c.alike).padStart(3, '0')}` : !c.old ? 'A' : !c.now ? 'D' : 'M';
export const letterLine = (c: Change): string => `${letterOf(c)}\t${c.from ? `${c.from}\t` : ''}${c.path}\n`;

export async function sides(repo: Repo, change: Change): Promise<[Uint8Array, Uint8Array]> {
  const load = async (entry: TreeEntry | null): Promise<Uint8Array> =>
    entry ? (await repo.objects.read(entry.sha)).data : new Uint8Array();
  return [await load(change.old), change.data ?? (await load(change.now))];
}
export async function patch(p: Proc, repo: Repo, changes: Change[], context = 3): Promise<string> {
  let out = '';
  const bold = (text: string): string => `${paint(p, '1', text)}\n`;
  for (const change of changes) {
    const { path, old, now, from = path } = change;
    const [a, b] = await sides(repo, change);
    out += bold(`diff --git a/${from} b/${path}`);
    if (!old) out += bold(`new file mode ${now?.mode}`);
    else if (!now) out += bold(`deleted file mode ${old.mode}`);
    else if (old.mode !== now.mode) out += bold(`old mode ${old.mode}`) + bold(`new mode ${now.mode}`);
    if (change.from)
      out +=
        bold(`similarity index ${change.alike}%`) + bold(`rename from ${from}`) + bold(`rename to ${path}`);
    if (old?.sha === now?.sha) continue;
    out += bold(
      `index ${short(old?.sha ?? '0000000')}..${short(now?.sha ?? '0000000')}${old && now && old.mode === now.mode ? ` ${now.mode}` : ''}`
    );
    if (isBinaryContent(a) || isBinaryContent(b))
      out += `Binary files ${old ? `a/${from}` : '/dev/null'} and ${now ? `b/${path}` : '/dev/null'} differ\n`;
    else if (a.length || b.length)
      out +=
        bold(`--- ${old ? `a/${from}` : '/dev/null'}`) +
        bold(`+++ ${now ? `b/${path}` : '/dev/null'}`) +
        unified(textOf(a), textOf(b), context, p.isTty, true);
  }
  return out;
}
export async function statistics(
  repo: Repo,
  changes: Change[]
): Promise<
  { path: string; plus: number; minus: number; binary: boolean; sizes: [number, number]; change: Change }[]
> {
  return Promise.all(
    changes.map(async (change) => {
      const [a, b] = await sides(repo, change);
      if (isBinaryContent(a) || isBinaryContent(b))
        return {
          path: moveName(change),
          plus: 0,
          minus: 0,
          binary: true,
          sizes: [a.length, b.length],
          change
        };
      const edits = editScript(splitLines(textOf(a)), splitLines(textOf(b)));
      return {
        path: moveName(change),
        plus: edits.filter((e) => e.op === '+').length,
        minus: edits.filter((e) => e.op === '-').length,
        binary: false,
        sizes: [a.length, b.length],
        change
      };
    })
  );
}
export async function statText(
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
    if (r.binary) return ` ${name} | Bin ${r.sizes[0]} -> ${r.sizes[1]} bytes`;
    const bar = (n: number): number => (n ? Math.max(1, Math.round(n * scale)) : 0);
    return ` ${name} | ${String(r.plus + r.minus).padStart(digits)}${r.plus + r.minus ? ' ' : ''}${paint(p, '32', '+'.repeat(bar(r.plus)))}${paint(p, '31', '-'.repeat(bar(r.minus)))}`;
  });
  const [plus, minus] = [rows.reduce((n, r) => n + r.plus, 0), rows.reduce((n, r) => n + r.minus, 0)];
  const total = ` ${rows.length} file${rows.length === 1 ? '' : 's'} changed${plus || !minus ? `, ${plus} insertion${plus === 1 ? '' : 's'}(+)` : ''}${minus || !plus ? `, ${minus} deletion${minus === 1 ? '' : 's'}(-)` : ''}`;
  return `${only === 'all' ? `${lines.join('\n')}\n` : ''}${total}\n`;
}
export const modeLines = (changes: Change[]): string =>
  changes
    .map((c) =>
      c.from
        ? ` rename ${moveName(c)} (${c.alike}%)\n`
        : !c.old
          ? ` create mode ${c.now?.mode} ${c.path}\n`
          : !c.now
            ? ` delete mode ${c.old.mode} ${c.path}\n`
            : c.old.mode !== c.now.mode
              ? ` mode change ${c.old.mode} => ${c.now.mode} ${c.path}\n`
              : ''
    )
    .join('');

export const indexTree = (index: IndexEntry[]): Map<string, TreeEntry> =>
  new Map(index.filter((e) => !e.stage).map((e) => [e.path, { mode: e.mode, sha: e.sha }]));

/** Lets the player write a message in their editor. */
export async function editMessage(p: Proc, repo: Repo, initial: string, notes: string): Promise<string> {
  const file = `${repo.dir}/COMMIT_EDITMSG`;
  const editor =
    p.env.GIT_EDITOR || (await setting(p, repo, 'core.editor')) || p.env.VISUAL || p.env.EDITOR || 'nano';
  // One that needs no terminal, such as `true` or a script, has to be named for it.
  if (!p.tty && !p.env.GIT_EDITOR)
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
  const code = await p.exec(['sh', '-c', `${editor} "$1"`, editor, file]);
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

export function blockedText(
  result: { blocked: string[]; untracked: string[] },
  verb: 'checkout' | 'merge'
): string {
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

/** Merges a commit into the work tree and index. Returns the paths left in conflict, or what stood in the way. */
export async function threeWay(
  repo: Repo,
  input: { base: string | null; theirs: string; label: string; mine?: string; favor?: 'ours' | 'theirs' }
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
  /** One side moved the file, the other one changed it: both happen. */
  const together = new Map<string, { from: string; o: string; t: string }>();
  const movesOf = async (side: Map<string, TreeEntry>): Promise<Change[]> =>
    (await withMoves(repo, compare(base, side))).filter((c) => c.from && !base.has(c.path));
  const mine = await movesOf(ours);
  for (const { from = '', path } of await movesOf(theirs))
    if (mine.some((c) => c.from === from && c.path === path)) together.set(path, { from, o: path, t: path });
    else if (ours.has(from) && !ours.has(path) && ours.get(from)?.sha !== base.get(from)?.sha)
      together.set(path, { from, o: from, t: path });
  for (const { from = '', path } of mine)
    if (!together.has(path) && theirs.has(from) && !theirs.has(path))
      together.set(path, { from, o: path, t: from });
  const left = new Set([...together.values()].map((m) => m.from));
  for (const path of [...new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])].sort()) {
    if (left.has(path)) continue;
    const move = together.get(path);
    const [b, o, t] = [base.get(move?.from ?? path), ours.get(move?.o ?? path), theirs.get(move?.t ?? path)];
    const names = [input.mine ?? 'HEAD', input.label].map((name, i) =>
      move && move.o !== move.t ? `${name}:${i ? move.t : move.o}` : name
    );
    if (t?.sha === b?.sha || o?.sha === t?.sha) {
      if (!move || move.o === path) continue;
    } else if (
      state.staged.has(path) ||
      state.unstaged.has(path) ||
      (move && (state.staged.has(move.o) || state.unstaged.has(move.o))) ||
      (!o && state.untracked.includes(path))
    )
      dirty.push(path);
    if (move && move.o !== path)
      work.push(async () => {
        await repo.removeFile(move.o);
        next.delete(move.o);
        if (t?.sha === b?.sha && o) next.set(path, [await repo.checkoutFile(path, o)]);
      });
    if (t?.sha === b?.sha) continue;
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
    const [was, own, other] = [await text(b), await text(o), await text(t)];
    const binary = [was, own, other].some((part) => isBinaryContent(bytesOf(part.slice(0, 8000))));
    const merged = binary
      ? { conflicts: input.favor ? 0 : 1, text: '' }
      : mergeText(was, own, other, names as [string, string], input.favor);
    if (binary && merged.conflicts)
      messages.push(`warning: Cannot merge binary files: ${path} (${names[0]} vs. ${names[1]})`);
    messages.push(`Auto-merging ${path}`);
    if (merged.conflicts) {
      conflicts.push(path);
      messages.push(`CONFLICT (${b ? 'content' : 'add/add'}): Merge conflict in ${path}`);
    }
    work.push(async () => {
      // Bytes cannot be put together: one version stays, whole.
      if (binary) {
        const entry = await repo.checkoutFile(path, input.favor === 'theirs' ? t : o);
        next.set(path, merged.conflicts ? stages : [entry]);
      } else if (merged.conflicts) {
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

export const ZERO = '0'.repeat(40);

/** What the commit of a stopped merge or pick is going to say: the message, and which files were in conflict. */
export const withConflicts = (message: string, paths: string[]): string =>
  paths.length
    ? `${message.trimEnd()}\n\n# Conflicts:\n${paths.map((path) => `#\t${path}\n`).join('')}`
    : `${message.trimEnd()}\n`;
export const withoutNotes = (message: string): string =>
  message
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
