import { gunzipSync, gzipSync, unzipSync, zipSync } from 'fflate';
import { dirname } from '@/kernel/vfs';
import { reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { concat } from '../host/streams';
import { globToRegex } from '../lang/glob';
import { lz4Pack, lz4Unpack } from './lz4';
import { packWith, packedWith, unpackWith } from './packers';
import { modeString, stamp } from './util';
import type { Packer } from './packers';
import type { Stat } from '../host/fs';
import type { Proc, Program } from '../host/proc';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface TarEntry {
  name: string;
  mode: number;
  mtime: number;
  type: 'file' | 'dir' | 'link' | 'hard';
  link?: string;
  data: Uint8Array;
}

export function packTar(entries: TarEntry[]): Uint8Array {
  const out: Uint8Array[] = [];
  const header = (name: string, entry: TarEntry, type: string, size: number): Uint8Array => {
    const block = new Uint8Array(512);
    const put = (at: number, text: string, length: number): void =>
      block.set(encoder.encode(text).subarray(0, length), at);
    put(0, name, 100);
    put(100, `${entry.mode.toString(8).padStart(7, '0')}\0`, 8);
    put(108, '0000000\0', 8);
    put(116, '0000000\0', 8);
    put(124, `${size.toString(8).padStart(11, '0')}\0`, 12);
    put(
      136,
      `${Math.floor(entry.mtime / 1000)
        .toString(8)
        .padStart(11, '0')}\0`,
      12
    );
    put(148, '        ', 8);
    put(156, type, 1);
    put(157, entry.link ?? '', 100);
    put(257, 'ustar  \0', 8);
    put(265, 'root', 32);
    put(297, 'root', 32);
    const sum = block.reduce((a, b) => a + b, 0);
    put(148, `${sum.toString(8).padStart(6, '0')}\0 `, 8);
    return block;
  };
  const pad = (data: Uint8Array): void => {
    out.push(data);
    if (data.length % 512) out.push(new Uint8Array(512 - (data.length % 512)));
  };
  for (const entry of entries) {
    const name = entry.type === 'dir' ? `${entry.name.replace(/\/$/, '')}/` : entry.name;
    const bytes = encoder.encode(name);
    if (bytes.length > 100) {
      out.push(header('././@LongLink', { ...entry, link: undefined }, 'L', bytes.length + 1));
      pad(concat([bytes, new Uint8Array(1)]));
    }
    out.push(
      header(
        name,
        entry,
        entry.type === 'dir' ? '5' : entry.type === 'link' ? '2' : entry.type === 'hard' ? '1' : '0',
        entry.data.length
      )
    );
    if (entry.data.length) pad(entry.data);
  }
  out.push(new Uint8Array(1024));
  return concat(out);
}

export function unpackTar(bytes: Uint8Array): TarEntry[] {
  const entries: TarEntry[] = [];
  let long: string | null = null;
  for (let at = 0; at + 512 <= bytes.length;) {
    const block = bytes.subarray(at, at + 512);
    if (block.every((b) => b === 0)) break;
    const text = (from: number, length: number): string =>
      decoder.decode(block.subarray(from, from + length)).split('\0')[0];
    const octal = (from: number, length: number): number => parseInt(text(from, length).trim() || '0', 8);
    if (!/^ustar/.test(text(257, 6)) && Number.isNaN(octal(148, 8)))
      throw new Fatal('This does not look like a tar archive', 2);
    const size = octal(124, 12);
    const type = text(156, 1);
    const data = bytes.slice(at + 512, at + 512 + size);
    at += 512 + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      long = decoder.decode(data).replace(/\0+$/, '');
      continue;
    }
    if (type === 'x' || type === 'g') {
      if (type === 'x') long = /\d+ path=([^\n]+)\n/.exec(decoder.decode(data))?.[1] ?? long;
      continue;
    }
    const prefix = /^ustar\0/.test(decoder.decode(block.subarray(257, 263))) ? text(345, 155) : '';
    entries.push({
      name: long ?? (prefix ? `${prefix}/` : '') + text(0, 100),
      mode: octal(100, 8) & 0o7777,
      mtime: octal(136, 12) * 1000,
      type: type === '5' ? 'dir' : type === '2' ? 'link' : type === '1' ? 'hard' : 'file',
      link: text(157, 100) || undefined,
      data
    });
    long = null;
  }
  return entries;
}

