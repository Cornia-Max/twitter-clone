import { basename, dirname } from '../host/fs';
import { Fatal, options } from '../host/proc';
import { reason } from '../host/errors';
import { human, parseSize, stamp } from './util';
import type { Proc, Program } from '../host/proc';
import type { Io } from '../lang/shell';

/* -------------------------------------------------------- locks ---------------------------------------------------- */

interface Lock {
  shared: boolean;
  /** The open file it was taken through; the same one may take it again. */
  owner: unknown;
  /** Tells whether the one that took it still has the file open. */
  held: () => boolean;
}
const locks = new Map<string, Set<Lock>>();
const lockOf = (path: string): Set<Lock> => {
  const all = locks.get(path) ?? new Set();
  for (const lock of all) if (!lock.held()) all.delete(lock);
  locks.set(path, all);
  return all;
};

export const flock: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'sxenuw:oE:cF',
    {
      shared: 's',
      exclusive: 'x',
      nonblock: 'n',
      nb: 'n',
      unlock: 'u',
      'timeout:': 'w',
      'wait:': 'w',
      close: 'o',
      'conflict-exit-code:': 'E',
      'no-fork': 'F',
      verbose: 'verbose'
    },
    { stopAtFirst: true }
  );
  if (!rest.length) throw new Fatal('requires file descriptor, file or directory');
  const code = opts.E === undefined ? 1 : Number(opts.E);
  const [target, ...given] = rest;
  const descriptor = /^\d+$/.test(target) && !given.length;
  let path: string;
  let held = (): boolean => true;
  let owner: unknown = p;
  if (descriptor) {
    const open = (p.io as Io).extra?.get(Number(target)) as { file?: string; closed?: boolean } | undefined;
    if (!open) throw new Fatal(`${target}: Bad file descriptor`, 65);
    owner = open;
    // Files opened for reading only are known by the object itself.
    path = `${p.host.key}:${open.file ?? `fd:${target}:${p.job.pgid}`}`;
    held = () => !open.closed;
    if (opts.u) {
      const all = lockOf(path);
      for (const lock of all) if (lock.owner === owner) all.delete(lock);
      return 0;
    }
  } else {
    if (!given.length) throw new Fatal(`bad file descriptor: '${target}'`, 64);
    const file = p.path(target);
    if (!(await p.fs.exists(file))) await p.fs.write(file, '');
    path = `${p.host.key}:${p.fs.real(file)}`;
  }
  const limit = opts.n ? 0 : opts.w === undefined ? Infinity : Number(opts.w) * 1000;
  const started = performance.now();
  for (;;) {
    const all = lockOf(path);
    if (![...all].some((l) => l.owner !== owner && (!l.shared || !opts.s))) break;
    if (performance.now() - started >= limit) return code;
    await p.sleep(100);
  }
  const lock: Lock = { shared: !!opts.s, held, owner };
  lockOf(path).add(lock);
  if (descriptor) return 0;
  try {
    const argv =
      given[0] === '-c' || given[0] === '--command' ? ['/bin/sh', '-c', given.slice(1).join(' ')] : given;
    return await p.exec(argv);
  } finally {
    lockOf(path).delete(lock);
  }
};

/* -------------------------------------------------------- files ---------------------------------------------------- */

