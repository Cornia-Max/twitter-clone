import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { strftime } from '../lang/printf';
import type { Host } from '../host/host';
import type { Ms } from '@/contracts/common';

/** Sizes the way coreutils prints them with -h: rounded up, one decimal below ten. */
export function human(bytes: number, base = 1024): string {
  if (bytes < base) return String(Math.ceil(bytes));
  let value = bytes;
  let unit = -1;
  while (value >= base && unit < 5) {
    value /= base;
    unit++;
  }
  const suffix = (base === 1000 ? 'kMGTPE' : 'KMGTPE')[unit];
  const tenths = Math.ceil(value * 10 - 1e-9) / 10;
  return tenths < 10 ? `${tenths.toFixed(1)}${suffix}` : `${Math.ceil(value - 1e-9)}${suffix}`;
}

/** pip, curl and friends: '1.3 MB'. */
export function megabytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  if (bytes < 1e6) return `${(bytes / 1e3).toFixed(1)} kB`;
  return bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`;
}

export function modeString(mode: number, type: string): string {
  const kind = { dir: 'd', link: 'l', char: 'c', block: 'b', fifo: 'p', file: '-' }[type] ?? '-';
  let out = kind;
  for (let shift = 6; shift >= 0; shift -= 3) {
    const bits = (mode >> shift) & 7;
    out += bits & 4 ? 'r' : '-';
    out += bits & 2 ? 'w' : '-';
    if (shift === 0 && mode & 0o1000) out += bits & 1 ? 't' : 'T';
    else out += bits & 1 ? 'x' : '-';
  }
  return out;
}

export const stamp = (host: Host, format: string, at: Ms = clock.now()): string =>
  strftime(format, new Date(at), host.zone);

export const elapsed = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number): string => String(n).padStart(2, '0');
  return s < 3600
    ? `${two(Math.floor(s / 60))}:${two(s % 60)}`
    : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};

/** Right-aligns numbers, left-aligns the rest, like `column -t` with some columns turned. */
export function table(rows: string[][], right: number[] = [], gap = 1): string {
  const widths = rows.reduce<number[]>(
    (max, row) => row.map((cell, i) => Math.max(max[i] ?? 0, cell.length)),
    []
  );
  return rows
    .map((row) =>
      row
        .map((cell, i) =>
          right.includes(i) ? cell.padStart(widths[i]) : i === row.length - 1 ? cell : cell.padEnd(widths[i])
        )
        .join(' '.repeat(gap))
    )
    .join('\n')
    .concat('\n');
}

export function parseSize(text: string): number {
  const match = /^([\d.]+)\s*([kKmMgGtT]?)(i?[bB])?$/.exec(text);
  if (!match) return NaN;
  const power = ' kmgt'.indexOf(match[2].toLowerCase() || ' ');
  return Math.round(Number(match[1]) * (match[3] === 'B' ? 1000 : 1024) ** Math.max(0, power));
}

export const isBinaryContent = (bytes: Uint8Array): boolean => bytes.subarray(0, 8000).includes(0);

/** A tqdm progress bar line, without the carriage return. */
export function tqdm(input: {
  label?: string;
  done: number;
  total: number;
  seconds: number;
  unit?: string;
  bytes?: boolean;
  cols: number;
}): string {
  const { label = '', done, total, seconds, unit = 'it', bytes = false, cols } = input;
  const fraction = total ? Math.min(1, done / total) : 1;
  const count = (n: number): string =>
    bytes ? (n < 999.5 ? n.toFixed(0) : siCount(n)) : String(Math.round(n));
  const rate = seconds > 0 ? done / seconds : 0;
  const speed = bytes
    ? `${rate ? siCount(rate) : '?'}B/s`
    : rate === 0
      ? `?${unit}/s`
      : rate < 1
        ? `${(1 / rate).toFixed(2)}s/${unit}`
        : `${rate.toFixed(2)}${unit}/s`;
  const left = label ? `${label}: ` : '';
  const right = `| ${count(done)}/${count(total)} [${elapsed(seconds)}<${rate ? elapsed((total - done) / rate) : '?'}, ${speed}]`;
  const head = `${left}${String(Math.floor(fraction * 100)).padStart(3)}%|`;
  const width = Math.max(1, Math.min(cols, 140) - head.length - right.length - 1);
  const eighths = Math.floor(fraction * width * 8);
  const bar = '█'.repeat(Math.floor(eighths / 8)) + (eighths % 8 ? ' ▏▎▍▌▋▊▉'[eighths % 8] : '');
  // Like tqdm itself: cut at the edge, or every step of it would leave a line behind on a narrow screen.
  return `${head}${bar.padEnd(width)}${right}`.slice(0, cols - 1);
}
function siCount(n: number): string {
  let value = n;
  for (const unit of ['', 'k', 'M', 'G']) {
    if (value < 999.5)
      return `${value < 9.995 ? value.toFixed(2) : value < 99.95 ? value.toFixed(1) : value.toFixed(0)}${unit}`;
    value /= 1000;
  }
  return `${value.toFixed(2)}T`;
}

/** Yes/no questions of the usual kind. Enter takes the default. */
export const said = (answer: string | null, fallback: boolean): boolean =>
  answer === null ? false : answer.trim() ? /^y/i.test(answer.trim()) : fallback;

/** Stable random-looking text for ids that nothing else needs to know. */
export function idText(seed: string, length: number): string {
  const r = rng(seed);
  return Array.from({ length }, () => 'abcdefghijkmnpqrstuvwxyz0123456789'[r.int(0, 33)]).join('');
}
