import { basename, dirname, normalizePath } from '@/kernel/vfs';
import type { DiskUse } from '../host/host';
import { globToRegex } from '../lang/glob';
import { FsError, reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { toBytes, toText } from '../host/streams';
import { columns } from '../tty/readline';
import { textWidth } from '../tty/width';
import { human, isBinaryContent, modeString, parseSize, stamp, table } from './util';
import type { Stat } from '../host/fs';
import type { Proc, Program } from '../host/proc';

/* --------------------------------------------------------- ls ------------------------------------------------------ */

const ARCHIVE = /\.(tar|tgz|zip|gz|bz2|xz|zst|7z|rar|deb|rpm|jar|whl)$/i;
const IMAGE = /\.(jpe?g|png|gif|bmp|svg|webp|tiff?|mp4|mkv|webm|mov|avi)$/i;
const AUDIO = /\.(mp3|wav|flac|ogg|m4a|opus)$/i;

function colorOf(stat: Stat, broken = false): string {
  if (stat.type === 'dir') return stat.mode & 0o1000 ? '30;42' : '01;34';
  if (stat.type === 'link') return broken ? '40;31;01' : '01;36';
  if (stat.type === 'char' || stat.type === 'block') return '40;33;01';
  if (stat.mode & 0o111) return '01;32';
  if (ARCHIVE.test(stat.name)) return '01;31';
  if (IMAGE.test(stat.name)) return '01;35';
  return AUDIO.test(stat.name) ? '00;36' : '';
}

export const paintName = (name: string, code: string): string =>
  code ? `\x1b[0m\x1b[${code}m${name}\x1b[0m` : name;
const quoteName = (name: string): string =>
  /^[^\s'"$`\\*?!&;|<>(){}[\]#~=]+$/.test(name) ? name : name.includes("'") ? `"${name}"` : `'${name}'`;

export const ls: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'laAh1trRSsidFGpcuUXnogkmxCLqQNHB',
    {
      all: 'a',
      'almost-all': 'A',
      'human-readable': 'h',
      si: 'si',
      reverse: 'r',
      recursive: 'R',
      size: 's',
      inode: 'i',
      directory: 'd',
      classify: 'F',
      'color?': 'color',
      'sort:': 'sort',
      'time-style:': 'style',
      'full-time': 'full',
      'no-group': 'G',
      'group-directories-first': 'first',
      'time:': 'time',
      'block-size:': 'block',
      'hide:': 'hide',
      dereference: 'L'
    },
    { status: 2 }
  );
  const long = !!(opts.l || opts.n || opts.o || opts.g || opts.full);
  const color = opts.color === true || opts.color === 'always' || (opts.color === 'auto' && p.isTty);
  const byTime = opts.t || opts.sort === 'time';
  const bySize = opts.S || opts.sort === 'size';
  const byExt = opts.X || opts.sort === 'extension';
  const hide = typeof opts.hide === 'string' ? globToRegex(opts.hide) : null;

  const order = (list: Stat[]): Stat[] => {
    const sorted = [...list];
    if (byTime) sorted.sort((a, b) => b.mtime - a.mtime);
    else if (bySize) sorted.sort((a, b) => b.size - a.size);
    else if (byExt) sorted.sort((a, b) => extension(a.name).localeCompare(extension(b.name)));
    if (opts.r) sorted.reverse();
    if (opts.first) sorted.sort((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir'));
    return sorted;
  };
  const suffix = (stat: Stat): string => {
    if (stat.type === 'dir' && (opts.F || opts.p)) return '/';
    if (!opts.F) return '';
    return stat.type === 'link' ? (long ? '' : '@') : stat.type === 'file' && stat.mode & 0o111 ? '*' : '';
  };

  const show = async (list: Stat[], total: boolean): Promise<void> => {
    const broken = new Set<Stat>();
    for (const stat of list) if (stat.type === 'link' && !(await p.fs.exists(stat.path))) broken.add(stat);
    const label = (stat: Stat): string => {
      const name = p.isTty && !opts.N ? quoteName(stat.name) : stat.name;
      return (color ? paintName(name, colorOf(stat, broken.has(stat))) : name) + suffix(stat);
    };
    const blocks = (stat: Stat): number => (stat.type === 'link' ? 0 : Math.ceil(stat.size / 4096) * 4);
    const size = (stat: Stat): string =>
      stat.device ?? (opts.h ? human(stat.size) : opts.si ? human(stat.size, 1000) : String(stat.size));
    if (!long) {
      const names = list.map((s) => (opts.s ? `${blocks(s)} ` : '') + label(s));
      if (opts.m) p.line(names.join(', '));
      else if (opts['1'] || (!p.isTty && !opts.C)) for (const name of names) p.line(name);
      else if (names.length) p.out(columns(names, p.cols));
      return;
    }
    if (total) {
      const sum = list.reduce((n, s) => n + blocks(s), 0);
      p.line(`total ${opts.h ? human(sum * 1024) : sum}`);
    }
    const recent = p.fs.now() - 183 * 864e5;
    const when = (stat: Stat): string => {
      if (opts.full || opts.style === 'full-iso') return stamp(p.host, '%Y-%m-%d %H:%M:%S.%N %z', stat.mtime);
      if (opts.style === 'long-iso') return stamp(p.host, '%Y-%m-%d %H:%M', stat.mtime);
      if (typeof opts.style === 'string' && opts.style.startsWith('+'))
        return stamp(p.host, opts.style.slice(1), stat.mtime);
      return stamp(
        p.host,
        stat.mtime < recent || stat.mtime > p.fs.now() + 60_000 ? '%b %e  %Y' : '%b %e %H:%M',
        stat.mtime
      );
    };
    const rows = await Promise.all(
      list.map(async (stat) => {
        const links =
          stat.type === 'dir'
            ? 2 + (await p.fs.list(stat.path).catch(() => [])).filter((c) => c.type === 'dir').length
            : 1;
        const target = stat.link === undefined ? null : await p.fs.stat(stat.path).catch(() => null);
        const { accounts } = p.host;
        const owner = opts.n ? String(accounts.user(stat.owner)?.uid ?? stat.owner) : stat.owner;
        const group = opts.n ? String(accounts.group(stat.group)?.gid ?? stat.group) : stat.group;
        return {
          cells: [
            ...(opts.s ? [String(blocks(stat))] : []),
            modeString(stat.mode, stat.type),
            String(links),
            ...(opts.g ? [] : [owner]),
            ...(opts.G || opts.o ? [] : [group]),
            size(stat),
            when(stat)
          ],
          name:
            label(stat) +
            (stat.link === undefined
              ? ''
              : ` -> ${color && target ? paintName(stat.link, colorOf(target)) : stat.link}`)
        };
      })
    );
    const count = rows[0]?.cells.length ?? 0;
    const widths = Array.from({ length: count }, (_, i) => Math.max(...rows.map((r) => r.cells[i].length)));
    const first = opts.s ? 1 : 0;
    for (const { cells, name } of rows)
      p.line(
        `${cells
          .map((c, i) =>
            i === first + 1 || i === count - 2 || (opts.s && i === 0)
              ? c.padStart(widths[i])
              : c.padEnd(widths[i])
          )
          .join(' ')} ${name}`
      );
  };

  const files: Stat[] = [];
  const dirs: { shown: string; path: string }[] = [];
  let status = 0;
  for (const name of rest.length ? rest : ['.']) {
    const path = p.path(name);
    const link = await p.fs.stat(path, { follow: false });
    const stat =
      link?.type === 'link' && long && !name.endsWith('/') ? link : ((await p.fs.stat(path)) ?? link);
    if (!stat) {
      p.err(`ls: cannot access '${name}': No such file or directory\n`);
      status = 2;
    } else if (stat.type === 'dir' && !opts.d) dirs.push({ shown: name, path });
    else files.push({ ...stat, name });
  }
  if (files.length) await show(order(files), false);
  const headed = rest.length > 1 || !!opts.R;
  let started = files.length > 0;
  const visit = async (shown: string, path: string): Promise<void> => {
    if (headed) p.line(`${started ? '\n' : ''}${shown}:`);
    started = true;
    let list = (await p.fs.list(path)).filter(
      (s) => (opts.a || opts.A || opts.f || !s.name.startsWith('.')) && !hide?.test(s.name)
    );
    list = order(list);
    if (opts.a) {
      const self = (await p.fs.stat(path)) as Stat;
      const parent = (await p.fs.stat(dirname(self.path))) as Stat;
      list.unshift({ ...self, name: '.' }, { ...parent, name: '..' });
    }
    await show(list, true);
    if (opts.R)
      for (const s of list)
        if (s.type === 'dir' && s.name !== '.' && s.name !== '..')
          await visit(`${shown.replace(/\/$/, '')}/${s.name}`, s.path);
  };
  for (const { shown, path } of dirs) await visit(shown, path);
  return status;
};
const extension = (name: string): string => /\.[^.]*$/.exec(name)?.[0] ?? '';

export const tree: Program = async (p) => {
  const { opts, rest } = options(p, 'adfshL:I:P:C', { dirsfirst: 'first', noreport: 'quiet', du: 'du' });
  const depth = opts.L ? Number(opts.L) : Infinity;
  const ignore = typeof opts.I === 'string' ? opts.I.split('|').map((g) => globToRegex(g)) : [];
  const only = typeof opts.P === 'string' ? globToRegex(opts.P) : null;
  let dirs = 0;
  let files = 0;
  const paint = (stat: Stat, name: string): string =>
    p.isTty || opts.C ? paintName(name, colorOf(stat)) : name;
  const walk = async (path: string, prefix: string, level: number, shown: string): Promise<void> => {
    if (level > depth) return;
    let list = (await p.fs.list(path)).filter(
      (s) =>
        (opts.a || !s.name.startsWith('.')) &&
        (!opts.d || s.type === 'dir') &&
        !ignore.some((g) => g.test(s.name)) &&
        (!only || s.type === 'dir' || only.test(s.name))
    );
    if (opts.first) list = [...list.filter((s) => s.type === 'dir'), ...list.filter((s) => s.type !== 'dir')];
    for (const [i, stat] of list.entries()) {
      const last = i === list.length - 1;
      const size = opts.h
        ? `[${human(stat.size).padStart(4)}]  `
        : opts.s
          ? `[${String(stat.size).padStart(10)}]  `
          : '';
      const name = opts.f ? `${shown}/${stat.name}` : stat.name;
      p.line(
        `${prefix}${last ? '└── ' : '├── '}${size}${paint(stat, name)}${stat.link === undefined ? '' : ` -> ${stat.link}`}`
      );
      if (stat.type === 'dir') {
        dirs++;
        await walk(stat.path, `${prefix}${last ? '    ' : '│   '}`, level + 1, `${shown}/${stat.name}`);
      } else files++;
    }
  };
  for (const name of rest.length ? rest : ['.']) {
    const stat = await p.fs.stat(p.path(name));
    p.line(stat ? paint(stat, name) : `${name}  [error opening dir]`);
    if (stat?.type === 'dir') await walk(p.path(name), '', 1, name);
  }
  if (!opts.quiet)
    p.line(
      `\n${dirs} director${dirs === 1 ? 'y' : 'ies'}${opts.d ? '' : `, ${files} file${files === 1 ? '' : 's'}`}`
    );
};

/* ----------------------------------------------- copy, move, remove ------------------------------------------------ */

/** Resolves "SOURCE... DEST" to pairs, with coreutils' complaints. */
async function pairs(p: Proc, rest: string[], target?: string | true): Promise<[string, string][]> {
  const list = [...rest];
  if (!list.length)
    throw new Fatal(
      `${p.name}: missing file operand\nTry '${p.name} --help' for more information.`,
      1,
      false
    );
  const into = typeof target === 'string' ? target : (list.pop() as string);
  if (!list.length)
    throw new Fatal(
      `${p.name}: missing destination file operand after '${into}'\nTry '${p.name} --help' for more information.`,
      1,
      false
    );
  const isDir = await p.fs.isDir(p.path(into));
  if (!isDir && (list.length > 1 || typeof target === 'string'))
    throw new Fatal(`target '${into}': No such file or directory`);
  return list.map((from) => [
    from,
    isDir ? `${into.replace(/\/$/, '')}/${basename(normalizePath(from, p.cwd))}` : into
  ]);
}

async function confirm(p: Proc, question: string): Promise<boolean> {
  return /^y/i.test((await p.ask(`${p.name}: ${question} `)) ?? '');
}

export const cp: Program = async (p) => {
  const { opts, rest } = options(p, 'rRafvinpudLPTt:l', {
    recursive: 'r',
    archive: 'a',
    force: 'f',
    verbose: 'v',
    interactive: 'i',
    'no-clobber': 'n',
    update: 'u',
    'preserve?': 'p',
    parents: 'parents',
    'target-directory:': 't'
  });
  const deep = opts.r || opts.R || opts.a;
  const preserve = !!(opts.p || opts.a);
  let status = 0;
  const copyOne = async (from: string, to: string): Promise<void> => {
    const source = await p.fs.stat(p.path(from), { follow: !opts.a && !opts.P });
    if (!source) {
      p.err(`cp: cannot stat '${from}': No such file or directory\n`);
      status = 1;
      return;
    }
    if (source.type === 'dir') {
      if (!deep) {
        p.err(`cp: -r not specified; omitting directory '${from}'\n`);
        status = 1;
        return;
      }
      if (`${p.fs.real(p.path(to))}/`.startsWith(`${source.path}/`)) {
        p.err(`cp: cannot copy a directory, '${from}', into itself, '${to}'\n`);
        status = 1;
        return;
      }
      await p.fs.mkdir(p.path(to), { parents: true });
      if (opts.v) p.line(`'${from}' -> '${to}'`);
      for (const child of await p.fs.list(p.path(from)))
        await copyOne(`${from.replace(/\/$/, '')}/${child.name}`, `${to}/${child.name}`);
      return;
    }
    const existing = await p.fs.stat(p.path(to));
    if (existing && existing.path === source.path) {
      p.err(`cp: '${from}' and '${to}' are the same file\n`);
      status = 1;
      return;
    }
    if (existing && (opts.n || (opts.u && existing.mtime >= source.mtime))) return;
    if (existing && opts.i && !(await confirm(p, `overwrite '${to}'?`))) return;
    try {
      if (source.type === 'link') await p.fs.symlink(source.link ?? '', p.path(to));
      else await p.fs.copyFile(p.path(from), p.path(to), { preserve });
    } catch (error) {
      p.err(`cp: cannot create regular file '${to}': ${reason(error)}\n`);
      status = 1;
      return;
    }
    if (opts.v) p.line(`'${from}' -> '${to}'`);
    p.job.check();
  };
  for (const [from, to] of await pairs(p, rest, opts.t)) await copyOne(from, to);
  return status;
};

export const mv: Program = async (p) => {
  const { opts, rest } = options(p, 'fivnut:T', {
    force: 'f',
    interactive: 'i',
    verbose: 'v',
    'no-clobber': 'n',
    update: 'u',
    'target-directory:': 't'
  });
  let status = 0;
  for (const [from, to] of await pairs(p, rest, opts.t)) {
    const source = await p.fs.stat(p.path(from), { follow: false });
    if (!source) {
      p.err(`mv: cannot stat '${from}': No such file or directory\n`);
      status = 1;
      continue;
    }
    const existing = await p.fs.stat(p.path(to));
    if (existing?.path === source.path) {
      p.err(`mv: '${from}' and '${to}' are the same file\n`);
      status = 1;
      continue;
    }
    if (`${p.path(to)}/`.startsWith(`${source.path}/`)) {
      p.err(`mv: cannot move '${from}' to a subdirectory of itself, '${to}'\n`);
      status = 1;
      continue;
    }
    if (existing && opts.n) continue;
    if (existing && opts.i && !(await confirm(p, `overwrite '${to}'?`))) continue;
    if (existing?.type === 'dir' && source.type !== 'dir') {
      p.err(`mv: cannot overwrite directory '${to}' with non-directory\n`);
      status = 1;
      continue;
    }
    try {
      await p.fs.rename(p.path(from), p.path(to));
      if (opts.v) p.line(`renamed '${from}' -> '${to}'`);
    } catch (error) {
      p.err(`mv: cannot move '${from}' to '${to}': ${reason(error)}\n`);
      status = 1;
    }
  }
  return status;
};

export const rm: Program = async (p) => {
  const { opts, rest } = options(p, 'rRfivId', {
    recursive: 'r',
    force: 'f',
    verbose: 'v',
    dir: 'd',
    'interactive?': 'i',
    'no-preserve-root': 'root',
    'preserve-root': 'keep'
  });
  const deep = opts.r || opts.R;
  if (!rest.length) {
    if (opts.f) return 0;
    throw new Fatal("rm: missing operand\nTry 'rm --help' for more information.", 1, false);
  }
  let status = 0;
  const complain = (text: string): void => {
    p.err(`rm: ${text}\n`);
    status = 1;
  };
  for (const name of rest) {
    if (/(^|\/)\.\.?\/?$/.test(name)) {
      complain(`refusing to remove '.' or '..' directory: skipping '${name}'`);
      continue;
    }
    const path = p.path(name);
    if (path === '/' && deep && !opts.root) {
      p.err(
        "rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n"
      );
      return 1;
    }
    const stat = await p.fs.stat(path, { follow: false });
    if (!stat) {
      if (!opts.f) complain(`cannot remove '${name}': No such file or directory`);
      continue;
    }
    if (stat.type === 'dir' && !deep) {
      if (opts.d && !(await p.fs.list(path)).length) await p.fs.rm(path);
      else complain(`cannot remove '${name}': Is a directory`);
      continue;
    }
    const kind =
      stat.type === 'dir'
        ? 'directory'
        : stat.type === 'link'
          ? 'symbolic link'
          : stat.size
            ? 'regular file'
            : 'regular empty file';
    if (opts.i && !(await confirm(p, `remove ${kind} '${name}'?`))) continue;
    try {
      if (stat.type === 'dir' && opts.v)
        for await (const { stat: child } of p.fs.walk(path))
          p.line(`removed '${name}${child.path.slice(path.length)}'`);
      if (path === '/') {
        for (const child of await p.fs.list('/'))
          await p.fs.rm(child.path).catch((e) => complain(`cannot remove '${child.path}': ${reason(e)}`));
        continue;
      }
      // A mount point stays, its contents go.
      if (p.fs.mounts.some((m) => m.at === path)) {
        for (const child of await p.fs.list(path)) await p.fs.rm(child.path);
        throw new FsError('EBUSY');
      }
      await p.fs.rm(path);
      if (opts.v) p.line(`removed ${stat.type === 'dir' ? 'directory ' : ''}'${name}'`);
    } catch (error) {
      complain(`cannot remove '${name}': ${reason(error)}`);
    }
    p.job.check();
  }
  return status;
};

export const mkdir: Program = async (p) => {
  const { opts, rest } = options(p, 'pvm:', { parents: 'p', verbose: 'v', 'mode:': 'm' });
  if (!rest.length)
    throw new Fatal("mkdir: missing operand\nTry 'mkdir --help' for more information.", 1, false);
  let status = 0;
  for (const name of rest)
    try {
      await p.fs.mkdir(p.path(name), { parents: !!opts.p });
      if (typeof opts.m === 'string') await p.fs.chmod(p.path(name), parseInt(opts.m, 8));
      if (opts.v) p.line(`mkdir: created directory '${name}'`);
    } catch (error) {
      p.err(`mkdir: cannot create directory '${name}': ${reason(error)}\n`);
      status = 1;
    }
  return status;
};

export const rmdir: Program = async (p) => {
  const { rest } = options(p, 'pv', { parents: 'p', verbose: 'v' });
  let status = 0;
  for (const name of rest) {
    const stat = await p.fs.stat(p.path(name));
    const problem = !stat
      ? 'No such file or directory'
      : stat.type !== 'dir'
        ? 'Not a directory'
        : (await p.fs.list(p.path(name))).length
          ? 'Directory not empty'
          : null;
    if (problem) {
      p.err(`rmdir: failed to remove '${name}': ${problem}\n`);
      status = 1;
    } else await p.fs.rm(p.path(name));
  }
  return status;
};

/** Dates people give to touch -d and date -d. */
export function parseDate(text: string, now: number): number | null {
  const clean = text.trim();
  if (/^@\d+(\.\d+)?$/.test(clean)) return Number(clean.slice(1)) * 1000;
  let at = now;
  let rest = clean.toLowerCase();
  const day = 864e5;
  if (/^(now|today)/.test(rest)) rest = rest.replace(/^(now|today)/, '');
  else if (rest.startsWith('yesterday')) [at, rest] = [now - day, rest.slice(9)];
  else if (rest.startsWith('tomorrow')) [at, rest] = [now + day, rest.slice(8)];
  const units: Record<string, number> = {
    sec: 1e3,
    second: 1e3,
    min: 6e4,
    minute: 6e4,
    hour: 36e5,
    day,
    week: 7 * day,
    fortnight: 14 * day
  };
  rest = rest.trim();
  while (rest) {
    const match = /^(next|last|[+-]?\s*\d+)\s*([a-z]+?)s?(\s+ago)?(?=\s|$|[+-])\s*/.exec(rest);
    if (!match) break;
    const amount =
      (match[1] === 'next' ? 1 : match[1] === 'last' ? -1 : Number(match[1].replace(/\s/g, ''))) *
      (match[3] ? -1 : 1);
    if (match[2] === 'month' || match[2] === 'year') {
      const date = new Date(at);
      if (match[2] === 'month') date.setUTCMonth(date.getUTCMonth() + amount);
      else date.setUTCFullYear(date.getUTCFullYear() + amount);
      at = date.getTime();
    } else if (units[match[2]]) at += amount * units[match[2]];
    else return null;
    rest = rest.slice(match[0].length);
  }
  if (!rest) return at;
  if (at !== now) return null;
  const iso = /^\d{4}-\d\d-\d\d([ t]\d\d:\d\d(:\d\d(\.\d+)?)?)?$/.test(rest)
    ? `${rest.replace(' ', 'T').toUpperCase()}${rest.length > 10 ? 'Z' : ''}`
    : clean;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? null : parsed;
}

export const touch: Program = async (p) => {
  const { opts, rest } = options(p, 'acmd:t:r:', { 'no-create': 'c', 'date:': 'd', 'reference:': 'r' });
  if (!rest.length)
    throw new Fatal("touch: missing file operand\nTry 'touch --help' for more information.", 1, false);
  let at: number | null = null;
  if (typeof opts.d === 'string') {
    at = parseDate(opts.d, p.fs.now());
    if (at === null) throw new Fatal(`invalid date format '${opts.d}'`);
  } else if (typeof opts.r === 'string') at = (await p.statOf(opts.r)).mtime;
  let status = 0;
  for (const name of rest) {
    const path = p.path(name);
    const stat = await p.fs.stat(path);
    if (!stat && opts.c) continue;
    try {
      if (!stat) await p.fs.write(name.endsWith('/') ? `${path}/` : path, '');
      if (stat || at !== null) await p.fs.utimes(path, at ?? p.fs.now());
    } catch (error) {
      p.err(`touch: cannot touch '${name}': ${reason(error)}\n`);
      status = 1;
    }
  }
  return status;
};

export const ln: Program = async (p) => {
  const { opts, rest } = options(p, 'sfvnrT', {
    symbolic: 's',
    force: 'f',
    verbose: 'v',
    'no-dereference': 'n'
  });
  if (!rest.length)
    throw new Fatal("ln: missing file operand\nTry 'ln --help' for more information.", 1, false);
  const target = rest[0];
  let link = rest[1] ?? basename(target);
  if ((await p.fs.isDir(p.path(link))) && !opts.n) link = `${link.replace(/\/$/, '')}/${basename(target)}`;
  const path = p.path(link);
  if (await p.fs.stat(path, { follow: false })) {
    if (!opts.f)
      throw new Fatal(`failed to create ${opts.s ? 'symbolic' : 'hard'} link '${link}': File exists`);
    await p.fs.rm(path);
  }
  if (opts.s) await p.fs.symlink(target, path);
  else {
    const stat = await p.fs.stat(p.path(target));
    if (!stat) throw new Fatal(`failed to access '${target}': No such file or directory`);
    if (stat.type === 'dir') throw new Fatal(`${target}: hard link not allowed for directory`);
    await p.fs.copyFile(p.path(target), path, { preserve: true });
  }
  if (opts.v) p.line(`'${link}' -> '${target}'`);
};

/** chmod's mode argument applied to a current mode. */
export function applyMode(spec: string, mode: number, isDir: boolean): number | null {
  if (/^[0-7]{1,4}$/.test(spec)) return parseInt(spec, 8);
  let next = mode;
  for (const clause of spec.split(',')) {
    const match = /^([ugoa]*)([-+=])([rwxXst]*)$/.exec(clause);
    if (!match) return null;
    const [, who, op, what] = match;
    const groups = !who || who.includes('a') ? ['u', 'g', 'o'] : [...who];
    let bits = 0;
    if (what.includes('r')) bits |= 4;
    if (what.includes('w')) bits |= 2;
    if (what.includes('x') || (what.includes('X') && (isDir || mode & 0o111))) bits |= 1;
    for (const group of groups) {
      const shift = group === 'u' ? 6 : group === 'g' ? 3 : 0;
      const mask = (!who && op !== '-' && shift < 6 ? bits & ~2 : bits) << shift;
      if (op === '+') next |= mask;
      else if (op === '-') next &= ~mask;
      else next = (next & ~(7 << shift)) | mask;
    }
    if (what.includes('t')) next = op === '-' ? next & ~0o1000 : next | 0o1000;
  }
  return next;
}

export const chmod: Program = async (p) => {
  // A mode like -x or -rw would look like options.
  const args = p.args.filter((a) => !/^-([rwxXst]+|[ugoa]+[-+=].*)$/.test(a));
  const minus = p.args.find((a) => /^-[rwxXst]+$/.test(a));
  const { opts, rest } = options(p, 'Rvfc', { recursive: 'R', verbose: 'v' }, { args });
  const spec = minus ?? rest.shift();
  if (!spec || !rest.length)
    throw new Fatal(
      `chmod: missing operand${spec ? ` after '${spec}'` : ''}\nTry 'chmod --help' for more information.`,
      1,
      false
    );
  let status = 0;
  const change = async (path: string, shown: string): Promise<void> => {
    const stat = await p.fs.stat(path);
    if (!stat) {
      p.err(`chmod: cannot access '${shown}': No such file or directory\n`);
      status = 1;
      return;
    }
    const mode = applyMode(spec, stat.mode, stat.type === 'dir');
    if (mode === null) throw new Fatal(`invalid mode: '${spec}'\nTry 'chmod --help' for more information.`);
    await p.fs.chmod(path, mode).catch((error) => {
      p.err(`chmod: changing permissions of '${shown}': ${reason(error)}\n`);
      status = 1;
    });
    if (opts.v)
      p.line(
        `mode of '${shown}' changed from ${stat.mode.toString(8).padStart(4, '0')} (${modeString(stat.mode, 'file').slice(1)}) to ${mode.toString(8).padStart(4, '0')} (${modeString(mode, 'file').slice(1)})`
      );
  };
  for (const name of rest) {
    await change(p.path(name), name);
    if (opts.R && (await p.fs.isDir(p.path(name))))
      for await (const { stat } of p.fs.walk(p.path(name))) await change(stat.path, stat.path);
  }
  return status;
};

/* ----------------------------------------------------- inspection -------------------------------------------------- */

export const stat: Program = async (p) => {
  const { opts, rest } = options(p, 'c:Lft', { 'format:': 'c', 'printf:': 'printf' });
  if (!rest.length)
    throw new Fatal("stat: missing operand\nTry 'stat --help' for more information.", 1, false);
  let status = 0;
  for (const name of rest) {
    const s = await p.fs.stat(p.path(name), { follow: !!opts.L });
    if (!s) {
      p.err(`stat: cannot statx '${name}': No such file or directory\n`);
      status = 1;
      continue;
    }
    const kind = {
      file: s.size ? 'regular file' : 'regular empty file',
      dir: 'directory',
      link: 'symbolic link',
      char: 'character special file',
      block: 'block special file'
    }[s.type];
    const inode = [...s.path].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 90_000_000;
    const octal = s.mode.toString(8).padStart(4, '0');
    const id = p.host.accounts.user(s.owner)?.uid ?? Number(s.owner) ?? 0;
    const gid = p.host.accounts.group(s.group)?.gid ?? id;
    const format = opts.c ?? opts.printf;
    if (typeof format === 'string') {
      const values: Record<string, string> = {
        n: name,
        N: `'${name}'`,
        s: String(s.size),
        a: s.mode.toString(8),
        A: modeString(s.mode, s.type),
        U: s.owner,
        G: s.group,
        u: String(id),
        g: String(gid),
        F: kind,
        i: String(inode),
        h: '1',
        Y: String(Math.floor(s.mtime / 1000)),
        X: String(Math.floor(s.mtime / 1000)),
        Z: String(Math.floor(s.mtime / 1000)),
        y: stamp(p.host, '%Y-%m-%d %H:%M:%S.%N %z', s.mtime),
        b: String(Math.ceil(s.size / 512)),
        B: '512'
      };
      p.out(
        format.replace(/%([a-zA-Z%])/g, (_, c: string) => (c === '%' ? '%' : (values[c] ?? '?'))) +
          (opts.c ? '\n' : '')
      );
      continue;
    }
    const time = stamp(p.host, '%Y-%m-%d %H:%M:%S.%N %z', s.mtime);
    p.line(`  File: ${name}${s.link === undefined ? '' : ` -> ${s.link}`}`);
    p.line(
      `  Size: ${String(s.size).padEnd(16)}Blocks: ${String(Math.ceil(s.size / 4096) * 8).padEnd(11)}IO Block: 4096   ${kind}`
    );
    p.line(`Device: 0,57\tInode: ${String(inode).padEnd(12)}Links: ${s.type === 'dir' ? 2 : 1}`);
    p.line(
      `Access: (${octal}/${modeString(s.mode, s.type)})  Uid: (${String(id).padStart(5)}/${s.owner.padStart(8)})   Gid: (${String(gid).padStart(5)}/${s.group.padStart(8)})`
    );
    p.line(`Access: ${time}\nModify: ${time}\nChange: ${time}\n Birth: ${time}`);
  }
  return status;
};

export const du: Program = async (p) => {
  const { opts, rest } = options(p, 'hsackd:bmx', {
    'human-readable': 'h',
    summarize: 's',
    all: 'a',
    total: 'c',
    'max-depth:': 'd',
    bytes: 'b',
    'apparent-size': 'apparent',
    'exclude:': 'exclude'
  });
  const depth = opts.s ? 0 : opts.d ? Number(opts.d) : Infinity;
  const exclude = typeof opts.exclude === 'string' ? globToRegex(opts.exclude) : null;
  const size = (bytes: number): string =>
    opts.h ? human(bytes) : opts.b ? String(bytes) : String(Math.ceil(bytes / (opts.m ? 1048576 : 1024)));
  const round = (s: Stat): number => (opts.b || opts.apparent ? s.size : Math.ceil(s.size / 4096) * 4096);
  let total = 0;
  let status = 0;
  const visit = async (path: string, shown: string, level: number): Promise<number> => {
    const self = await p.fs.stat(path, { follow: level === 0 });
    if (!self) return 0;
    if (self.type !== 'dir') return round(self);
    let sum = round(self);
    for (const child of await p.fs.list(path)) {
      if (exclude?.test(child.name) || (level === 0 && path === '/' && /^(proc|sys|dev)$/.test(child.name)))
        continue;
      const name = `${shown.replace(/\/$/, '')}/${child.name}`;
      const bytes = await visit(child.path, name, level + 1);
      if (opts.a && child.type !== 'dir' && level + 1 <= depth) p.line(`${size(bytes)}\t${name}`);
      sum += bytes;
    }
    if (level <= depth) p.line(`${size(sum)}\t${shown}`);
    return sum;
  };
  for (const name of rest.length ? rest : ['.']) {
    const found = await p.fs.stat(p.path(name));
    if (!found) {
      p.err(`du: cannot access '${name}': No such file or directory\n`);
      status = 1;
      continue;
    }
    const bytes = await visit(p.path(name), name, 0);
    if (found.type !== 'dir') p.line(`${size(bytes)}\t${name}`);
    total += bytes;
  }
  if (opts.c) p.line(`${size(total)}\ttotal`);
  return status;
};

export const df: Program = async (p) => {
  const { opts, all, rest } = options(p, 'haHTilPkmx:t:B:', {
    'human-readable': 'h',
    si: 'H',
    'print-type': 'T',
    all: 'a',
    total: 'total',
    inodes: 'i',
    local: 'l',
    portability: 'P',
    'type:': 't',
    'exclude-type:': 'x',
    'block-size:': 'B',
    'output?': 'output',
    sync: 'sync'
  });
  const gib = 1024 ** 3;
  const known: DiskUse[] = await p.host.disks();
  const half = Math.max(64 * 1024 ** 2, (p.host.ramGb * gib) / 2);
  if (p.host.kind === 'owned')
    known.push(
      { device: 'tmpfs', type: 'tmpfs', at: '/run', size: (p.host.ramGb * gib) / 10, used: 1.4e6 },
      {
        device: 'tmpfs',
        type: 'tmpfs',
        at: '/dev/shm',
        size: p.host.storage.memorySize(
          p.host.record.kernel?.['mount:/dev/shm']?.match(/size=([^,]+)/)?.[1] ?? '50%'
        ),
        used: 0
      },
      { device: 'tmpfs', type: 'tmpfs', at: '/run/lock', size: 5 * 1024 ** 2, used: 0 }
    );
  else if (p.host.kind !== 'phone')
    known.push(
      { device: 'tmpfs', type: 'tmpfs', at: '/dev', size: 64 * 1024 ** 2, used: 0 },
      { device: 'shm', type: 'tmpfs', at: '/dev/shm', size: half, used: 0 }
    );
  let status = 0;
  let disks = known.filter((d, i) => !known.slice(i + 1).some((o) => o.at === d.at));
  if (rest.length) {
    disks = [];
    for (const name of rest) {
      const path = p.path(name);
      const block = p.host.kind === 'owned' ? p.host.storage.find(p.fs.real(path)) : undefined;
      const mounted = block && known.find((d) => d.device === block.path);
      if (mounted) {
        disks.push(mounted);
        continue;
      }
      if (!(await p.fs.exists(path))) {
        p.err(`df: ${name}: No such file or directory\n`);
        status = 1;
        continue;
      }
      const real = p.fs.real(path);
      const over = known
        .filter((d) => d.at === '/' || real === d.at || real.startsWith(`${d.at}/`))
        .sort((a, b) => b.at.length - a.at.length)[0];
      disks.push(over ?? known[0]);
    }
    if (!disks.length) return status;
  }
  if (all.t) disks = disks.filter((d) => all.t.some((t) => t.split(',').includes(d.type)));
  if (all.x) disks = disks.filter((d) => !all.x.some((t) => t.split(',').includes(d.type)));
  if (!disks.length) throw new Fatal('no file systems processed');
  const free = (d: DiskUse): number => Math.max(0, d.size - d.used - (d.reserved ?? 0));
  if (opts.total) {
    const add = (get: (d: DiskUse) => number): number => disks.reduce((n, d) => n + get(d), 0);
    disks = [
      ...disks,
      {
        device: 'total',
        type: '-',
        at: '-',
        size: add((d) => d.size),
        used: add((d) => d.used),
        reserved: add((d) => d.reserved ?? 0)
      }
    ];
  }
  let unit = opts.m ? 1024 ** 2 : 1024;
  let letter = '';
  if (typeof opts.B === 'string') {
    const m = /^(\d*)([KMGTP]?)(i?B)?$/i.exec(opts.B);
    if (!m) throw new Fatal(`invalid --block-size argument '${opts.B}'`);
    unit = Number(m[1] || 1) * (m[3] === 'B' ? 1000 : 1024) ** ' KMGTP'.indexOf(m[2].toUpperCase() || ' ');
    if (!m[1]) letter = `${m[2].toUpperCase()}${m[3] ?? ''}`;
  }
  const size = (bytes: number): string =>
    opts.h || opts.H
      ? bytes
        ? human(bytes, opts.H ? 1000 : 1024)
        : '0'
      : `${Math.ceil(bytes / unit)}${letter}`;
  const percent = (part: number, whole: number): string =>
    whole ? `${Math.min(100, Math.ceil((part / whole) * 100))}%` : '-';
  const inodes = (d: DiskUse): number => (d.type === 'vfat' ? 0 : Math.floor(d.size / 16384));
  const nodesUsed = (d: DiskUse): number =>
    d.type === 'vfat' ? 0 : d.at === '/' ? 214_000 : d.type === 'tmpfs' ? 1 : 3;
  const block =
    opts.h || opts.H
      ? 'Size'
      : opts.P && unit === 1024
        ? '1024-blocks'
        : `${unit === 1024 && !letter ? '1K' : unit === 1024 ** 2 && !letter ? '1M' : letter ? `1${letter}` : unit}-blocks`;
  const fields: Record<string, [string, (d: DiskUse) => string]> = {
    source: ['Filesystem', (d) => d.device],
    fstype: ['Type', (d) => d.type],
    itotal: ['Inodes', (d) => String(inodes(d))],
    iused: ['IUsed', (d) => String(nodesUsed(d))],
    iavail: ['IFree', (d) => String(inodes(d) - nodesUsed(d))],
    ipcent: ['IUse%', (d) => percent(nodesUsed(d), inodes(d))],
    size: [block, (d) => size(d.size)],
    used: ['Used', (d) => size(d.used)],
    avail: [opts.h || opts.H || opts.output ? 'Avail' : 'Available', (d) => size(free(d))],
    pcent: [opts.P ? 'Capacity' : 'Use%', (d) => percent(d.used, d.used + free(d))],
    file: ['File', (d) => rest[disks.indexOf(d)] ?? '-'],
    target: ['Mounted on', (d) => d.at]
  };
  let names = opts.i
    ? ['source', 'itotal', 'iused', 'iavail', 'ipcent', 'target']
    : ['source', ...(opts.T ? ['fstype'] : []), 'size', 'used', 'avail', 'pcent', 'target'];
  if (typeof opts.output === 'string') {
    names = opts.output.split(',');
    const bad = names.find((n) => !fields[n]);
    if (bad)
      throw new Fatal(`option --output: field '${bad}' unknown\nTry 'df --help' for more information.`);
  } else if (opts.output) names = Object.keys(fields);
  p.out(
    table(
      [names.map((n) => fields[n][0]), ...disks.map((d) => names.map((n) => fields[n][1](d)))],
      names.flatMap((n, i) => (/^(source|fstype|target|file)$/.test(n) ? [] : [i]))
    )
  );
  return status;
};

const MAGIC: [RegExp, string][] = [
  [/^\x89PNG/, 'PNG image data'],
  [/^\xff\xd8\xff/, 'JPEG image data, JFIF standard 1.01'],
  [/^GIF8/, 'GIF image data'],
  [/^PK\x03\x04/, 'Zip archive data, at least v2.0 to extract, compression method=deflate'],
  [/^\x1f\x8b/, 'gzip compressed data, from Unix'],
  [/^%PDF/, 'PDF document, version 1.7'],
  [
    /^\x7fELF/,
    'ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), dynamically linked, interpreter /lib64/ld-linux-x86-64.so.2, for GNU/Linux 3.2.0, stripped'
  ],
  [/^GGUF/, 'GGUF model file version 3'],
  [/^RIFF....WEBP/s, 'RIFF (little-endian) data, Web/P image'],
  [/^\0asm/, 'WebAssembly (wasm) binary module version 0x1 (MVP)'],
  [/^SQLite format 3/, 'SQLite 3.x database']
];

export function describeContent(bytes: Uint8Array, name: string): string {
  if (!bytes.length) return 'empty';
  const head = String.fromCharCode(...bytes.subarray(0, 512));
  const magic = MAGIC.find(([test]) => test.test(head));
  if (magic) return magic[1];
  if (isBinaryContent(bytes)) return 'data';
  const text = new TextDecoder().decode(bytes.subarray(0, 100_000));
  const encoding = /[^\x00-\x7f]/.test(text) ? 'Unicode text, UTF-8 text' : 'ASCII text';
  const shebang = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(text);
  if (shebang) {
    const program = (shebang[1].endsWith('/env') ? shebang[2] : shebang[1]) ?? '';
    if (/sh$/.test(program)) return `Bourne-Again shell script, ${encoding} executable`;
    if (/python/.test(program)) return `Python script, ${encoding} executable`;
    return `a ${shebang[1]} script, ${encoding} executable`;
  }
  if (/\.json$/.test(name) || /^\s*[{[]/.test(text)) {
    try {
      JSON.parse(new TextDecoder().decode(bytes));
      return 'JSON text data';
    } catch {
      // Not JSON after all.
    }
  }
  if (/^\s*<!doctype html|^\s*<(html|head|title|body|h[1-6]|table)\b/i.test(text))
    return `HTML document, ${encoding}`;
  if (/^\s*(import|from)\s+\w+/m.test(text) && /\.py$/.test(name))
    return `Python script, ${encoding} executable`;
  if (/#include\s*[<"]/.test(text)) return `C source, ${encoding}`;
  return `${encoding}${Math.max(...text.split('\n').map((l) => l.length)) > 300 ? ', with very long lines' : ''}${text.endsWith('\n') ? '' : ', with no line terminators'}`;
}

export const file: Program = async (p) => {
  const { opts, rest } = options(p, 'bLiz', { brief: 'b', mime: 'i' });
  const width = Math.max(...rest.map(textWidth)) + 2;
  for (const name of rest) {
    const s = await p.fs.stat(p.path(name), { follow: !!opts.L });
    const about = !s
      ? `cannot open \`${name}' (No such file or directory)`
      : s.type === 'dir'
        ? 'directory'
        : s.type === 'link'
          ? `symbolic link to ${s.link}`
          : s.type === 'char'
            ? `character special (${s.device?.replace(', ', '/')})`
            : describeContent(await p.fs.read(p.path(name)), name);
    p.line(opts.b ? about : `${`${name}:`.padEnd(width)}${about}`);
  }
};

export const readlink: Program = async (p) => {
  const { opts, rest } = options(p, 'fenm', { canonicalize: 'f' });
  for (const name of rest) {
    if (opts.f || opts.e || opts.m) p.line(p.fs.real(p.path(name)));
    else {
      const s = await p.fs.stat(p.path(name), { follow: false });
      if (s?.link === undefined) return 1;
      p.line(s.link);
    }
  }
};
export const realpath: Program = async (p) => {
  const { opts, rest } = options(p, 'emsqz', { 'relative-to:': 'to' });
  let status = 0;
  for (const name of rest) {
    const real = p.fs.real(p.path(name));
    if (!(await p.fs.exists(real)) && !opts.m) {
      p.warn(`${name}: No such file or directory`);
      status = 1;
    } else if (typeof opts.to === 'string') {
      const from = p.path(opts.to).split('/').filter(Boolean);
      const to = real.split('/').filter(Boolean);
      while (from.length && from[0] === to[0]) {
        from.shift();
        to.shift();
      }
      p.line([...from.map(() => '..'), ...to].join('/') || '.');
    } else p.line(real);
  }
  return status;
};
export const basenameCommand: Program = (p) => {
  const { opts, rest } = options(p, 'as:z', { multiple: 'a', 'suffix:': 's' });
  if (!rest.length)
    throw new Fatal("basename: missing operand\nTry 'basename --help' for more information.", 1, false);
  const many = opts.a || opts.s;
  const suffix = typeof opts.s === 'string' ? opts.s : many ? '' : (rest[1] ?? '');
  for (const name of many ? rest : rest.slice(0, 1)) {
    const base = name.replace(/\/+$/, '').split('/').pop() || '/';
    p.line(suffix && base !== suffix && base.endsWith(suffix) ? base.slice(0, -suffix.length) : base);
  }
};
export const dirnameCommand: Program = (p) => {
  if (!p.args.length)
    throw new Fatal("dirname: missing operand\nTry 'dirname --help' for more information.", 1, false);
  for (const name of p.args) {
    const clean = name.replace(/\/+$/, '');
    const slash = clean.lastIndexOf('/');
    p.line(slash < 0 ? '.' : clean.slice(0, slash) || '/');
  }
};

export const mktemp: Program = async (p) => {
  const { opts, rest } = options(p, 'dup:qt', { directory: 'd', 'tmpdir?': 'p', 'suffix:': 'suffix' });
  const template = rest[0] ?? 'tmp.XXXXXXXXXX';
  const random = (): string =>
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 62)];
  if (!/X{3,}/.test(template)) throw new Fatal(`too few X's in template '${template}'`);
  const name =
    template.replace(/X{3,}/, (x) => Array.from(x, random).join('')) +
    (typeof opts.suffix === 'string' ? opts.suffix : '');
  const path =
    rest[0] && !opts.p && !opts.t
      ? p.path(name)
      : `${typeof opts.p === 'string' ? opts.p : (p.env.TMPDIR ?? '/tmp')}/${name}`;
  if (!opts.u) {
    if (opts.d) await p.fs.mkdir(path);
    else await p.fs.write(path, '');
    await p.fs.chmod(path, opts.d ? 0o700 : 0o600);
  }
  p.line(rest[0] && !opts.p && !opts.t ? name : path);
};

export const truncate: Program = async (p) => {
  const { opts, rest } = options(p, 's:c', { 'size:': 's' });
  const size = parseSize(String(opts.s ?? ''));
  if (Number.isNaN(size)) throw new Fatal(`invalid number: '${opts.s ?? ''}'`);
  for (const name of rest) {
    const data = await p.fs.read(p.path(name)).catch(() => new Uint8Array());
    const keep = Math.min(size, 4 << 20);
    const out = new Uint8Array(keep);
    out.set(data.subarray(0, keep));
    await p.fs.write(p.path(name), out);
    if (size > keep) await p.fs.setNominalSize(p.path(name), size);
  }
};

/** 12 kB, 1.4 MB, 25 GB: rounded to the nearest, the way dd writes it. */
const decimal = (bytes: number, base = 1000, units = 'kMGT'): string => {
  let value = bytes;
  let unit = -1;
  while (value >= base && unit < 3) {
    value /= base;
    unit++;
  }
  return `${value < 10 && unit >= 0 ? value.toFixed(1) : Math.round(value)} ${units[unit] ?? ''}B`;
};
export const dd: Program = async (p) => {
  const args: Record<string, string> = {};
  for (const word of p.args) {
    const [, key, value] = /^(\w+)=([\s\S]*)$/.exec(word) ?? [];
    if (!key || !/^(bs|ibs|obs|cbs|count|if|of|skip|iseek|seek|oseek|conv|iflag|oflag|status)$/.test(key))
      throw new Fatal(`unrecognized operand '${word}'\nTry 'dd --help' for more information.`);
    args[key] = value;
  }
  const started = performance.now();
  const size = (key: string, or: number): number => {
    const value = args[key];
    if (value === undefined) return or;
    // 512b, 2x4k, 1M, 100MB
    const all = value.split('x').map((v) => (/^\d+b$/.test(v) ? parseInt(v, 10) * 512 : parseSize(v)));
    if (all.some((n) => !Number.isFinite(n)) || !/^\d/.test(value))
      throw new Fatal(`invalid number: '${value}'`);
    return all.reduce((a, b) => a * b, 1);
  };
  const block = size('bs', size('ibs', 512));
  const outBlock = args.bs === undefined ? size('obs', 512) : block;
  const inFlags = (args.iflag ?? '').split(',');
  const outFlags = (args.oflag ?? '').split(',');
  const conv = (args.conv ?? '').split(',');
  const bytesOf = (key: string, flag: string, flags: string[]): number =>
    size(key, 0) *
    (flags.includes(flag) || /B$/.test(args[key] ?? '') ? 1 : key === 'skip' ? block : outBlock);
  const limit =
    args.count === undefined
      ? Infinity
      : size('count', 0) * (inFlags.includes('count_bytes') || /B$/.test(args.count) ? 1 : block);
  const endless = /^\/dev\/(zero|u?random)$/.test(args.if ?? '');
  if (endless && limit === Infinity)
    throw new Fatal(`error writing '${args.of ?? 'standard output'}': No space left on device`);
  let data = args.if
    ? await p.fs
        .read(p.path(args.if))
        .catch((e) => Promise.reject(new Fatal(`failed to open '${args.if}': ${reason(e)}`)))
    : await p.stdin.bytes();
  if (!endless) data = data.subarray(bytesOf('skip', 'skip_bytes', inFlags));
  let total = endless ? limit : Math.min(data.length, limit);
  const target = args.of && !p.fs.isSink(p.path(args.of)) ? p.path(args.of) : undefined;
  const room = target ? (await p.host.free(target)) + ((await p.fs.stat(target))?.size ?? 0) : Infinity;
  const full = total > room;
  if (full) total = Math.floor(room);
  if (total > 0 && !args.if?.includes('random') && endless) data = new Uint8Array(Math.min(total, 4 << 20));
  data = data.subarray(0, Math.min(total, data.length));
  if (conv.includes('ucase') || conv.includes('lcase'))
    data = toBytes(
      toText(data).replace(/[a-z]+/gi, (t) => (conv.includes('ucase') ? t.toUpperCase() : t.toLowerCase()))
    );
  if (args.of && args.of !== '/dev/stdout') {
    const path = p.path(args.of);
    const at = bytesOf('seek', 'seek_bytes', outFlags);
    const old = await p.fs.stat(path).catch(() => null);
    if (old && conv.includes('excl')) throw new Fatal(`failed to open '${args.of}': File exists`);
    if (!old && conv.includes('nocreat'))
      throw new Fatal(`failed to open '${args.of}': No such file or directory`);
    const append = outFlags.includes('append');
    if (
      old?.type === 'file' &&
      (at || append || conv.includes('notrunc')) &&
      total <= data.length &&
      old.size < 64 << 20
    ) {
      const before = await p.fs.read(path);
      const from = append ? before.length : at;
      const keep = conv.includes('notrunc') || append ? before.length : Math.min(from, before.length);
      const out = new Uint8Array(Math.max(keep, from + data.length));
      out.set(before.subarray(0, keep));
      out.set(data, from);
      await p.fs.write(path, out);
    } else {
      await p.fs.write(path, data);
      // dd if=/dev/zero of=file bs=1M count=0 seek=10G makes a file full of nothing.
      if (at + total > data.length) await p.fs.setNominalSize(path, at + total);
    }
  } else p.out(data);
  const seconds = Math.max((performance.now() - started) / 1000, total / 2.1e9);
  await p.sleep(Math.min(4000, seconds * 1000));
  if (full) p.err(`dd: error writing '${args.of}': No space left on device\n`);
  if (args.status === 'none') return full ? 1 : 0;
  const records = (n: number): string => `${Math.floor(total / n)}+${total % n ? 1 : 0}`;
  p.err(
    `${full ? `${Math.floor(total / block) + 1}+0` : records(block)} records in\n${records(outBlock)} records out\n`
  );
  if (args.status === 'noxfer') return full ? 1 : 0;
  const parts = [
    ...(total >= 1000 ? [decimal(total)] : []),
    ...(total >= 1024 ? [decimal(total, 1024, 'KMGT').replace('B', 'iB')] : [])
  ];
  p.err(
    `${total} byte${total === 1 ? '' : 's'}${parts.length ? ` (${parts.join(', ')})` : ''} copied, ${Number(seconds.toPrecision(6))} s, ${decimal(total / seconds)}/s\n`
  );
  return full ? 1 : 0;
};

export const dircolors: Program = (p) => {
  p.line(
    `LS_COLORS='rs=0:di=01;34:ln=01;36:pi=40;33:so=01;35:bd=40;33;01:cd=40;33;01:or=40;31;01:ex=01;32:*.tar=01;31:*.zip=01;31:*.gz=01;31:*.jpg=01;35:*.png=01;35:';\nexport LS_COLORS`
  );
};
export const sync: Program = () => 0;