export const fallocate: Program = async (p) => {
  const { opts, rest } = options(p, 'l:o:nxvzpdci', {
    'length:': 'l',
    'offset:': 'o',
    'keep-size': 'n',
    posix: 'x',
    verbose: 'v',
    'zero-range': 'z',
    'punch-hole': 'p',
    'dig-holes': 'd'
  });
  const [name] = rest;
  if (!name) throw new Fatal('no filename specified');
  if (typeof opts.l !== 'string') throw new Fatal('no length argument specified');
  const size = parseSize(opts.l);
  if (!(size > 0)) throw new Fatal(`invalid length value specified`);
  const path = p.path(name);
  const old = await p.fs.stat(path);
  if (!old) await p.fs.write(path, '');
  if ((old?.size ?? 0) < size) await p.fs.setNominalSize(path, size);
  if (opts.v) p.line(`${name}: ${human(size).replace(/([KMGT])$/, ' $1iB')} (${size} bytes) allocated.`);
};
export const link: Program = async (p) => {
  const [from, to] = p.args;
  if (!from || !to)
    throw new Fatal(
      `missing operand${from ? ` after '${from}'` : ''}\nTry 'link --help' for more information.`
    );
  return p.exec(['ln', '-T', from, to]);
};
export const unlink: Program = async (p) => {
  const [name] = p.args;
  if (!name) throw new Fatal("missing operand\nTry 'unlink --help' for more information.");
  const stat = await p.fs.stat(p.path(name), { follow: false });
  if (!stat) throw new Fatal(`cannot unlink '${name}': No such file or directory`);
  if (stat.type === 'dir') throw new Fatal(`cannot unlink '${name}': Is a directory`);
  await p.fs.rm(p.path(name));
};
export const shred: Program = async (p) => {
  const { opts, rest } = options(p, 'fn:s:uvxz', {
    force: 'f',
    'iterations:': 'n',
    'size:': 's',
    remove: 'u',
    verbose: 'v',
    exact: 'x',
    zero: 'z'
  });
  let status = 0;
  for (const name of rest) {
    const stat = await p.fs.stat(p.path(name));
    if (!stat || stat.type === 'dir') {
      p.err(
        `shred: ${name}: failed to open for writing: ${stat ? 'Is a directory' : 'No such file or directory'}\n`
      );
      status = 1;
      continue;
    }
    const passes = Number(opts.n ?? 3) + (opts.z ? 1 : 0);
    if (opts.v)
      for (let i = 1; i <= passes; i++)
        p.err(`shred: ${name}: pass ${i}/${passes} (${opts.z && i === passes ? '000000' : 'random'})...\n`);
    const size = Math.min(stat.size, 1 << 20);
    const junk = new Uint8Array(size);
    if (!opts.z) for (let i = 0; i < size; i += 65_536) crypto.getRandomValues(junk.subarray(i, i + 65_536));
    await p.fs.write(p.path(name), junk);
    if (opts.u) {
      await p.fs.rm(p.path(name));
      if (opts.v) p.err(`shred: ${name}: removed\n`);
    }
  }
  return status;
};
export const runParts: Program = async (p) => {
  const { opts, all, rest } = options(p, 'a:u:v', {
    'arg:': 'a',
    'umask:': 'u',
    verbose: 'v',
    test: 'test',
    list: 'list',
    report: 'report',
    'regex:': 'regex',
    lsbsysinit: 'lsb',
    'exit-on-error': 'stop',
    reverse: 'reverse',
    'new-session': 'x'
  });
  const [dir] = rest;
  if (!dir) throw new Fatal("missing operand\nTry `run-parts --help' for more information.");
  if (!(await p.fs.isDir(p.path(dir))))
    throw new Fatal(`failed to open directory ${dir}: No such file or directory`);
  const like = typeof opts.regex === 'string' ? new RegExp(opts.regex) : /^[a-zA-Z0-9_-]+$/;
  const files = (await p.fs.list(p.path(dir)))
    .filter((f) => f.type !== 'dir' && like.test(f.name))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  if (opts.reverse) files.reverse();
  let status = 0;
  for (const file of files) {
    const shown = `${dir.replace(/\/$/, '')}/${file.name}`;
    if (!(file.mode & 0o111) && !opts.list) continue;
    if (opts.test || opts.list) {
      p.line(shown);
      continue;
    }
    if (opts.v) p.err(`run-parts: executing ${shown}\n`);
    const code = await p.exec([file.path, ...(all.a ?? [])]);
    if (code) {
      p.err(`run-parts: ${shown} exited with return code ${code}\n`);
      status = 1;
      if (opts.stop) return status;
    }
  }
  return status;
};
export const namei: Program = async (p) => {
  const { opts, rest } = options(p, 'lmonvx', { long: 'l', modes: 'm', owners: 'o' });
  let status = 0;
  for (const name of rest) {
    p.line(`f: ${name}`);
    const parts = name.split('/').filter(Boolean);
    let path = name.startsWith('/') ? '/' : p.cwd;
    const show = async (shown: string): Promise<boolean> => {
      const stat = await p.fs.stat(path, { follow: false });
      if (!stat) {
        p.line(`${opts.l ? '                      ' : '  '}${shown} - No such file or directory`);
        status = 1;
        return false;
      }
      const letter =
        stat.link !== undefined ? 'l' : stat.type === 'dir' ? 'd' : stat.type === 'char' ? 'c' : '-';
      const bits = [...(stat.mode & 0o777).toString(8).padStart(3, '0')]
        .map((d) => ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'][Number(d)])
        .join('');
      const owner = opts.l || opts.o ? ` ${stat.owner.padEnd(5)}${stat.group.padEnd(5)}` : '';
      p.line(
        `${opts.l || opts.m ? `${letter}${bits}` : ` ${letter}`}${owner} ${shown}${stat.link !== undefined ? ` -> ${stat.link}` : ''}`
      );
      return true;
    };
    if (name.startsWith('/') && !(await show('/'))) continue;
    for (const part of parts) {
      path = path === '/' ? `/${part}` : `${path}/${part}`;
      if (!(await show(part))) break;
    }
  }
  return status;
};

const FLAG_ORDER = 'suSDiadAcBZXEjItTehPCxFNV';
export const lsattr: Program = async (p) => {
  const { opts, rest } = options(p, 'RVadlpv');
  const show = async (path: string, shown: string): Promise<void> => {
    const flags = p.fs.noted(path)?.flags ?? '';
    p.line(
      `${[...FLAG_ORDER.slice(0, 22)].map((c) => (flags.includes(c) || c === 'e' ? c : '-')).join('')} ${shown}`
    );
  };
  for (const name of rest.length ? rest : ['.']) {
    const path = p.path(name);
    const stat = await p.fs.stat(path);
    if (!stat) {
      p.err(`lsattr: No such file or directory while trying to stat ${name}\n`);
      return 1;
    }
    if (stat.type === 'dir' && !opts.d)
      for (const f of await p.fs.list(path)) await show(f.path, `${name.replace(/\/$/, '')}/${f.name}`);
    else await show(path, name);
  }
  return 0;
};
export const chattr: Program = async (p) => {
  const recursive = p.args.some((a) => /^-[a-z]*R/.test(a));
  const words = p.args.filter((a) => !/^-[RVf]+$/.test(a) && a !== '-p');
  const spec = words.shift() ?? '';
  const m = /^([-+=])([a-zA-Z]+)$/.exec(spec);
  if (!m || !words.length)
    throw new Fatal(
      'Usage: chattr [-RVf] [-+=aAcCdDeijPsStTuFx] [-p project] [-v version] files...',
      1,
      false
    );
  if (p.uid) throw new Fatal(`Operation not permitted while setting flags on ${words[0]}`);
  const change = async (path: string): Promise<void> => {
    const old = p.fs.noted(path)?.flags ?? '';
    const flags =
      m[1] === '='
        ? m[2]
        : m[1] === '+'
          ? [...new Set([...old, ...m[2]])].join('')
          : [...old].filter((c) => !m[2].includes(c)).join('');
    await p.fs.note(path, { flags });
    if (recursive && (await p.fs.isDir(path))) for (const f of await p.fs.list(path)) await change(f.path);
  };
  for (const name of words) {
    if (!(await p.fs.exists(p.path(name))))
      throw new Fatal(`No such file or directory while trying to stat ${name}`);
    await change(p.path(name));
  }
};

const bitsOf = (n: number): string => ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'][n];
export const getfacl: Program = async (p) => {
  const { opts, rest } = options(p, 'acdeEsRLPtpnh', {
    access: 'a',
    default: 'd',
    'omit-header': 'c',
    'absolute-names': 'p',
    recursive: 'R',
    numeric: 'n'
  });
  const show = async (path: string, shown: string): Promise<void> => {
    const stat = await p.fs.stat(path);
    if (!stat) {
      p.err(`getfacl: ${shown}: No such file or directory\n`);
      p.failed = true;
      return;
    }
    const acl = p.fs.noted(path)?.acl ?? [];
    if (!opts.c)
      p.line(
        `# file: ${opts.p ? shown : shown.replace(/^\/+/, '')}\n# owner: ${stat.owner}\n# group: ${stat.group}`
      );
    if (shown.startsWith('/') && !opts.p && !opts.c)
      p.err("getfacl: Removing leading '/' from absolute path names\n");
    const [u, g, o] = [(stat.mode >> 6) & 7, (stat.mode >> 3) & 7, stat.mode & 7];
    const own = acl.filter((a) => !a.startsWith('default:'));
    const users = own.filter((a) => a.startsWith('user:'));
    const groups = own.filter((a) => a.startsWith('group:'));
    p.line(
      [
        `user::${bitsOf(u)}`,
        ...users,
        `group::${bitsOf(g)}`,
        ...groups,
        ...(own.length ? ['mask::rwx'] : []),
        `other::${bitsOf(o)}`
      ].join('\n')
    );
    const inherited = acl.filter((a) => a.startsWith('default:'));
    if (inherited.length)
      p.line(
        [
          `default:user::${bitsOf(u)}`,
          ...inherited.filter((a) => a.startsWith('default:user:')),
          `default:group::${bitsOf(g)}`,
          ...inherited.filter((a) => a.startsWith('default:group:')),
          'default:mask::rwx',
          `default:other::${bitsOf(o)}`
        ].join('\n')
      );
    p.line();
    if (opts.R && stat.type === 'dir')
      for (const f of await p.fs.list(path)) await show(f.path, `${shown.replace(/\/$/, '')}/${f.name}`);
  };
  for (const name of rest) await show(p.path(name), name);
};
export const setfacl: Program = async (p) => {
  const { opts, all, rest } = options(p, 'm:x:M:X:bkndRLPs:', {
    'modify:': 'm',
    'remove:': 'x',
    'remove-all': 'b',
    'remove-default': 'k',
    default: 'd',
    recursive: 'R',
    'set:': 's',
    'no-mask': 'n',
    mask: 'mask',
    'restore:': 'restore'
  });
  const { accounts } = p.host;
  const read = (text: string, remove: boolean): string[] =>
    text.split(',').map((item) => {
      const parts = item.split(':');
      let prefix = opts.d ? 'default:' : '';
      if (/^d(efault)?$/.test(parts[0])) {
        prefix = 'default:';
        parts.shift();
      }
      const [kind, who = '', mode = ''] = parts;
      const full = {
        u: 'user',
        user: 'user',
        g: 'group',
        group: 'group',
        o: 'other',
        other: 'other',
        m: 'mask',
        mask: 'mask'
      }[kind];
      if (!full || (!remove && !/^([rwxX-]{1,3}|[0-7])$/.test(mode)))
        throw new Fatal(`Option -m: Invalid argument near character ${kind.length + 1}`, 2);
      let name = who;
      if (who && full === 'user') name = accounts.find(who)?.name ?? '';
      if (who && full === 'group') name = accounts.group(who)?.name ?? '';
      if (who && !name) throw new Fatal(`Option -m: Invalid argument near character 3`, 2);
      const bits = /^[0-7]$/.test(mode)
        ? bitsOf(Number(mode))
        : `${mode.includes('r') ? 'r' : '-'}${mode.includes('w') ? 'w' : '-'}${/x/i.test(mode) ? 'x' : '-'}`;
      return `${prefix}${full}:${name}:${bits}`;
    });
  const add = [...(all.m ?? []), ...(all.s ?? [])].flatMap((t) => read(t, false));
  const drop = (all.x ?? []).flatMap((t) => read(t, true)).map((t) => t.replace(/[^:]*$/, ''));
  const change = async (path: string, shown: string): Promise<void> => {
    const stat = await p.fs.stat(path);
    if (!stat) {
      p.err(`setfacl: ${shown}: No such file or directory\n`);
      p.failed = true;
      return;
    }
    if (p.uid && stat.owner !== p.user) {
      p.err(`setfacl: ${shown}: Operation not permitted\n`);
      p.failed = true;
      return;
    }
    let acl = opts.b || opts.s ? [] : (p.fs.noted(path)?.acl ?? []);
    if (opts.k) acl = acl.filter((a) => !a.startsWith('default:'));
    acl = acl.filter(
      (a) => !drop.some((d) => a.startsWith(d)) && !add.some((d) => a.startsWith(d.replace(/[^:]*$/, '')))
    );
    let { mode } = stat;
    for (const item of add) {
      const base = /^(user|group|other)::(...)$/.exec(item);
      if (base) {
        const n = [...base[2]].reduce((sum, c, i) => sum + (c === '-' ? 0 : [4, 2, 1][i]), 0);
        const shift = { user: 6, group: 3, other: 0 }[base[1] as 'user'];
        mode = (mode & ~(7 << shift)) | (n << shift);
      } else if (!item.startsWith('mask') && (stat.type === 'dir' || !item.startsWith('default:')))
        acl.push(item);
    }
    if (mode !== stat.mode) await p.fs.chmod(path, mode);
    await p.fs.note(path, { acl: acl.length ? acl : undefined });
    if (opts.R && stat.type === 'dir')
      for (const f of await p.fs.list(path)) await change(f.path, `${shown}/${f.name}`);
  };
  for (const name of rest) await change(p.path(name), name);
};

/* --------------------------------------------------------- text ---------------------------------------------------- */

const CRC = /* @__PURE__ */ (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    table[i] = c >>> 0;
  }
  return table;
})();
export const cksum: Program = async (p) => {
  const { opts, rest } = options(p, 'a:cbz', {
    'algorithm:': 'a',
    check: 'c',
    untagged: 'untagged',
    tag: 'tag'
  });
  if (typeof opts.a === 'string' && opts.a !== 'crc') {
    if (!/^(md5|sha1|sha224|sha256|sha384|sha512|blake2b)$/.test(opts.a))
      throw new Fatal(`invalid argument ‘${opts.a}’ for ‘--algorithm’`);
    return p.exec([
      opts.a === 'blake2b' ? 'b2sum' : `${opts.a}sum`,
      ...(opts.untagged ? [] : ['--tag']),
      ...rest
    ]);
  }
  for await (const { name, reader } of p.inputs(rest)) {
    const data = await reader.bytes();
    let c = 0;
    const step = (b: number): void => void (c = ((c << 8) ^ CRC[((c >>> 24) ^ b) & 255]) >>> 0);
    for (const b of data) step(b);
    for (let n = data.length; n; n = Math.floor(n / 256)) step(n & 255);
    p.line(`${~c >>> 0} ${data.length}${rest.length ? ` ${name}` : ''}`);
  }
};
export const sum: Program = async (p) => {
  const { opts, rest } = options(p, 'rs', { sysv: 's' });
  for await (const { name, reader } of p.inputs(rest)) {
    const data = await reader.bytes();
    let n = 0;
    if (opts.s) {
      for (const b of data) n += b;
      const r = (n & 0xffff) + Math.floor((n % 0x100000000) / 0x10000);
      p.line(`${(r & 0xffff) + (r >> 16)} ${Math.ceil(data.length / 512)}${rest.length ? ` ${name}` : ''}`);
      continue;
    }
    for (const b of data) n = (((n >> 1) | ((n & 1) << 15)) + b) & 0xffff;
    p.line(
      `${String(n).padStart(5, '0')} ${String(Math.ceil(data.length / 1024)).padStart(5)}${rest.length ? ` ${name}` : ''}`
    );
  }
};

