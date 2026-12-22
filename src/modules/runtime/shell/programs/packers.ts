import { reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import type { Proc, Program } from '../host/proc';

/* xz, bzip2 and zstd. Unpacking happens here; packing is work for the real programs, see tools.ts. */

export type Packer = 'xz' | 'bzip2' | 'zstd';

/** What the first bytes say a file was packed with. */
export function packedWith(bytes: Uint8Array): Packer | 'gzip' | null {
  const [a, b, c, d] = bytes;
  if (a === 0x1f && b === 0x8b) return 'gzip';
  if (a === 0x42 && b === 0x5a && c === 0x68) return 'bzip2';
  if (a === 0xfd && b === 0x37 && c === 0x7a && d === 0x58) return 'xz';
  return a === 0x28 && b === 0xb5 && c === 0x2f && d === 0xfd ? 'zstd' : null;
}

/** Data that ends too early or is damaged. */
class Damaged extends Error {}

/** bzip2 block after block: Huffman codes, move-to-front, Burrows-Wheeler, run lengths. */
export function bunzip2(data: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [];
  let at = 0;
  let bit = 0;
  const read = (count: number): number => {
    let value = 0;
    while (count > 0) {
      if (at >= data.length) throw new Damaged('unexpected end of file');
      const take = Math.min(count, 8 - bit);
      value = value * 2 ** take + ((data[at] >> (8 - bit - take)) & ((1 << take) - 1));
      bit += take;
      count -= take;
      if (bit === 8) {
        bit = 0;
        at++;
      }
    }
    return value;
  };
  while (at < data.length) {
    if (at + 4 > data.length || packedWith(data.subarray(at)) !== 'bzip2') break;
    at += 3;
    const limit = (read(8) - 48) * 100_000;
    if (!(limit >= 100_000 && limit <= 900_000)) throw new Damaged('data integrity error');
    for (;;) {
      const magic = read(48);
      read(32);
      if (magic === 0x177245385090) {
        if (bit) {
          bit = 0;
          at++;
        }
        break;
      }
      if (magic !== 0x314159265359) throw new Damaged('data integrity error');
      out.push(block(read, limit));
    }
  }
  const all = new Uint8Array(out.reduce((sum, part) => sum + part.length, 0));
  let to = 0;
  for (const part of out) {
    all.set(part, to);
    to += part.length;
  }
  return all;
}
function block(read: (count: number) => number, limit: number): Uint8Array {
  read(1);
  const origin = read(24);
  const symbols: number[] = [];
  const groups = read(16);
  for (let i = 0; i < 16; i++)
    if (groups & (0x8000 >> i)) {
      const used = read(16);
      for (let k = 0; k < 16; k++) if (used & (0x8000 >> k)) symbols.push(i * 16 + k);
    }
  const tables = read(3);
  const selectors = read(15);
  if (tables < 2 || tables > 6 || !selectors) throw new Damaged('data integrity error');
  const front = Array.from({ length: tables }, (_, i) => i);
  const chosen = new Uint8Array(selectors);
  for (let i = 0; i < selectors; i++) {
    let k = 0;
    while (read(1)) if (++k >= tables) throw new Damaged('data integrity error');
    const [table] = front.splice(k, 1);
    front.unshift(table);
    chosen[i] = table;
  }
  const size = symbols.length + 2;
  const codes = Array.from({ length: tables }, () => {
    const lengths = new Uint8Array(size);
    let length = read(5);
    for (let i = 0; i < size; i++) {
      while (read(1)) length += read(1) ? -1 : 1;
      if (length < 1 || length > 20) throw new Damaged('data integrity error');
      lengths[i] = length;
    }
    // Canonical codes: how many there are of a length, the first of them, and the symbols in order.
    const counts = new Int32Array(22);
    for (const l of lengths) counts[l]++;
    const sorted = [...lengths.keys()].sort((a, b) => lengths[a] - lengths[b] || a - b);
    return { counts, sorted };
  });
  const bytes = new Uint32Array(limit);
  let length = 0;
  let left = 0;
  let selector = 0;
  let code = codes[0];
  let run = 0;
  let weight = 1;
  for (;;) {
    if (!left) {
      if (selector >= selectors) throw new Damaged('data integrity error');
      code = codes[chosen[selector++]];
      left = 50;
    }
    left--;
    let value = 0;
    let first = 0;
    let index = 0;
    let symbol = -1;
    for (let l = 1; l <= 20; l++) {
      value |= read(1);
      const count = code.counts[l];
      if (value - count < first) {
        symbol = code.sorted[index + (value - first)];
        break;
      }
      index += count;
      first = (first + count) << 1;
      value <<= 1;
    }
    if (symbol < 0) throw new Damaged('data integrity error');
    if (symbol < 2) {
      run += weight << symbol;
      weight <<= 1;
      continue;
    }
    if (run) {
      if (length + run > limit) throw new Damaged('data integrity error');
      bytes.fill(symbols[0], length, length + run);
      length += run;
      run = 0;
      weight = 1;
    }
    if (symbol === size - 1) break;
    if (length >= limit) throw new Damaged('data integrity error');
    const [byte] = symbols.splice(symbol - 1, 1);
    symbols.unshift(byte);
    bytes[length++] = byte;
  }
  if (origin >= length) throw new Damaged('data integrity error');
  const starts = new Uint32Array(257);
  for (let i = 0; i < length; i++) starts[(bytes[i] & 0xff) + 1]++;
  for (let i = 0; i < 256; i++) starts[i + 1] += starts[i];
  for (let i = 0; i < length; i++) bytes[starts[bytes[i] & 0xff]++] |= i << 8;
  let out = new Uint8Array(length + (length >> 2) + 16);
  let to = 0;
  let same = 0;
  let before = -1;
  let position = bytes[origin] >>> 8;
  for (let i = 0; i < length; i++) {
    const entry = bytes[position];
    const byte = entry & 0xff;
    position = entry >>> 8;
    const times = same === 4 ? byte : 1;
    if (to + times > out.length) {
      const more = new Uint8Array(out.length * 2 + times);
      more.set(out);
      out = more;
    }
    if (same === 4) {
      out.fill(before, to, to + times);
      to += times;
      same = 0;
      before = -1;
      continue;
    }
    out[to++] = byte;
    same = byte === before ? same + 1 : 1;
    before = byte;
  }
  return out.slice(0, to);
}

const CDN = 'https://cdn.jsdelivr.net/npm';
const loaded = new Map<string, Promise<unknown>>();
function library<T>(path: string): Promise<T> {
  let work = loaded.get(path);
  if (!work) {
    work = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ `${CDN}/${path}`);
    loaded.set(path, work);
    work.catch(() => loaded.delete(path));
  }
  return work as Promise<T>;
}
export async function unpackWith(kind: Packer, data: Uint8Array): Promise<Uint8Array> {
  if (kind === 'bzip2') return bunzip2(data);
  if (kind === 'zstd') {
    const { decompress } = await library<{ decompress: (data: Uint8Array) => Uint8Array }>(
      'fzstd@0.1.1/esm/index.mjs'
    );
    return decompress(data);
  }
  const { default: xz } = await library<{
    default: { XzReadableStream: new (from: ReadableStream<Uint8Array>) => ReadableStream<Uint8Array> };
  }>('xz-decompress@0.2.3/+esm');
  return new Uint8Array(
    await new Response(new xz.XzReadableStream(new Blob([data.slice()]).stream())).arrayBuffer()
  );
}

