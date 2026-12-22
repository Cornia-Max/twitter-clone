import { reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { concat } from '../host/streams';
import type { Program } from '../host/proc';

/* LZ4 frames as the real lz4 writes and reads them: blocks of 4 MB that stand on their own, with checksums. */

const P1 = 2654435761;
const P2 = 2246822519;
const P3 = 3266489917;
const P4 = 668265263;
const P5 = 374761393;
const roll = (x: number, by: number): number => (x << by) | (x >>> (32 - by));

export function xxh32(data: Uint8Array, seed = 0): number {
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  let at = 0;
  let h: number;
  if (data.length >= 16) {
    let a = (seed + P1 + P2) | 0;
    let b = (seed + P2) | 0;
    let c = seed | 0;
    let d = (seed - P1) | 0;
    const round = (acc: number): number => {
      const next = Math.imul(roll((acc + Math.imul(view.getUint32(at, true), P2)) | 0, 13), P1);
      at += 4;
      return next;
    };
    while (at <= data.length - 16) {
      a = round(a);
      b = round(b);
      c = round(c);
      d = round(d);
    }
    h = (roll(a, 1) + roll(b, 7) + roll(c, 12) + roll(d, 18)) | 0;
  } else h = (seed + P5) | 0;
  h = (h + data.length) | 0;
  for (; at + 4 <= data.length; at += 4)
    h = Math.imul(roll((h + Math.imul(view.getUint32(at, true), P3)) | 0, 17), P4);
  for (; at < data.length; at++) h = Math.imul(roll((h + Math.imul(data[at], P5)) | 0, 11), P1);
  h = Math.imul(h ^ (h >>> 15), P2);
  h = Math.imul(h ^ (h >>> 13), P3);
  return (h ^ (h >>> 16)) >>> 0;
}

const HASH_BITS = 16;
/** One block. null when it would not get smaller. */
function packBlock(data: Uint8Array): Uint8Array | null {
  const out = new Uint8Array(data.length);
  const table = new Int32Array(1 << HASH_BITS).fill(-1);
  const word = (i: number): number =>
    data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24);
  let to = 0;
  let from = 0;
  const count = (n: number): void => {
    for (; n >= 255; n -= 255) out[to++] = 255;
    out[to++] = n;
  };
  const emit = (end: number, back: number, length: number): boolean => {
    const plain = end - from;
    if (to + plain + plain / 255 + length / 255 + 16 > out.length) return false;
    out[to++] = (Math.min(plain, 15) << 4) | (back ? Math.min(length - 4, 15) : 0);
    if (plain >= 15) count(plain - 15);
    out.set(data.subarray(from, end), to);
    to += plain;
    if (!back) return true;
    out[to++] = back & 255;
    out[to++] = back >> 8;
    if (length - 4 >= 15) count(length - 19);
    return true;
  };
  // The format wants the last five bytes plain, and no match that begins in the last twelve.
  for (let i = 0; i < data.length - 12;) {
    const now = word(i);
    const slot = Math.imul(now, P1) >>> (32 - HASH_BITS);
    const before = table[slot];
    table[slot] = i;
    if (before < 0 || i - before > 65_535 || word(before) !== now) {
      i += 1 + ((i - from) >> 6);
      continue;
    }
    let length = 4;
    while (i + length < data.length - 5 && data[before + length] === data[i + length]) length++;
    if (!emit(i, i - before, length)) return null;
    i += length;
    from = i;
  }
  return emit(data.length, 0, 0) ? out.slice(0, to) : null;
}

const word32 = (n: number): Uint8Array => Uint8Array.of(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24);
const BLOCK = 1 << 22;
export function lz4Pack(data: Uint8Array): Uint8Array {
  // Version 1, blocks on their own, checksum of the content; blocks of up to 4 MB.
  const settings = Uint8Array.of(0x64, 0x70);
  const parts = [word32(0x184d2204), settings, Uint8Array.of((xxh32(settings) >>> 8) & 255)];
  for (let at = 0; at < data.length; at += BLOCK) {
    const block = data.subarray(at, at + BLOCK);
    const packed = packBlock(block);
    parts.push(packed ? word32(packed.length) : word32((block.length | 0x80000000) >>> 0), packed ?? block);
  }
  parts.push(word32(0), word32(xxh32(data)));
  return concat(parts);
}