export const fmt: Program = async (p) => {
  const args = p.args.map((a) => (/^-\d+$/.test(a) ? `-w${a.slice(1)}` : a));
  const { opts, rest } = options(
    p,
    'w:g:stucp:',
    { 'width:': 'w', 'goal:': 'g', 'split-only': 's', 'uniform-spacing': 'u' },
    { args }
  );
  const width = Number(opts.w ?? 75);
  const goal = Number(opts.g ?? Math.floor(width * 0.935));
  for await (const { reader } of p.inputs(rest)) {
    let words: string[] = [];
    let indent = '';
    const flush = (): void => {
      let line = indent;
      let empty = true;
      for (const word of words) {
        if (!empty && line.length + 1 + word.length > Math.max(goal, 1)) {
          p.line(line);
          line = indent;
          empty = true;
        }
        line += (empty ? '' : ' ') + word;
        empty = false;
      }
      if (!empty) p.line(line);
      words = [];
    };
    for await (const line of reader.lines()) {
      const lead = /^\s*/.exec(line)?.[0] ?? '';
      if (!line.trim()) {
        flush();
        p.line();
        continue;
      }
      if (words.length && lead !== indent) flush();
      indent = lead;
      words.push(...line.trim().split(/\s+/));
      if (opts.s) flush();
    }
    flush();
  }
};
export const csplit: Program = async (p) => {
  const { opts, rest } = options(p, 'b:f:kn:sz', {
    'suffix-format:': 'b',
    'prefix:': 'f',
    'keep-files': 'k',
    'digits:': 'n',
    silent: 's',
    quiet: 's',
    'elide-empty-files': 'z'
  });
  const [file, ...patterns] = rest;
  if (!file || !patterns.length)
    throw new Fatal("missing operand\nTry 'csplit --help' for more information.");
  const lines = (await p.textOf(file)).split(/(?<=\n)/);
  let at = 0;
  let count = 0;
  const write = async (part: string[]): Promise<void> => {
    if (!part.length && opts.z) return;
    const text = part.join('');
    await p.fs.write(
      p.path(`${String(opts.f ?? 'xx')}${String(count++).padStart(Number(opts.n ?? 2), '0')}`),
      text
    );
    if (!opts.s) p.line(String(new TextEncoder().encode(text).length));
  };
  for (let i = 0; i < patterns.length; i++) {
    const pattern = patterns[i];
    const repeat = /^\{(\d+|\*)\}$/.exec(patterns[i + 1] ?? '');
    let times = repeat ? (repeat[1] === '*' ? Infinity : Number(repeat[1]) + 1) : 1;
    if (repeat) i++;
    for (let first = true; times > 0; times--, first = false) {
      let end: number;
      const m = /^([/%])(.*)\1([+-]\d+)?$/.exec(pattern);
      if (m) {
        const re = new RegExp(m[2]);
        end = lines.findIndex((l, n) => n >= (first && !count ? at : at + 1) && re.test(l));
        if (end >= 0) end += Number(m[3] ?? 0);
      } else end = first ? Number(pattern) - 1 : at + Number(pattern);
      if (end < 0 || end > lines.length) {
        if (times === Infinity) break;
        throw new Fatal(`‘${pattern}’: match not found`);
      }
      if (m?.[1] !== '%') await write(lines.slice(at, end));
      at = end;
    }
  }
  await write(lines.slice(at));
};
export const tsort: Program = async (p) => {
  const words = (await (p.args[0] && p.args[0] !== '-' ? p.textOf(p.args[0]) : p.stdin.text()))
    .split(/\s+/)
    .filter(Boolean);
  if (words.length % 2) throw new Fatal(`${p.args[0] ?? '-'}: input contains an odd number of tokens`);
  const after = new Map<string, Set<string>>();
  const count = new Map<string, number>();
  for (const w of words) {
    if (!after.has(w)) after.set(w, new Set());
    if (!count.has(w)) count.set(w, 0);
  }
  for (let i = 0; i < words.length; i += 2) {
    const [a, b] = [words[i], words[i + 1]];
    if (a !== b && !after.get(a)?.has(b)) {
      after.get(a)?.add(b);
      count.set(b, (count.get(b) ?? 0) + 1);
    }
  }
  const ready = [...count].filter(([, n]) => !n).map(([w]) => w);
  let status = 0;
  while (count.size) {
    let w = ready.shift();
    if (w === undefined) {
      p.err(
        `tsort: ${p.args[0] ?? '-'}: input contains a loop:\n${[...count.keys()].map((k) => `tsort: ${k}\n`).join('')}`
      );
      status = 1;
      [w] = count.keys();
    }
    if (!count.delete(w as string)) continue;
    p.line(w);
    for (const b of after.get(w as string) ?? []) {
      const n = (count.get(b) ?? 0) - 1;
      if (count.has(b)) count.set(b, n);
      if (n === 0) ready.push(b);
    }
  }
  return status;
};

