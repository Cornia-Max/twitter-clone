import type { Terminal } from '@xterm/xterm';

export interface FindOptions {
  backwards?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
}
export interface FindResult {
  /** 1-based number of the selected match, 0 when there is none. */
  index: number;
  total: number;
}
interface Hit {
  row: number;
  column: number;
  length: number;
}

const NONE: FindResult = { index: 0, total: 0 };
const LIMIT = 1000;

function pattern(query: string, options: FindOptions): RegExp | null {
  const source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    return new RegExp(options.wholeWord ? `\\b(?:${source})\\b` : source, options.caseSensitive ? 'g' : 'gi');
  } catch {
    return null;
  }
}

/** Selects the next match after (or before) the current selection, wrapping around, and scrolls to it. */
export function findInTerminal(term: Terminal, query: string, options: FindOptions = {}): FindResult {
  const wanted = query ? pattern(query, options) : null;
  if (!wanted) {
    term.clearSelection();
    return NONE;
  }
  const buffer = term.buffer.active;
  const hits: Hit[] = [];
  for (let row = 0; row < buffer.length && hits.length < LIMIT; row++) {
    if (buffer.getLine(row)?.isWrapped) continue;
    let text = '';
    for (let y = row; y < buffer.length && (y === row || buffer.getLine(y)?.isWrapped); y++)
      text += buffer.getLine(y)?.translateToString(false).padEnd(term.cols) ?? '';
    for (const match of text.matchAll(wanted)) {
      if (!match[0].length) break;
      hits.push({
        row: row + Math.floor(match.index / term.cols),
        column: match.index % term.cols,
        length: match[0].length
      });
    }
  }
  if (!hits.length) {
    term.clearSelection();
    return NONE;
  }
  const at = term.getSelectionPosition()?.start;
  const place = (row: number, column: number): number => row * term.cols + column;
  const here = at ? place(at.y, at.x) : place(buffer.baseY + buffer.cursorY, buffer.cursorX);
  let index = options.backwards
    ? hits.findLastIndex((hit) => place(hit.row, hit.column) < here)
    : hits.findIndex((hit) => place(hit.row, hit.column) > here);
  if (index < 0) index = options.backwards ? hits.length - 1 : 0;
  const hit = hits[index];
  term.select(hit.column, hit.row, hit.length);
  term.scrollToLine(Math.max(0, hit.row - Math.floor(term.rows / 2)));
  return { index: index + 1, total: hits.length };
}