/** The program that packs or unpacks for tar: from the letters, from -I, or from the name with -a. */
function filterOf(opts: Record<string, string | boolean | undefined>, file: string | null): string | null {
  if (typeof opts.I === 'string') return opts.I.trim().split(/\s+/)[0];
  if (opts.z) return 'gzip';
  if (opts.j) return 'bzip2';
  if (opts.J) return 'xz';
  if (opts.zstd) return 'zstd';
  if (!opts.a || !file) return null;
  if (/\.(tgz|gz|taz)$/.test(file)) return 'gzip';
  if (/\.(tbz2?|bz2)$/.test(file)) return 'bzip2';
  if (/\.(txz|xz)$/.test(file)) return 'xz';
  return /\.(tzst|zst)$/.test(file) ? 'zstd' : null;
}
const noFilter = (program: string): Fatal =>
  new Fatal(
    `tar (child): ${program}: Cannot exec: No such file or directory\ntar (child): Error is not recoverable: exiting now\ntar: Child returned status 2\ntar: Error is not recoverable: exiting now`,
    2,
    false
  );
const GZIPS = /^(\/usr)?(\/bin\/)?(gzip|pigz|gunzip|unpigz)$/;
const PACKERS: [RegExp, Packer | 'gzip' | 'lz4'][] = [
  [GZIPS, 'gzip'],
  [/(^|\/)(p|pl)?xz$/, 'xz'],
  [/(^|\/)(p|lb)?bzip2$/, 'bzip2'],
  [/(^|\/)p?zstd(mt)?$/, 'zstd'],
  [/(^|\/)lz4$/, 'lz4']
];

const isGzip = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x8b;