export const numfmt: Program = async (p) => {
  const { opts, rest } = options(
    p,
    'd:z',
    {
      'from:': 'from',
      'to:': 'to',
      'from-unit:': 'fu',
      'to-unit:': 'tu',
      'suffix:': 'suffix',
      'padding:': 'pad',
      'format:': 'format',
      'field:': 'field',
      'round:': 'round',
      'delimiter:': 'd',
      'header?': 'header',
      grouping: 'group',
      'invalid:': 'invalid',
      debug: 'x'
    },
    { args: p.args.map((a) => a) }
  );
  const UNITS = 'KMGTPEZY';
  const read = (text: string): number => {
    const m = /^(-?[\d.]+)([KkMGTPEZY])?(i)?([A-Za-z]*)$/.exec(
      typeof opts.suffix === 'string' && text.endsWith(opts.suffix)
        ? text.slice(0, -opts.suffix.length)
        : text
    );
    if (!m) throw new Fatal(`invalid number: ‘${text}’`, 2);
    if (m[2] && (!opts.from || opts.from === 'none'))
      throw new Fatal(`rejecting suffix in input: ‘${text}’ (consider using --from)`, 2);
    const base = opts.from === 'si' || (opts.from === 'auto' && !m[3]) ? 1000 : 1024;
    return Number(m[1]) * (m[2] ? base ** (UNITS.indexOf(m[2].toUpperCase()) + 1) : 1) * Number(opts.fu ?? 1);
  };
  const rounder =
    { up: Math.ceil, down: Math.floor, nearest: Math.round, 'towards-zero': Math.trunc }[
      String(opts.round)
    ] ?? ((n: number) => (n < 0 ? -Math.ceil(-n) : Math.ceil(n)));
  const show = (value: number): string => {
    let n = value / parseSize(String(opts.tu ?? '1'));
    let unit = '';
    if (opts.to && opts.to !== 'none') {
      const base = opts.to === 'si' ? 1000 : 1024;
      let power = 0;
      while (Math.abs(n) >= base && power < UNITS.length) {
        n /= base;
        power++;
      }
      if (power)
        unit =
          `${opts.to === 'si' && power === 1 ? 'k' : UNITS[power - 1]}${opts.to === 'iec-i' ? 'i' : ''}`.replace(
            'k',
            'K'
          );
      if (power || opts.format) {
        const digits = /\.(\d+)f/.exec(String(opts.format ?? ''))?.[1];
        if (digits !== undefined) return `${n.toFixed(Number(digits))}${unit}`;
        const tenths = rounder(Number((n * 10).toFixed(6))) / 10;
        return `${Math.abs(tenths) < 10 ? tenths.toFixed(1) : rounder(Number(n.toFixed(6)))}${unit}`;
      }
      return String(rounder(n));
    }
    const digits = /\.(\d+)f/.exec(String(opts.format ?? ''))?.[1];
    if (digits !== undefined) return n.toFixed(Number(digits));
    const whole = Number.isInteger(n) ? n : rounder(n);
    return opts.group ? whole.toLocaleString('en-US') : String(whole);
  };
  const convert = (text: string): string => {
    const out = `${show(read(text))}${typeof opts.suffix === 'string' ? opts.suffix : ''}`;
    const pad = Number(opts.pad ?? 0);
    return pad < 0 ? out.padEnd(-pad) : out.padStart(pad);
  };
  if (rest.length) {
    for (const n of rest) p.line(convert(n));
    return 0;
  }
  const fields = String(opts.field ?? '1');
  const wanted = (n: number): boolean =>
    fields === '-' ||
    fields
      .split(',')
      .some((f) =>
        f.includes('-')
          ? n >= Number(f.split('-')[0] || 1) && n <= Number(f.split('-')[1] || Infinity)
          : Number(f) === n
      );
  let skip = opts.header === true ? 1 : Number(opts.header ?? 0);
  for await (const line of p.stdin.lines()) {
    if (skip-- > 0) p.line(line);
    else if (typeof opts.d === 'string')
      p.line(
        line
          .split(opts.d)
          .map((f, i) => (wanted(i + 1) ? convert(f.trim()) : f))
          .join(opts.d)
      );
    else {
      let i = 0;
      p.line(
        line.replace(/(\s*)(\S+)/g, (_, space: string, word: string) =>
          wanted(++i)
            ? `${space.length > 1 ? convert(word).padStart(space.length + word.length) : space + convert(word)}`
            : space + word
        )
      );
    }
  }
  return 0;
};

