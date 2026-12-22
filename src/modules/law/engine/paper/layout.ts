import { printable, textWidth } from './metrics';
import type { Font } from './metrics';

/* Sets a document in type once: the viewer draws these pages and the PDF contains the same ones. */

export type Mark =
  | {
      kind: 'text';
      x: number;
      y: number;
      text: string;
      font: Font;
      size: number;
      width: number;
      colour?: string;
    }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number; colour?: string }
  | { kind: 'box'; x: number; y: number; size: number; ticked?: boolean };

export interface Page {
  marks: Mark[];
}

export interface PaperLayout {
  title: string;
  width: number;
  height: number;
  pages: Page[];
}

export interface Run {
  text: string;
  font: Font;
}

export type Block =
  | {
      kind: 'text';
      runs: Run[];
      size?: number;
      align?: 'left' | 'center' | 'right';
      /** First line, then the others. */
      indent?: [number, number];
      /** Printed in the margin of the first line: '1.', '•'. */
      marker?: string;
      before?: number;
      after?: number;
      leading?: number;
      /** Stays on one page with the block after it. */
      keep?: boolean;
      /** Narrower column, from the left margin. */
      x?: number;
      width?: number;
    }
  | { kind: 'rule'; before?: number; after?: number; x?: number; width?: number; double?: boolean }
  | { kind: 'space'; height: number }
  | { kind: 'break' }
  | { kind: 'caption'; left: Run[][]; right: Run[][]; brackets: boolean }
  /** Things at fixed places of the current page: forms. */
  | { kind: 'form'; height: number; marks: Mark[] };

export const text = (value: string, font: Font = 'r'): Run => ({ text: printable(value), font });

/** `**bold**` and `*italic*` as runs. */
export function inline(value: string, base: Font = 'r'): Run[] {
  const runs: Run[] = [];
  for (const part of value.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_(?=\W|$))/)) {
    if (!part) continue;
    const bold = /^(\*\*|__)([\s\S]+)\1$/.exec(part);
    const italic = bold ? null : /^([*_])([\s\S]+)\1$/.exec(part);
    runs.push(text(bold?.[2] ?? italic?.[2] ?? part, bold ? 'b' : italic ? 'i' : base));
  }
  return runs;
}