export function lz4Unpack(data: Uint8Array): Uint8Array {
  let out = new Uint8Array(Math.max(1 << 16, data.length * 3));
  let to = 0;
  let at = 0;
  const damaged = (): never => {
    throw new Error('Decompression error');
  };
  const u32 = (): number => {
    if (at + 4 > data.length) damaged();
    at += 4;
    return (data[at - 4] | (data[at - 3] << 8) | (data[at - 2] << 16) | (data[at - 1] << 24)) >>> 0;
  };
  const room = (more: number): void => {
    if (to + more <= out.length) return;
    const bigger = new Uint8Array(Math.max(out.length * 2, to + more));
    bigger.set(out);
    out = bigger;
  };
  while (at < data.length) {
    const magic = u32();
    if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) {
      const skip = u32();
      at += skip;
      continue;
    }
    if (magic !== 0x184d2204) damaged();
    const start = to;
    const flags = data[at];
    at += 2 + (flags & 8 ? 8 : 0) + (flags & 1 ? 4 : 0) + 1;
    for (;;) {
      const size = u32();
      if (!size) break;
      const plain = size >>> 31 === 1;
      const end = at + (size & 0x7fffffff);
      if (end > data.length) damaged();
      if (plain) {
        room(end - at);
        out.set(data.subarray(at, end), to);
        to += end - at;
        at = end;
      }
      const more = (length: number): number => {
        if (length < 15) return length;
        let add: number;
        do {
          add = data[at++];
          length += add;
        } while (add === 255 && at < end);
        return length;
      };
      while (at < end) {
        const token = data[at++];
        const literals = more(token >> 4);
        room(literals);
        out.set(data.subarray(at, at + literals), to);
        at += literals;
        to += literals;
        if (at >= end) break;
        const back = data[at] | (data[at + 1] << 8);
        at += 2;
        const length = more(token & 15) + 4;
        if (!back || back > to - start) damaged();
        room(length);
        if (back >= length) out.copyWithin(to, to - back, to - back + length);
        else for (let i = 0; i < length; i++) out[to + i] = out[to + i - back];
        to += length;
      }
      if (flags & 16) at += 4;
    }
    if (flags & 4 && u32() !== xxh32(out.subarray(start, to)))
      throw new Error('Decompression error : content checksum');
  }
  return out.slice(0, to);
}

export const lz4: Program = async (p) => {
  const { opts, rest } = options(p, 'dzcfkmqvtlrhV123456789T:B:', {
    decompress: 'd',
    uncompress: 'd',
    compress: 'z',
    stdout: 'c',
    'to-stdout': 'c',
    force: 'f',
    keep: 'k',
    multiple: 'm',
    quiet: 'q',
    verbose: 'v',
    test: 't',
    rm: 'rm',
    best: '9',
    'fast?': '1',
    'no-frame-crc': 'x',
    'content-size': 'x',
    help: 'h',
    version: 'V'
  });
  if (opts.V) return p.line('*** lz4 v1.9.4 64-bit multithread, by Yann Collet ***');
  if (opts.h)
    return p.line(
      '*** lz4 v1.9.4 64-bit multithread, by Yann Collet ***\nUsage : \n      lz4 [arg] [input] [output] \n\ninput   : a filename \n          with no FILE, or when FILE is - or stdin, read standard input\nArguments : \n -1     : fast compression (default) \n -9     : slowest compression level \n -d     : decompression (default for .lz4 extension)\n -f     : overwrite output without prompting \n -k     : preserve source files(s)  (default) \n--rm    : remove source file(s) after successful de/compression \n -h/-H  : display help/long help and exit '
    );
  const cat = p.name === 'lz4cat' || !!opts.c;
  const files = rest.filter((f) => f !== '-');
  const packed = (name: string): boolean => /\.lz4$/.test(name);
  const inflate =
    !!opts.d || !!opts.t || /^(un|lz4cat)/.test(p.name) || (!opts.z && files.length > 0 && packed(files[0]));
  const work = (data: Uint8Array, shown: string): Uint8Array => {
    if (!inflate) return lz4Pack(data);
    if (data[0] !== 4 || data[1] !== 0x22)
      if (!(data[0] >= 0x50 && data[0] < 0x60 && data[1] === 0x2a))
        throw new Fatal('Error 44 : Unrecognized header : file cannot be decoded', 44, false);
    try {
      return lz4Unpack(data);
    } catch (error) {
      throw new Fatal(`Error 66 : ${shown} : ${(error as Error).message}`, 66, false);
    }
  };
  if (!files.length) {
    const out = work(await p.race(p.stdin.bytes()), 'stdin');
    if (!opts.t) p.out(out);
    return;
  }
  const several = !!opts.m || !!opts.r;
  for (const file of several ? files : files.slice(0, 1)) {
    let data: Uint8Array;
    try {
      data = await p.fs.read(p.path(file));
    } catch (error) {
      p.err(`${file}: ${reason(error)} \n`);
      p.failed = true;
      continue;
    }
    const out = work(data, file);
    if (opts.t) {
      if (!opts.q) p.err(`${file.padEnd(20)} : decoded ${out.length} bytes \n`);
      continue;
    }
    if (cat || (!several && rest[1] === '-')) {
      p.out(out);
      continue;
    }
    if (inflate && !packed(file) && !files[1])
      throw new Fatal('Cannot determine an output filename', 61, false);
    const target = (!several && files[1]) || (inflate ? file.replace(/\.lz4$/, '') : `${file}.lz4`);
    if (!opts.f && (await p.fs.exists(p.path(target)))) {
      const answer = p.stdin.isTty
        ? await p.ask(`${target} already exists; do you want to overwrite (y/N) ? `)
        : 'n';
      if (!/^y/i.test(answer ?? '')) {
        p.err(`${p.stdin.isTty ? '' : `${target} already exists; `}not overwritten  \n`);
        p.failed = true;
        continue;
      }
    }
    await p.fs.write(p.path(target), out);
    if (opts.rm) await p.fs.rm(p.path(file));
    if (!opts.q)
      p.err(
        inflate
          ? `${file.padEnd(20)} : decoded ${out.length} bytes \n`
          : `Compressed ${data.length} bytes into ${out.length} bytes ==> ${((out.length / Math.max(1, data.length)) * 100).toFixed(2)}%\n`
      );
  }
};