export const iconv: Program = async (p) => {
  const { opts, rest } = options(p, 'f:t:lco:s', {
    'from-code:': 'f',
    'to-code:': 't',
    list: 'l',
    'output:': 'o',
    silent: 's'
  });
  if (opts.l)
    return p.line(
      'ASCII// CP1252// ISO-8859-1// ISO-8859-15// UTF-8// UTF-16// UTF-16BE// UTF-16LE// WINDOWS-1252//'
    );
  const from = String(opts.f ?? 'UTF-8').replace(/\/\/.*/, '');
  const [to, how = ''] = String(opts.t ?? 'UTF-8').split('//');
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(
      /^(latin1|l1)$/i.test(from) ? 'iso-8859-1' : /^ascii$/i.test(from) ? 'utf-8' : from,
      { fatal: true }
    );
  } catch {
    throw new Fatal(`failed to start conversion processing: conversion from \`${from}' is not supported`, 1);
  }
  const out: Uint8Array[] = [];
  let status = 0;
  for await (const { reader } of p.inputs(rest)) {
    const data = await reader.bytes();
    let text: string;
    try {
      text = decoder.decode(data);
    } catch {
      if (!opts.c) {
        p.err('iconv: illegal input sequence at position 0\n');
        return 1;
      }
      text = new TextDecoder(from).decode(data).replace(/\ufffd/g, '');
      status = 1;
    }
    if (/^utf-?8$/i.test(to)) out.push(new TextEncoder().encode(text));
    else if (/^utf-?16(le|be)?$/i.test(to)) {
      const bytes = new Uint8Array(text.length * 2 + (/16$/.test(to) ? 2 : 0));
      const view = new DataView(bytes.buffer);
      const little = !/be$/i.test(to);
      let i = 0;
      if (/16$/.test(to)) {
        view.setUint16(0, 0xfeff, true);
        i = 2;
      }
      for (let k = 0; k < text.length; k++, i += 2) view.setUint16(i, text.charCodeAt(k), little);
      out.push(bytes);
    } else {
      const top = /ascii/i.test(to) ? 127 : 255;
      const plain = /TRANSLIT/i.test(how)
        ? text
            .normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[‘’]/g, "'")
            .replace(/[“”]/g, '"')
            .replace(/[–—]/g, '-')
        : text;
      const bytes: number[] = [];
      for (const [i, c] of [...plain].entries()) {
        const n = c.codePointAt(0) ?? 63;
        if (n <= top) bytes.push(n);
        else if (/TRANSLIT/i.test(how)) bytes.push(63);
        else if (opts.c || /IGNORE/i.test(how)) status = 1;
        else {
          p.err(`iconv: illegal input sequence at position ${i}\n`);
          return 1;
        }
      }
      out.push(new Uint8Array(bytes));
    }
  }
  for (const part of out)
    if (typeof opts.o === 'string') await p.fs.write(p.path(opts.o), part);
    else p.out(part);
  return status;
};
/** dos2unix and unix2dos */
export const dos2unix: Program = async (p) => {
  const { opts, rest } = options(p, 'qnkfibc:osvV', {
    quiet: 'q',
    newfile: 'n',
    oldfile: 'o',
    keepdate: 'k',
    force: 'f'
  });
  const back = p.name === 'unix2dos';
  const turn = (text: string): string =>
    back ? text.replace(/\r?\n/g, '\r\n') : text.replace(/\r\n/g, '\n').replace(/^\ufeff/, '');
  if (!rest.length) {
    p.out(turn(await p.stdin.text()));
    return 0;
  }
  let status = 0;
  for (let i = 0; i < rest.length; i += opts.n ? 2 : 1) {
    const name = rest[i];
    try {
      const data = await p.fs.read(p.path(name));
      if (!opts.f && typeof data !== 'string' && data.subarray(0, 4096).includes(0)) {
        p.err(`${p.name}: Binary symbol 0x00 found at line 1\n${p.name}: Skipping binary file ${name}\n`);
        continue;
      }
      const text = turn(await p.textOf(name));
      const to = opts.n ? rest[i + 1] : name;
      await p.fs.write(p.path(to), text);
      if (!opts.q)
        p.err(
          `${p.name}: converting file ${name}${opts.n ? ` to file ${to}` : ''} to ${back ? 'DOS' : 'Unix'} format...\n`
        );
    } catch (error) {
      p.err(`${p.name}: ${name}: ${reason(error)}\n${p.name}: Skipping ${name}, not a regular file.\n`);
      status = 2;
    }
  }
  return status;
};

