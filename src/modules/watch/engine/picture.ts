import { newId } from '@/kernel/ids';
import { inHomeTime } from '@/world/brief';
import type { MediaItem } from '@/contracts/common';
import type { Change } from './state';

/* The picture everybody posts in such a case: the page as it was next to the page as it is, with the sentence marked. */

const WIDTH = 1200;
const COLUMN = 540;
const safe = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function lines(text: string, most: number, count: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    if (line && line.length + word.length + 1 > most) {
      out.push(line);
      line = '';
    }
    line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.length > count
    ? [...out.slice(0, count - 1), `${out[count - 1].slice(0, most - 1)}\u2026`]
    : out;
}

export function sideBySide(change: Change): MediaItem | undefined {
  const parts = change.parts.slice(0, 3);
  if (!parts.some(({ was }) => was) || !parts.some(({ now }) => now)) return undefined;
  const size = parts.length === 1 ? 34 : 27;
  const most = Math.floor((COLUMN - 72) / (size * 0.53));
  const column = (which: 'was' | 'now', x: number, mark: string): { svg: string; bottom: number } => {
    let y = 170;
    let svg = '';
    for (const part of parts) {
      const text = part[which];
      if (!text) {
        svg += `<rect x='${x + 32}' y='${y - size}' width='${COLUMN - 150}' height='${size * 1.5}' rx='4' fill='none' stroke='#c3c7cd' stroke-width='2' stroke-dasharray='7 7'/>`;
        y += size * 2.7;
        continue;
      }
      for (const line of lines(text, most, parts.length === 1 ? 8 : 4)) {
        svg += `<rect x='${x + 27}' y='${y - size * 0.95}' width='${Math.min(COLUMN - 50, line.length * size * 0.53 + 14)}' height='${size * 1.32}' fill='${mark}'/><text x='${x + 34}' y='${y}' font-size='${size}'>${safe(line)}</text>`;
        y += size * 1.36;
      }
      y += size * 1.1;
    }
    return { svg, bottom: y };
  };
  const left = column('was', 40, '#fff0b3');
  const right = column('now', WIDTH - 40 - COLUMN, '#ffd2cc');
  const height = Math.round(Math.max(430, left.bottom + 40, right.bottom + 40));
  const day = (at: number | undefined): string =>
    at ? inHomeTime(at, { day: 'numeric', month: 'short', year: 'numeric' }) : 'before';
  const card = (x: number, when: string): string =>
    `<rect x='${x}' y='32' width='${COLUMN}' height='${height - 64}' rx='14' fill='#fff' stroke='#d5d8dd' stroke-width='2'/><path d='M${x} 96h${COLUMN}' stroke='#e6e8eb' stroke-width='2'/><rect x='${x + 24}' y='48' width='${COLUMN - 190}' height='34' rx='17' fill='#f0f1f3'/><text x='${x + 44}' y='72' font-size='20' fill='#555b63'>${safe(change.where.slice(0, 32))}</text><text x='${x + COLUMN - 22}' y='72' font-size='20' fill='#555b63' text-anchor='end'>${safe(when)}</text>`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${WIDTH}' height='${height}' viewBox='0 0 ${WIDTH} ${height}' font-family='Inter, Helvetica, Arial, sans-serif' fill='#16181c'><rect width='100%' height='100%' fill='#e9ebee'/>${card(40, day(change.before))}${card(WIDTH - 40 - COLUMN, day(change.at))}${left.svg}${right.svg}</svg>`;
  return {
    id: newId('media'),
    kind: 'svg',
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: WIDTH,
    height,
    alt: `${change.where}, two versions side by side. Before: ${parts.map(({ was }) => (was ? `"${was}"` : 'nothing')).join(' / ')}. Now: ${parts.map(({ now }) => (now ? `"${now}"` : 'gone')).join(' / ')}.`,
    provenance: 'fictional'
  };
}