export const tar: Program = async (p) => {
  // "tar xzf" without a dash.
  const args = [...p.args];
  if (args[0] && !args[0].startsWith('-')) {
    const [letters] = args.splice(0, 1);
    const values = args.splice(0, [...letters].filter((c) => /[fCIXT]/.test(c)).length);
    const spread = [...letters].flatMap((c) =>
      /[fCIXT]/.test(c) ? [`-${c}`, values.shift() ?? ''] : [`-${c}`]
    );
    args.unshift(...spread);
  }
  const { opts, all, rest } = options(
    p,
    'cxtzjJvf:C:pkrmhPOaI:X:T:SU',
    {
      create: 'c',
      extract: 'x',
      get: 'x',
      list: 't',
      gzip: 'z',
      verbose: 'v',
      'file:': 'f',
      'directory:': 'C',
      'exclude:': 'exclude',
      'strip-components:': 'strip',
      'keep-old-files': 'k',
      'to-stdout': 'O',
      zstd: 'zstd',
      'auto-compress': 'a',
      wildcards: 'w',
      'no-same-owner': 'n',
      'same-owner': 'n',
      'no-same-permissions': 'n',
      'preserve-permissions': 'p',
      'same-permissions': 'p',
      'numeric-owner': 'n',
      'owner:': 'x-owner',
      'group:': 'x-group',
      'mtime:': 'x-mtime',
      'sort:': 'x-sort',
      'files-from:': 'T',
      'exclude-from:': 'X',
      'use-compress-program:': 'I',
      bzip2: 'j',
      xz: 'J',
      gunzip: 'z',
      dereference: 'h',
      'checkpoint?': 'x-checkpoint',
      'checkpoint-action:': 'x-action',
      'skip-old-files': 'k',
      'no-overwrite-dir': 'n',
      'warning:': 'x-warning',
      'one-file-system': 'n',
      'ignore-failed-read': 'n',
      sparse: 'n',
      'transform:': 'x-transform',
      overwrite: 'o'
    },
    { args, status: 2 }
  );
  const mode = opts.c ? 'c' : opts.x ? 'x' : opts.t ? 't' : null;
  if (!mode)
    throw new Fatal(
      "tar: You must specify one of the '-Acdtrux', '--delete' or '--test-label' options\nTry 'tar --help' or 'tar --usage' for more information.",
      2,
      false
    );
  const base = typeof opts.C === 'string' ? p.path(opts.C) : p.cwd;
  if (typeof opts.C === 'string' && !(await p.fs.isDir(base)))
    throw new Fatal(
      `tar: ${opts.C}: Cannot open: No such file or directory\ntar: Error is not recoverable: exiting now`,
      2,
      false
    );
  const file = typeof opts.f === 'string' && opts.f !== '-' ? opts.f : null;
  const linesOf = async (names: string[] = []): Promise<string[]> =>
    (await Promise.all(names.map((n) => (n === '-' ? p.stdin.text() : p.textOf(n)))))
      .join('\n')
      .split('\n')
      .filter(Boolean);
  rest.push(...(await linesOf(all.T)));
  const exclude = [...(all.exclude ?? []), ...(await linesOf(all.X))].map((g) =>
    globToRegex(g.replace(/^\.\//, '').replace(/\/$/, ''))
  );
  const skipped = (name: string): boolean =>
    exclude.some((g) => g.test(name.replace(/^\.\//, '')) || name.split('/').some((part) => g.test(part)));

  if (mode === 'c') {
    if (!rest.length)
      throw new Fatal(
        "tar: Cowardly refusing to create an empty archive\nTry 'tar --help' or 'tar --usage' for more information.",
        2,
        false
      );
    const entries: TarEntry[] = [];
    let status = 0;
    const add = async (stat: Stat, name: string): Promise<void> => {
      if (skipped(name)) return;
      p.job.check();
      const shown = stat.type === 'dir' ? `${name.replace(/\/$/, '')}/` : name;
      if (opts.v && file) p.line(shown);
      else if (opts.v) p.err(`${shown}\n`);
      entries.push({
        name: shown.replace(/^\/+/, ''),
        mode: stat.mode,
        mtime: stat.mtime,
        type: stat.type === 'dir' ? 'dir' : stat.type === 'link' ? 'link' : 'file',
        link: stat.link,
        data: stat.type === 'file' ? await p.fs.read(stat.path) : new Uint8Array()
      });
      if (stat.type === 'dir')
        for (const child of await p.fs.list(stat.path))
          if (!file || child.path !== p.path(file))
            await add(child, `${name.replace(/\/$/, '')}/${child.name}`);
      await p.drain();
    };
    if (rest.some((n) => n.startsWith('/'))) p.err("tar: Removing leading `/' from member names\n");
    for (const name of rest) {
      const stat = await p.fs.stat(name.startsWith('/') ? name : `${base}/${name}`, { follow: false });
      if (stat) await add(stat, name);
      else {
        p.err(`tar: ${name}: Cannot stat: No such file or directory\n`);
        status = 2;
      }
    }
    let bytes = packTar(entries);
    const filter = filterOf(opts, file);
    if (filter) {
      const how = PACKERS.find(([name]) => name.test(filter))?.[1];
      if (!how) throw noFilter(filter);
      const level = /-(\d+)/.exec(typeof opts.I === 'string' ? opts.I : '')?.[1];
      bytes =
        how === 'gzip'
          ? gzipSync(bytes)
          : how === 'lz4'
            ? lz4Pack(bytes)
            : await packWith(p, how, bytes, level === undefined ? undefined : Number(level));
    }
    if (file)
      await p.fs
        .write(p.path(file), bytes)
        .catch((e) =>
          Promise.reject(
            new Fatal(
              `tar: ${file}: Cannot open: ${reason(e)}\ntar: Error is not recoverable: exiting now`,
              2,
              false
            )
          )
        );
    else p.out(bytes);
    if (status) p.err('tar: Exiting with failure status due to previous errors\n');
    return status;
  }

  let bytes = file
    ? await p.fs
        .read(p.path(file))
        .catch((e) =>
          Promise.reject(
            new Fatal(
              `tar: ${file}: Cannot open: ${reason(e)}\ntar: Error is not recoverable: exiting now\ntar: Child returned status 2`,
              2,
              false
            )
          )
        )
    : await p.race(p.stdin.bytes());
  if (bytes[0] === 4 && bytes[1] === 0x22 && bytes[2] === 0x4d && bytes[3] === 0x18) bytes = lz4Unpack(bytes);
  const packed = packedWith(bytes);
  if (packed && packed !== 'gzip') {
    try {
      bytes = await p.race(unpackWith(packed, bytes));
    } catch {
      p.job.check();
      throw new Fatal(
        `${packed}: (stdin): Compressed data is corrupt\ntar: Child returned status 1\ntar: Error is not recoverable: exiting now`,
        2,
        false
      );
    }
  } else if (packed) {
    try {
      bytes = gunzipSync(bytes);
    } catch {
      throw new Fatal(
        '\ngzip: stdin: unexpected end of file\ntar: Unexpected EOF in archive\ntar: Error is not recoverable: exiting now',
        2,
        false
      );
    }
  } else if (opts.z || (typeof opts.I === 'string' && GZIPS.test(opts.I.split(' ')[0])))
    throw new Fatal(
      '\ngzip: stdin: not in gzip format\ntar: Child returned status 1\ntar: Error is not recoverable: exiting now',
      2,
      false
    );
  const strip = Number(opts.strip ?? 0);
  const wanted = rest.map((r) => (opts.w ? globToRegex(r) : r.replace(/\/$/, '')));
  for (const entry of unpackTar(bytes)) {
    p.job.check();
    if (skipped(entry.name)) continue;
    if (
      wanted.length &&
      !wanted.some((w) =>
        typeof w === 'string'
          ? entry.name.replace(/\/$/, '') === w || entry.name.startsWith(`${w}/`)
          : w.test(entry.name)
      )
    )
      continue;
    if (mode === 't') {
      p.line(
        opts.v
          ? `${modeString(entry.mode, entry.type === 'hard' ? 'file' : entry.type)} root/root ${String(entry.data.length).padStart(9)} ${stamp(p.host, '%Y-%m-%d %H:%M', entry.mtime)} ${entry.name}${entry.type === 'link' ? ` -> ${entry.link}` : ''}`
          : entry.name
      );
      continue;
    }
    const name = entry.name.split('/').slice(strip).join('/').replace(/^\/+/, '');
    if (!name || name.split('/').includes('..')) continue;
    if (opts.v) p.line(entry.name);
    if (opts.O) {
      p.out(entry.data);
      continue;
    }
    const path = `${base}/${name}`.replace(/\/$/, '');
    if (entry.type === 'dir') await p.fs.mkdir(path, { parents: true });
    else {
      await p.fs.mkdir(dirname(path), { parents: true });
      if (entry.type === 'link') {
        if (!(await p.fs.stat(path, { follow: false }))) await p.fs.symlink(entry.link ?? '', path);
      } else if (entry.type === 'hard') {
        const from = (entry.link ?? '').split('/').slice(strip).join('/').replace(/^\/+/, '');
        const data = await p.fs.read(`${base}/${from}`).catch(() => {
          throw new Fatal(
            `tar: ${name}: Cannot hard link to ‘${from}’: No such file or directory\ntar: Exiting with failure status due to previous errors`,
            2,
            false
          );
        });
        await p.fs.write(path, data);
        await p.fs.chmod(path, entry.mode);
      } else {
        if (opts.k && (await p.fs.exists(path))) continue;
        await p.fs.write(path, entry.data);
        if (entry.mode !== 0o644) await p.fs.chmod(path, p.uid && !opts.p ? entry.mode & ~0o022 : entry.mode);
        await p.fs.utimes(path, entry.mtime);
      }
    }
    await p.drain();
  }
};

export const gzip: Program = async (p) => {
  const parallel = /pigz/.test(p.name);
  const { opts, rest } = options(p, parallel ? 'dkcfvrnlqt0123456789p:b:i' : 'dkcfvrnlqt123456789', {
    test: 't',
    quiet: 'q',
    'processes:': 'p',
    'no-name': 'n',
    list: 'l',
    recursive: 'r',
    decompress: 'd',
    uncompress: 'd',
    keep: 'k',
    stdout: 'c',
    'to-stdout': 'c',
    force: 'f',
    verbose: 'v',
    best: '9',
    fast: '1'
  });
  const cat = p.name === 'zcat' || !!opts.c;
  const inflate = !/^(gzip|pigz)$/.test(p.name) || !!opts.d || !!opts.t || !!opts.l;
  const level = Number(Object.keys(opts).find((k) => /^\d$/.test(k)) ?? 6) as 6;
  const unpack = (data: Uint8Array, name: string): Uint8Array => {
    if (!isGzip(data)) throw new Fatal(`\ngzip: ${name}: not in gzip format`, 1, false);
    try {
      return gunzipSync(data);
    } catch {
      throw new Fatal(`\ngzip: ${name}: unexpected end of file`, 1, false);
    }
  };
  if (!rest.length || (rest.length === 1 && rest[0] === '-')) {
    const data = await p.race(p.stdin.bytes());
    if (opts.t) return void unpack(data, 'stdin');
    p.out(inflate ? unpack(data, 'stdin') : gzipSync(data, { level }));
    return;
  }
  for (const name of rest) {
    const path = p.path(name);
    const stat = await p.fs.stat(path);
    if (!stat || stat.type === 'dir') {
      p.err(`gzip: ${name}${stat ? ' is a directory -- ignored' : ': No such file or directory'}\n`);
      p.failed = true;
      continue;
    }
    const data = await p.fs.read(path);
    if (inflate && !/\.(t?gz|z)$/i.test(name) && !cat && !opts.t) {
      p.err(`gzip: ${name}: unknown suffix -- ignored\n`);
      p.failed = true;
      continue;
    }
    const out = inflate ? unpack(data, name) : gzipSync(data, { level });
    if (opts.t) continue;
    if (opts.l) {
      p.line(
        `         compressed        uncompressed  ratio uncompressed_name\n${String(data.length).padStart(19)} ${String(out.length).padStart(19)} ${((1 - (data.length - 18) / Math.max(1, out.length)) * 100).toFixed(1).padStart(5)}% ${name.replace(/\.gz$/, '')}`
      );
      continue;
    }
    if (cat) {
      p.out(out);
      continue;
    }
    const target = inflate ? path.replace(/\.tgz$/, '.tar').replace(/\.(gz|z)$/i, '') : `${path}.gz`;
    await p.fs.write(target, out);
    if (opts.v)
      p.err(
        `${name}:\t${((1 - Math.min(out.length, data.length) / Math.max(1, out.length, data.length)) * 100).toFixed(1).padStart(5)}% -- ${opts.k ? 'created' : 'replaced with'} ${target.split('/').pop()}\n`
      );
    if (!opts.k) await p.fs.rm(path);
  }
};

async function gather(
  p: Proc,
  names: string[],
  recursive: boolean,
  skip: (name: string) => boolean
): Promise<{ name: string; stat: Stat }[]> {
  const out: { name: string; stat: Stat }[] = [];
  for (const name of names) {
    const clean = name.replace(/^\/+/, '').replace(/\/$/, '');
    const stat = await p.fs.stat(p.path(name));
    if (!stat) {
      p.err(`\tzip warning: name not matched: ${name}\n`);
      continue;
    }
    if (skip(clean)) continue;
    if (clean !== '.') out.push({ name: stat.type === 'dir' ? `${clean}/` : clean, stat });
    if (stat.type === 'dir' && recursive)
      for await (const { stat: child } of p.fs.walk(stat.path)) {
        const inner =
          (clean === '.' ? '' : `${clean}/`) +
          child.path.slice(stat.path.length + (stat.path === '/' ? 0 : 1));
        if (!skip(inner)) out.push({ name: child.type === 'dir' ? `${inner}/` : inner, stat: child });
      }
  }
  return out;
}

export const zip: Program = async (p) => {
  // -x takes every following word.
  const at = p.args.indexOf('-x');
  const excluded = at < 0 ? [] : p.args.slice(at + 1).map((g) => globToRegex(g));
  const { opts, rest } = options(
    p,
    'rqje9012345678vuyT',
    { 'recurse-paths': 'r', quiet: 'q', 'junk-paths': 'j' },
    { args: at < 0 ? p.args : p.args.slice(0, at) }
  );
  const [archive, ...names] = rest;
  if (!archive) throw new Fatal('zip error: Nothing to do!', 12, false);
  const target = p.path(/\.\w+$/.test(archive) ? archive : `${archive}.zip`);
  const existing = await p.fs
    .read(target)
    .then((b) => unzipSync(b))
    .catch(() => null);
  const files = await gather(p, names, !!opts.r, (n) => excluded.some((g) => g.test(n)));
  if (!files.length) {
    p.err(`\nzip error: Nothing to do! (${archive.endsWith('.zip') ? archive : `${archive}.zip`})\n`);
    return 12;
  }
  const contents: Record<string, Uint8Array> = { ...existing };
  for (const { name, stat } of files) {
    const key = opts.j ? (name.split('/').pop() as string) : name;
    if (opts.j && stat.type === 'dir') continue;
    if (stat.path === target) continue;
    const data = stat.type === 'dir' ? new Uint8Array() : await p.fs.read(stat.path);
    if (!opts.q) {
      const packed = data.length ? gzipSync(data).length - 18 : 0;
      p.line(
        `  ${existing?.[key] ? 'updating' : 'adding'}: ${key} (${packed < data.length ? `deflated ${Math.round((1 - packed / data.length) * 100)}%` : 'stored 0%'})`
      );
    }
    contents[key] = data;
    await p.drain();
  }
  await p.fs.write(target, zipSync(contents));
};

export const unzip: Program = async (p) => {
  const { opts, rest } = options(p, 'lqond:pjtu', {});
  const [archive, ...members] = rest;
  if (!archive)
    throw new Fatal(
      'UnZip 6.00 of 20 April 2009, by Debian. Original by Info-ZIP.\n\nUsage: unzip [-Z] [-opts[modifiers]] file[.zip] [list] [-x xlist] [-d exdir]',
      10,
      false
    );
  const path = (await p.fs.exists(p.path(archive))) ? p.path(archive) : p.path(`${archive}.zip`);
  const bytes = await p.fs.read(path).catch(() => {
    throw new Fatal(`unzip:  cannot find or open ${archive}, ${archive}.zip or ${archive}.ZIP.`, 9, false);
  });
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Fatal(
      `Archive:  ${archive}\n  End-of-central-directory signature not found.  Either this file is not\n  a zipfile, or it constitutes one disk of a multi-part archive.`,
      9,
      false
    );
  }
  const wanted = members.map((m) => globToRegex(m));
  const names = Object.keys(files).filter((n) => !wanted.length || wanted.some((g) => g.test(n)));
  if (opts.p) return names.forEach((n) => p.out(files[n]));
  if (!opts.q || opts.l) p.line(`Archive:  ${archive}`);
  if (opts.l) {
    p.line('  Length      Date    Time    Name\n---------  ---------- -----   ----');
    const when = stamp(p.host, '%Y-%m-%d %H:%M', (await p.fs.stat(path))?.mtime ?? 0);
    for (const n of names) p.line(`${String(files[n].length).padStart(9)}  ${when}   ${n}`);
    p.line(
      `---------                     -------\n${String(names.reduce((s, n) => s + files[n].length, 0)).padStart(9)}                     ${names.length} file${names.length === 1 ? '' : 's'}`
    );
    return;
  }
  const base = typeof opts.d === 'string' ? p.path(opts.d) : p.cwd;
  const shown = typeof opts.d === 'string' ? `${opts.d.replace(/\/$/, '')}/` : '';
  let overwrite = !!opts.o;
  for (const name of names) {
    const inner = opts.j ? (name.split('/').pop() as string) : name;
    if (!inner || inner.split('/').includes('..')) continue;
    const target = `${base}/${inner}`;
    if (name.endsWith('/')) {
      if (opts.j) continue;
      if (!(await p.fs.exists(target)) && !opts.q) p.line(`   creating: ${shown}${inner}`);
      await p.fs.mkdir(target.replace(/\/$/, ''), { parents: true });
      continue;
    }
    if (!overwrite && (await p.fs.exists(target))) {
      if (opts.n) continue;
      const answer = (await p.ask(`replace ${shown}${inner}? [y]es, [n]o, [A]ll, [N]one, [r]ename: `)) ?? 'N';
      if (answer === 'A') overwrite = true;
      else if (answer === 'N') break;
      else if (!/^y/i.test(answer)) continue;
    }
    await p.fs.mkdir(dirname(target), { parents: true });
    await p.fs.write(target, files[name]);
    if (!opts.q) p.line(`  inflating: ${shown}${inner}`);
    await p.drain();
  }
};