export const pr: Program = async (p) => {
  const { opts, rest } = options(p, 'tTl:h:w:mn::o:', {
    'omit-header': 't',
    'header:': 'h',
    'length:': 'l',
    merge: 'm'
  });
  for await (const { name, reader } of p.inputs(rest)) {
    const lines = (await reader.text()).replace(/\n$/, '').split('\n');
    const shown = lines.map((l, i) => (opts.n ? `${String(i + 1).padStart(5)}\t${l}` : l));
    if (opts.t || opts.T) {
      p.line(shown.join('\n'));
      continue;
    }
    const body = Number(opts.l ?? 66) - 10;
    for (let page = 0; page * body < shown.length; page++) {
      const title = typeof opts.h === 'string' ? opts.h : name === '-' ? '' : name;
      const date = stamp(p.host, '%Y-%m-%d %H:%M');
      const left = Math.max(1, Math.floor((72 - date.length - title.length - `Page ${page + 1}`.length) / 2));
      p.line(
        `\n\n${date}${' '.repeat(left)}${title}${' '.repeat(Math.max(1, 72 - date.length - left - title.length - `Page ${page + 1}`.length))}Page ${page + 1}\n\n`
      );
      const part = shown.slice(page * body, (page + 1) * body);
      p.line([...part, ...Array<string>(body - part.length).fill('')].join('\n'));
      p.line('\n\n\n\n');
    }
  }
};

