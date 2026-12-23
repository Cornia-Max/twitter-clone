import { newCell, newCellId } from './nbformat';
import type { Cell } from './nbformat';

/** Changes to a list of cells. All of them leave the list they get alone. */

export const insertAt = (cells: Cell[], at: number, added: Cell[]): Cell[] => [
  ...cells.slice(0, at),
  ...added,
  ...cells.slice(at)
];

export function moveCells(cells: Cell[], ids: string[], by: -1 | 1): Cell[] {
  const chosen = cells.filter(({ id }) => ids.includes(id));
  if (!chosen.length) return cells;
  const first = cells.indexOf(chosen[0]);
  const last = cells.indexOf(chosen[chosen.length - 1]);
  const at = by < 0 ? first - 1 : last + 1;
  if (at < 0 || at >= cells.length) return cells;
  const anchor = cells[at];
  const rest = cells.filter((cell) => !chosen.includes(cell));
  return insertAt(rest, rest.indexOf(anchor) + (by < 0 ? 0 : 1), chosen);
}

export function mergeCells(cells: Cell[], ids: string[]): Cell[] {
  const chosen = cells.filter(({ id }) => ids.includes(id));
  if (chosen.length < 2) return cells;
  const [first] = chosen;
  const merged: Cell = {
    ...first,
    source: chosen.map((cell) => cell.source).join(first.type === 'code' ? '\n' : '\n\n'),
    outputs: chosen.flatMap((cell) => cell.outputs)
  };
  return cells.flatMap((cell) => (cell === first ? merged : chosen.includes(cell) ? [] : cell));
}

export function splitCell(cells: Cell[], id: string, at: number): Cell[] {
  return cells.flatMap((cell) => {
    if (cell.id !== id) return cell;
    const [head, tail] = [cell.source.slice(0, at), cell.source.slice(at)];
    return [
      { ...cell, source: head.replace(/\n$/, '') },
      { ...newCell(cell.type, tail.replace(/^\n/, '')), metadata: { ...cell.metadata } }
    ];
  });
}

export const convertCell = (cell: Cell, type: 'code' | 'markdown'): Cell =>
  cell.type === type ? cell : { ...cell, type, outputs: [], count: null };

export const copyCells = (cells: Cell[]): Cell[] => cells.map((cell) => ({ ...cell, id: newCellId() }));

/* ---------------------------------------------------- sections ---------------------------------------------------- */

export interface Heading {
  cellId: string;
  level: number;
  text: string;
}

/** Headings of the text cells, outside of code fences. */
export function headingsOf(cells: Cell[]): Heading[] {
  return cells.flatMap((cell) => {
    if (cell.type !== 'markdown') return [];
    let fenced = false;
    return cell.source.split('\n').flatMap((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      const match = fenced
        ? null
        : (/^(#{1,6})\s+(.+?)\s*#*$/.exec(line) ?? /^\s*<h([1-6])[^>]*>(.*?)<\/h\d>/i.exec(line));
      if (!match) return [];
      const level = match[1].startsWith('#') ? match[1].length : Number(match[1]);
      const text = match[2]
        .replace(/<[^>]+>/g, '')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_`]/g, '')
        .trim();
      return text ? { cellId: cell.id, level, text } : [];
    });
  });
}

/** The level of the first heading, when the cell starts a section. */
export const sectionLevel = (cell: Cell): number | null =>
  /^\s*#{1,6}\s/.test(cell.source) ? (headingsOf([cell])[0]?.level ?? null) : null;

/** Cells below a heading, up to the next heading of the same or a higher level. */
export function sectionCells(cells: Cell[], id: string): Cell[] {
  const at = cells.findIndex((cell) => cell.id === id);
  const level = at < 0 ? null : sectionLevel(cells[at]);
  if (level === null) return [];
  const below = cells.slice(at + 1);
  const end = below.findIndex((cell) => (sectionLevel(cell) ?? 9) <= level);
  return end < 0 ? below : below.slice(0, end);
}

export interface Match {
  cellId: string;
  from: number;
  to: number;
}
export function findMatches(
  cells: Cell[],
  query: string,
  options: { regex?: boolean; matchCase?: boolean }
): Match[] {
  if (!query) return [];
  let pattern: RegExp;
  try {
    pattern = new RegExp(
      options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      options.matchCase ? 'g' : 'gi'
    );
  } catch {
    return [];
  }
  return cells.flatMap((cell) =>
    [...cell.source.matchAll(pattern)]
      .filter((match) => match[0])
      .map((match) => ({ cellId: cell.id, from: match.index, to: match.index + match[0].length }))
  );
}

/** A cell that is new, gone, or has another text. */
export interface CellChange {
  before?: Cell;
  after?: Cell;
}
/** In the order of the later version; what is gone stands where it was. */
export function compareCells(before: readonly Cell[], after: readonly Cell[]): CellChange[] {
  const old = new Map(before.map((cell) => [cell.id, cell]));
  const kept = new Set(after.map(({ id }) => id));
  const out: CellChange[] = [];
  let read = 0;
  const gone = (until: number): void => {
    for (; read < until; read++) if (!kept.has(before[read].id)) out.push({ before: before[read] });
  };
  for (const cell of after) {
    const was = old.get(cell.id);
    if (was) gone(before.indexOf(was));
    if (was?.source !== cell.source || was.type !== cell.type) out.push({ before: was, after: cell });
  }
  gone(before.length);
  return out;
}