/** Packs like the program itself, with 7-Zip and Zstandard compiled for the browser. */
export async function packWith(p: Proc, kind: Packer, data: Uint8Array, level?: number): Promise<Uint8Array> {
  const { Toolbox } = await import('./tools');
  const box = new Toolbox(p);
  try {
    if (kind === 'zstd') return (await box.run('squeeze', { bytes: data, level: level ?? 3 })).bytes;
    const { made, out } = await box.run('sevenZip', {
      args: ['a', `-t${kind}`, `-mx=${level ?? (kind === 'xz' ? 6 : 9)}`, 'packed', 'plain'],
      cwd: '/work',
      files: [{ path: '/work/plain', bytes: data }],
      folders: []
    });
    const packed = made.find(({ path }) => path.startsWith('/work/packed'))?.bytes;
    if (!packed) throw new Fatal(out.trim() || 'Cannot allocate memory');
    return packed;
  } finally {
    box.close();
  }
}

const SUFFIX = { xz: /\.(xz|lzma)$/, bzip2: /\.(bz2?|bz)$/, zstd: /\.zst$/ };

export const packer: Program = async (p: Proc) => {
  const kind: Packer = /xz/.test(p.name) ? 'xz' : /^b/.test(p.name) ? 'bzip2' : 'zstd';
  const { opts, rest } = options(p, `dzkcftvqT:0123456789${kind === 'zstd' ? 'o:' : 'esM:l'}`, {
    decompress: 'd',
    uncompress: 'd',
    compress: 'z',
    keep: 'k',
    stdout: 'c',
    'to-stdout': 'c',
    force: 'f',
    test: 't',
    quiet: 'q',
    verbose: 'v',
    'threads:': 'T',
    rm: 'rm',
    'long?': 'long',
    ultra: 'ultra',
    version: 'version'
  });
  const name = kind === 'bzip2' ? 'bzip2' : kind;
  if (opts.version)
    return p.line(
      {
        xz: 'xz (XZ Utils) 5.4.5\nliblzma 5.4.5',
        bzip2: 'bzip2, a block-sorting file compressor.  Version 1.0.8, 13-Jul-2019.',
        zstd: '*** Zstandard CLI (64-bit) v1.5.5, by Yann Collet ***'
      }[kind]
    );
  const cat = /cat$/.test(p.name) || !!opts.c;
  const inflate = !!opts.d || !!opts.t || /^(un|bun)|cat$/.test(p.name);
  const files = rest.filter((r) => r !== '-');
  const digits = Object.keys(opts).filter((o) => /^\d$/.test(o));
  const level = digits.length
    ? Number(kind === 'zstd' ? /-(\d+)/.exec(p.args.join(' '))?.[1] : digits.at(-1))
    : undefined;
  const open = async (data: Uint8Array, shown: string): Promise<Uint8Array> => {
    if (packedWith(data) !== kind)
      throw new Fatal(
        kind === 'xz'
          ? `xz: ${shown}: File format not recognized`
          : kind === 'zstd'
            ? `zstd: ${shown}: unsupported format`
            : `bzip2: ${shown} is not a bzip2 file.`,
        kind === 'bzip2' ? 2 : 1,
        false
      );
    try {
      return await p.race(unpackWith(kind, data));
    } catch (error) {
      p.job.check();
      if (error instanceof TypeError)
        throw new Fatal(`${name}: ${shown}: Resource temporarily unavailable`, 1, false);
      throw new Fatal(
        `${name}: ${shown}: ${kind === 'xz' ? 'Compressed data is corrupt' : 'data integrity (CRC) error in data'}`,
        kind === 'bzip2' ? 2 : 1,
        false
      );
    }
  };
  if (!files.length) {
    if (!inflate) {
      const plain = await p.race(p.stdin.bytes());
      if (p.stdout.isTty && !opts.f) throw new Fatal('Compressed data cannot be written to a terminal');
      p.out(await packWith(p, kind, plain, level));
      return;
    }
    const out = await open(await p.race(p.stdin.bytes()), '(stdin)');
    if (!opts.t) p.out(out);
    return;
  }
  for (const file of files) {
    const path = p.path(file);
    let data: Uint8Array;
    try {
      data = await p.fs.read(path);
    } catch (error) {
      p.err(
        kind === 'bzip2'
          ? `bzip2: Can't open input file ${file}: ${reason(error)}.\n`
          : kind === 'zstd'
            ? `zstd: can't stat ${file} : ${reason(error)} -- ignored \n`
            : `xz: ${file}: ${reason(error)}\n`
      );
      p.failed = true;
      continue;
    }
    if (!inflate) {
      const packed = await packWith(p, kind, data, level);
      if (cat) {
        p.out(packed);
        continue;
      }
      const target =
        typeof opts.o === 'string'
          ? p.path(opts.o)
          : `${path}.${{ xz: 'xz', bzip2: 'bz2', zstd: 'zst' }[kind]}`;
      if (!opts.f && (await p.fs.exists(target))) {
        p.err(`${name}: ${target.split('/').pop()}: File exists\n`);
        p.failed = true;
        continue;
      }
      await p.fs.write(target, packed);
      if (kind === 'zstd' ? opts.rm : !opts.k) await p.fs.rm(path);
      if (kind === 'zstd' && !opts.q)
        p.err(
          `${file.padEnd(20)} :${((packed.length / Math.max(1, data.length)) * 100).toFixed(2)}%   (${data.length} => ${packed.length} bytes, ${target.split('/').pop()}) \n`
        );
      continue;
    }
    if (!SUFFIX[kind].test(file) && !cat && !opts.t && !opts.o) {
      p.err(`${name}: ${file}: Filename has an unknown suffix, skipping\n`);
      p.failed = true;
      continue;
    }
    const out = await open(data, file);
    if (opts.t) continue;
    if (cat) {
      p.out(out);
      continue;
    }
    const target = typeof opts.o === 'string' ? p.path(opts.o) : path.replace(SUFFIX[kind], '');
    if (!opts.f && (await p.fs.exists(target))) {
      p.err(`${name}: ${target.split('/').pop()}: File exists\n`);
      p.failed = true;
      continue;
    }
    await p.fs.write(target, out);
    // zstd leaves the packed file where it is, the others take it away.
    if (kind === 'zstd' ? opts.rm : !opts.k) await p.fs.rm(path);
    else if (kind === 'zstd' && !opts.q) p.err(`${file.padEnd(20)}: ${out.length} bytes \n`);
  }
};