/* ------------------------------------------------------- for scripts ----------------------------------------------- */

export const getopt: Program = (p) => {
  const args = [...p.args];
  if (args[0] === '-T' || args[0] === '--test') return 4;
  let short = '';
  let long: string[] = [];
  let name = 'getopt';
  let rest: string[] = [];
  let quote = true;
  let only = false;
  if (args.length && !args[0].startsWith('-')) {
    [short, ...rest] = args;
    quote = false;
    if (rest[0] === '--') rest.shift();
  } else {
    let seen = false;
    while (args.length) {
      const a = args.shift() as string;
      if (a === '--') {
        rest = args.splice(0);
        break;
      }
      const eq = /^--(\w[\w-]*)=([\s\S]*)$/.exec(a);
      const key = eq?.[1] ?? a.replace(/^--/, '');
      const value = (): string => eq?.[2] ?? args.shift() ?? '';
      if (/^-[olns]./.test(a) && !a.startsWith('--')) {
        const v = a.slice(2);
        if (a[1] === 'o') {
          short = v;
          seen = true;
        } else if (a[1] === 'l') long.push(...v.split(/[,\s]+/));
        else if (a[1] === 'n') name = v;
      } else if (a === '-o' || key === 'options') {
        short = value();
        seen = true;
      } else if (a === '-l' || key === 'longoptions' || key === 'long') long.push(...value().split(/[,\s]+/));
      else if (a === '-n' || key === 'name') name = value();
      else if (a === '-u' || key === 'unquoted') quote = false;
      else if (a === '-a' || key === 'alternative') only = true;
      else if (a === '-s' || key === 'shell') value();
      else if (/^-[qQ]$/.test(a)) continue;
      else if (!seen) {
        short = a;
        seen = true;
      } else rest.push(a);
    }
    if (!seen && !long.length)
      throw new Fatal("missing optstring argument\nTry 'getopt --help' for more information.", 2);
  }
  long = long.filter(Boolean);
  const wrap = (t: string): string => (quote ? `'${t.replace(/'/g, "'\\''")}'` : t);
  const out: string[] = [];
  const words: string[] = [];
  const stop = short.startsWith('+');
  const takes = new Map<string, number>();
  for (const [, c, dots] of short.replace(/^[+-]/, '').matchAll(/([^:])(:{0,2})/g)) takes.set(c, dots.length);
  const longs = new Map(long.map((l) => [l.replace(/:+$/, ''), /:*$/.exec(l)?.[0].length ?? 0]));
  let status = 0;
  const bad = (text: string): void => {
    p.err(`${name}: ${text}\n`);
    status = 1;
  };
  while (rest.length) {
    const a = rest.shift() as string;
    if (a === '--') {
      words.push(...rest.splice(0));
      break;
    }
    if (a.startsWith('--') || (only && /^-../.test(a) && longs.has(a.slice(1).split('=')[0]))) {
      const m = /^--?([^=]*)(?:=([\s\S]*))?$/.exec(a) as RegExpExecArray;
      const hits = longs.has(m[1]) ? [m[1]] : [...longs.keys()].filter((l) => l.startsWith(m[1]));
      if (!hits.length) bad(`unrecognized option '${a.split('=')[0]}'`);
      else if (hits.length > 1)
        bad(`option '--${m[1]}' is ambiguous; possibilities: ${hits.map((h) => `'--${h}'`).join(' ')}`);
      else {
        const kind = longs.get(hits[0]);
        if (kind === 0 && m[2] !== undefined) bad(`option '--${hits[0]}' doesn't allow an argument`);
        else if (kind === 1 && m[2] === undefined && !rest.length)
          bad(`option '--${hits[0]}' requires an argument`);
        else
          out.push(
            `--${hits[0]}`,
            ...(kind === 0 ? [] : [wrap(m[2] ?? (kind === 1 ? (rest.shift() as string) : ''))])
          );
      }
    } else if (a.startsWith('-') && a.length > 1) {
      for (let i = 1; i < a.length; i++) {
        const kind = takes.get(a[i]);
        if (kind === undefined) bad(`invalid option -- '${a[i]}'`);
        else if (!kind) out.push(`-${a[i]}`);
        else {
          const tail = a.slice(i + 1);
          if (kind === 1 && !tail && !rest.length) bad(`option requires an argument -- '${a[i]}'`);
          else out.push(`-${a[i]}`, wrap(tail || (kind === 1 ? (rest.shift() as string) : '')));
          break;
        }
      }
    } else {
      words.push(a);
      if (stop) {
        words.push(...rest.splice(0));
        break;
      }
    }
  }
  p.line(` ${[...out, '--', ...words.map(wrap)].join(' ')}`);
  return status;
};
export const getconf: Program = (p) => {
  const [name] = p.args.filter((a) => !a.startsWith('-'));
  const values: Record<string, string> = {
    _NPROCESSORS_ONLN: String(p.host.vcpus),
    _NPROCESSORS_CONF: String(p.host.vcpus),
    NPROCESSORS_ONLN: String(p.host.vcpus),
    PAGE_SIZE: '4096',
    PAGESIZE: '4096',
    _PHYS_PAGES: String(Math.floor((p.host.ramGb * 1024 ** 3) / 4096)),
    _AVPHYS_PAGES: String(Math.floor((p.host.ramGb * 1024 ** 3 * 0.96) / 4096)),
    LONG_BIT: '64',
    WORD_BIT: '32',
    ARG_MAX: '2097152',
    OPEN_MAX: '1024',
    CLK_TCK: '100',
    PATH_MAX: '4096',
    NAME_MAX: '255',
    GNU_LIBC_VERSION: 'glibc 2.39',
    GNU_LIBPTHREAD_VERSION: 'NPTL 2.39',
    PATH: '/bin:/usr/bin',
    HOST_NAME_MAX: '64',
    LEVEL1_DCACHE_SIZE: '32768',
    LEVEL1_DCACHE_LINESIZE: '64'
  };
  if (p.args.includes('-a')) {
    for (const [k, v] of Object.entries(values)) p.line(`${k.padEnd(35)}${v}`);
    return 0;
  }
  if (!name) throw new Fatal('Usage: getconf [-v specification] variable_name [pathname]', 2, false);
  if (values[name] === undefined) throw new Fatal(`Unrecognized variable \`${name}'`, 2);
  p.line(values[name]);
  return 0;
};
export const parallel: Program = async (p) => {
  const at = p.args.findIndex((a) => a === ':::' || a === '::::');
  const { opts, rest } = options(
    p,
    'j:kn:N:XqtI:a:0d:',
    {
      'jobs:': 'j',
      'keep-order': 'k',
      'max-args:': 'n',
      verbose: 't',
      'dry-run': 'dry',
      'halt:': 'halt',
      bar: 'x',
      eta: 'x',
      progress: 'x',
      'will-cite': 'x',
      'joblog:': 'x',
      tag: 'tag',
      'retries:': 'x',
      linebuffer: 'x',
      lb: 'x',
      ungroup: 'x',
      'colsep:': 'x',
      'arg-file:': 'a',
      null: '0'
    },
    { args: at < 0 ? p.args : p.args.slice(0, at), stopAtFirst: true }
  );
  let items: string[];
  if (at >= 0 && p.args[at] === ':::') items = p.args.slice(at + 1);
  else {
    const text =
      at >= 0
        ? await p.textOf(p.args[at + 1])
        : typeof opts.a === 'string'
          ? await p.textOf(opts.a)
          : await p.stdin.text();
    items = text.split(opts[0] ? '\0' : '\n').filter(Boolean);
  }
  const quote = (t: string): string => (/^[\w@%+=:,./-]+$/.test(t) ? t : `'${t.replace(/'/g, `'"'"'`)}'`);
  const command = rest.join(' ');
  const each = Number(opts.n ?? opts.N ?? 1);
  const jobs =
    opts.j === undefined || opts.j === '0'
      ? 16
      : /%$|^\+/.test(String(opts.j))
        ? p.host.vcpus
        : Number(opts.j);
  const runs: { line: string; item: string }[] = [];
  for (let i = 0; i < items.length; i += each) {
    const part = items.slice(i, i + each);
    const all = part.map(quote).join(' ');
    const bare = part[0];
    let line = command
      .replace(/\{\}/g, all)
      .replace(/\{\.\}/g, quote(bare.replace(/\.[^./]+$/, '')))
      .replace(/\{\/\}/g, quote(basename(bare)))
      .replace(/\{\/\/\}/g, quote(dirname(bare)))
      .replace(/\{\/\.\}/g, quote(basename(bare).replace(/\.[^.]+$/, '')))
      .replace(/\{#\}/g, String(i / each + 1))
      .replace(/\{(\d)\}/g, (_, n: string) => quote(part[Number(n) - 1] ?? ''));
    if (line === command) line = command ? `${command} ${all}` : bare;
    runs.push({ line, item: bare });
  }
  let failed = 0;
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(jobs, 16, runs.length)) }, async () => {
      while (next < runs.length) {
        const { line } = runs[next++];
        if (opts.dry || opts.t) p.line(line);
        if (!opts.dry && (await p.exec(['/bin/bash', '-c', line]))) failed++;
      }
    })
  );
  return Math.min(failed, 101);
};
export const script: Program = async (p) => {
  const { opts, rest } = options(p, 'ac:efqt::O:I:B:E:', {
    append: 'a',
    'command:': 'c',
    return: 'e',
    flush: 'f',
    quiet: 'q',
    force: 'force',
    'log-out:': 'O'
  });
  const file = p.path(String(opts.O ?? rest[0] ?? 'typescript'));
  const begin = `Script started on ${stamp(p.host, '%Y-%m-%d %H:%M:%S+00:00')} [COMMAND="${typeof opts.c === 'string' ? opts.c : '<not executed on terminal>'}"]\n`;
  const log = await p.shell.openFile(file, !!opts.a);
  if (!opts.q) p.line(`Script started, output log file is '${rest[0] ?? 'typescript'}'.`);
  log.write(begin);
  const both = {
    isTty: p.stdout.isTty,
    write: (data: string | Uint8Array): void => {
      p.stdout.write(data);
      log.write(data);
    },
    drain: () => p.stdout.drain(),
    close: () => undefined
  };
  const code = await p.exec(
    typeof opts.c === 'string' ? [p.env.SHELL || '/bin/bash', '-c', opts.c] : [p.env.SHELL || '/bin/bash'],
    { stdout: both, stderr: both }
  );
  log.write(`\nScript done on ${stamp(p.host, '%Y-%m-%d %H:%M:%S+00:00')} [COMMAND_EXIT_CODE="${code}"]\n`);
  await log.close();
  if (!opts.q) p.line('Script done.');
  return opts.e ? code : 0;
};

export type { Proc };
