import type { IBufferLine, Terminal } from '@xterm/xterm';

const URL_PATTERN = /\b(?:https?|ftp|ws):\/\/[^\s"'<>`{}|\\^\u0000-\u001f]+/gi;

/** Addresses in a text, without the punctuation of the sentence around them. */
export function findUrls(text: string): { url: string; index: number }[] {
  return [...text.matchAll(URL_PATTERN)].flatMap((match) => {
    let [url] = match;
    for (;;) {
      const end = url.at(-1) ?? '';
      const unopened =
        (end === ')' && url.split('(').length < url.split(')').length) ||
        (end === ']' && url.split('[').length < url.split(']').length);
      if (!unopened && !/[.,;:!?*]/.test(end)) break;
      url = url.slice(0, -1);
    }
    return /:\/\/[^/]/.test(url) ? [{ url, index: match.index }] : [];
  });
}

export interface TerminalLink {
  url: string;
  /** Rows of the buffer, columns from 0, end exclusive. */
  start: { x: number; y: number };
  end: { x: number; y: number };
}

/** The row as text plus the column of every character, for lines with wide characters. */
function readRow(line: IBufferLine, cols: number): { text: string; columns: number[] } {
  let text = '';
  const columns: number[] = [];
  for (let x = 0; x < cols; x++) {
    const cell = line.getCell(x);
    if (!cell || cell.getWidth() === 0) continue;
    const chars = cell.getChars() || ' ';
    for (let i = 0; i < chars.length; i++) columns.push(x);
    text += chars;
  }
  return { text, columns };
}

/** Links on a row of the buffer, including those that started above or go on below because the line wrapped. */
export function linksAt(term: Terminal, row: number): TerminalLink[] {
  const buffer = term.buffer.active;
  let first = row;
  while (first > 0 && row - first < 20 && buffer.getLine(first)?.isWrapped) first--;
  let text = '';
  const cells: { x: number; y: number }[] = [];
  for (let y = first; y < first + 40; y++) {
    const line = buffer.getLine(y);
    if (!line || (y > first && !line.isWrapped)) break;
    const read = readRow(line, term.cols);
    text += read.text;
    for (const x of read.columns) cells.push({ x, y });
  }
  return findUrls(text)
    .map(({ url, index }) => {
      const last = cells[index + url.length - 1];
      return { url, start: cells[index], end: { x: last.x + 1, y: last.y } };
    })
    .filter((link) => link.start.y <= row && link.end.y >= row);
}