/** Markdown as lawyers use it: headings, paragraphs, numbered points, quotes, lists. */
export function blocksOf(markdown: string, { size = 12, leading = 1.2, firstLine = 0 } = {}): Block[] {
  const blocks: Block[] = [];
  const lead = size * leading;
  const gap = leading > 1.5 ? 0 : size * 0.7;
  const plain = markdown
    .replace(/\r/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`/g, '');
  const paragraph = (lines: string[], more: Partial<Extract<Block, { kind: 'text' }>> = {}): void => {
    // A line that ends early on purpose (addresses, signatures) has two spaces or is short among short ones.
    const hard = lines.length > 1 && lines.every((line) => line.length < 60);
    for (const [i, value] of (hard ? lines : [lines.join(' ')]).entries())
      blocks.push({
        kind: 'text',
        runs: inline(value.trim()),
        size,
        leading: lead,
        after: hard && i < lines.length - 1 ? 0 : gap,
        ...(!hard && firstLine && { indent: [firstLine, 0] as [number, number] }),
        ...more
      });
  };
  for (const chunk of plain.split(/\n\s*\n/)) {
    let open: string[] = [];
    const flush = (): void => {
      if (open.length) paragraph(open);
      open = [];
    };
    for (const line of chunk.split('\n')) {
      const heading = /^\s*#{1,6}\s+(.+)$/.exec(line);
      const item = /^\s*(\d{1,3}[.)]|\(?[a-z][.)]|[-*•])\s+(.+)$/.exec(line);
      const quote = /^\s*>\s?(.*)$/.exec(line);
      if (heading) {
        flush();
        blocks.push({
          kind: 'text',
          runs: [text(heading[1].replace(/\*+/g, ''), 'b')],
          size,
          leading: lead,
          align: /^\s*#\s/.test(line) || leading > 1.5 ? 'center' : 'left',
          before: gap * 0.6,
          after: gap,
          keep: true
        });
      } else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
        flush();
        blocks.push({ kind: 'rule', before: 4, after: gap });
      } else if (item) {
        flush();
        paragraph([item[2]], {
          marker: /^[-*•]$/.test(item[1]) ? '•' : item[1],
          indent: leading > 1.5 ? [firstLine + 24, 0] : [24, 24]
        });
      } else if (quote) {
        flush();
        if (quote[1].trim()) paragraph([quote[1]], { indent: [36, 36] });
      } else if (line.trim()) open.push(line);
    }
    flush();
  }
  return blocks;
}

interface Word {
  text: string;
  font: Font;
  width: number;
  /** A space stands before it. */
  spaced: boolean;
}

function wordsOf(runs: Run[], size: number): Word[] {
  const words: Word[] = [];
  let spaced = false;
  for (const run of runs)
    for (const part of run.text.split(/( +)/)) {
      if (!part) continue;
      if (part.startsWith(' ')) spaced = true;
      else {
        words.push({ text: part, font: run.font, width: textWidth(part, run.font, size), spaced });
        spaced = false;
      }
    }
  return words;
}

export interface Line {
  words: Word[];
  width: number;
}

/** Greedy line breaking; words wider than the column (web addresses) are cut. */
export function breakLines(runs: Run[], size: number, first: number, rest = first): Line[] {
  const lines: Line[] = [{ words: [], width: 0 }];
  const room = (): number => (lines.length === 1 ? first : rest);
  const add = (word: Word): void => {
    const line = lines[lines.length - 1];
    const space = word.spaced && line.words.length ? textWidth(' ', word.font, size) : 0;
    if (line.width + space + word.width <= room() + 0.01 || (!line.words.length && word.text.length < 2)) {
      line.words.push({ ...word, spaced: space > 0 });
      line.width += space + word.width;
    } else if (!line.words.length) {
      let cut = word.text.length - 1;
      while (cut > 1 && textWidth(word.text.slice(0, cut), word.font, size) > room()) cut--;
      const head = word.text.slice(0, cut);
      const width = textWidth(head, word.font, size);
      line.words.push({ ...word, text: head, width, spaced: false });
      line.width = width;
      lines.push({ words: [], width: 0 });
      const tail = word.text.slice(cut);
      add({ ...word, text: tail, width: textWidth(tail, word.font, size), spaced: false });
    } else {
      lines.push({ words: [], width: 0 });
      add({ ...word, spaced: false });
    }
  };
  wordsOf(runs, size).forEach(add);
  return lines;
}

const drawLine = (line: Line, x: number, y: number, size: number): Mark[] => {
  const marks: Mark[] = [];
  let at = x;
  for (const word of line.words) {
    const last = marks[marks.length - 1];
    const lead = word.spaced ? textWidth(' ', word.font, size) : 0;
    if (last?.kind === 'text' && last.font === word.font) {
      last.text += (word.spaced ? ' ' : '') + word.text;
      last.width += lead + word.width;
    } else
      marks.push({
        kind: 'text',
        x: at + lead,
        y,
        text: word.text,
        font: word.font,
        size,
        width: word.width
      });
    at += lead + word.width;
  }
  return marks;
};

export interface Sheet {
  title: string;
  /** Letter in the Americas, A4 elsewhere. */
  a4?: boolean;
  margin?: { top: number; right: number; bottom: number; left: number };
  /** Numbered lines and ruled margins, as the courts of California want them. */
  pleading?: boolean;
  /** Added to every page when the number of pages is known: stamps, page numbers. */
  furniture?: (page: number, pages: number, width: number, height: number) => Mark[];
  blocks: Block[];
}

export function layOut(sheet: Sheet): PaperLayout {
  const [width, height] = sheet.a4 ? [595, 842] : [612, 792];
  const margin = sheet.margin ?? { top: 72, right: 72, bottom: 72, left: 72 };
  const column = width - margin.left - margin.right;
  const pages: Page[] = [{ marks: [] }];
  let y = margin.top;
  const page = (): Page => pages[pages.length - 1];
  const turn = (): void => {
    pages.push({ marks: [] });
    y = margin.top;
  };
  const room = (): number => height - margin.bottom - y;

  for (const [index, block] of sheet.blocks.entries()) {
    if (block.kind === 'break') {
      turn();
      continue;
    }
    if (block.kind === 'space') {
      y += block.height;
      continue;
    }
    if (block.kind === 'rule') {
      y += block.before ?? 6;
      const x1 = margin.left + (block.x ?? 0);
      const x2 = x1 + (block.width ?? column);
      page().marks.push({ kind: 'line', x1, y1: y, x2, y2: y, width: block.double ? 0.8 : 0.6 });
      if (block.double) page().marks.push({ kind: 'line', x1, y1: y + 2, x2, y2: y + 2, width: 0.8 });
      y += block.after ?? 6;
      continue;
    }
    if (block.kind === 'form') {
      if (room() < block.height) turn();
      const top = y;
      page().marks.push(
        ...block.marks.map((mark) =>
          mark.kind === 'line'
            ? { ...mark, y1: mark.y1 + top, y2: mark.y2 + top }
            : { ...mark, y: mark.y + top }
        )
      );
      y += block.height;
      continue;
    }
    if (block.kind === 'caption') {
      const half = column / 2 - 14;
      const set = (rows: Run[][]): Line[] => rows.flatMap((row) => breakLines(row, 12, half));
      const [left, right] = [set(block.left), set(block.right)];
      const lines = Math.max(left.length, right.length, 1);
      const tall = lines * 14 + 10;
      if (room() < tall) turn();
      const middle = margin.left + column / 2;
      for (let i = 0; i < lines; i++) {
        const base = y + 12 + i * 14;
        if (left[i]) page().marks.push(...drawLine(left[i], margin.left, base, 12));
        if (right[i]) page().marks.push(...drawLine(right[i], middle + 14, base, 12));
        if (block.brackets)
          page().marks.push({ kind: 'text', x: middle, y: base, text: ')', font: 'r', size: 12, width: 4 });
      }
      if (!block.brackets) {
        page().marks.push({ kind: 'line', x1: middle, y1: y, x2: middle, y2: y + tall, width: 0.6 });
        page().marks.push({
          kind: 'line',
          x1: margin.left,
          y1: y + tall,
          x2: middle,
          y2: y + tall,
          width: 0.6
        });
      }
      y += tall + 8;
      continue;
    }

    const size = block.size ?? 12;
    const leading = block.leading ?? size * 1.2;
    const [first, rest] = block.indent ?? [0, 0];
    const wide = block.width ?? column;
    const x = margin.left + (block.x ?? 0);
    const lines = breakLines(block.runs, size, wide - first, wide - rest);
    y += y > margin.top ? (block.before ?? 0) : 0;
    // Headings do not stay alone at the foot of a page.
    const together = Math.min(lines.length, 2) + (block.keep && index < sheet.blocks.length - 1 ? 2 : 0);
    if (room() < together * leading) turn();
    for (const [i, line] of lines.entries()) {
      if (room() < leading - 0.01) turn();
      const inset = i ? rest : first;
      const base = y + leading - (leading - size) / 2 - size * 0.22;
      const start =
        block.align === 'center'
          ? x + (wide - line.width) / 2
          : block.align === 'right'
            ? x + wide - line.width
            : x + inset;
      if (!i && block.marker) {
        const mark = printable(block.marker);
        page().marks.push({
          kind: 'text',
          x: x + Math.max(0, first - 24),
          y: base,
          text: mark,
          font: 'r',
          size,
          width: textWidth(mark, 'r', size)
        });
      }
      page().marks.push(...drawLine(line, start, base, size));
      y += leading;
    }
    y += block.after ?? 0;
  }

  for (const [i, one] of pages.entries()) {
    if (sheet.pleading) one.marks.push(...ruled(height, width, margin));
    if (sheet.furniture) one.marks.push(...sheet.furniture(i + 1, pages.length, width, height));
  }
  return { title: sheet.title, width, height, pages };
}

/** 28 numbered lines, a double rule on the left and a single one on the right. */
function ruled(height: number, width: number, margin: { top: number; left: number; right: number }): Mark[] {
  const marks: Mark[] = Array.from({ length: 28 }, (_, i) => {
    const label = String(i + 1);
    const wide = textWidth(label, 'r', 12);
    return {
      kind: 'text',
      x: margin.left - 18 - wide,
      y: margin.top + 24 * i + 16,
      text: label,
      font: 'r',
      size: 12,
      width: wide
    };
  });
  for (const x of [margin.left - 9, margin.left - 6, width - margin.right + 7])
    marks.push({ kind: 'line', x1: x, y1: 0, x2: x, y2: height, width: 0.5 });
  return marks;
}
