import type { Day } from '../time';

export interface Placed<T> {
  item: T;
  /** 0..1 from the left of the day's column. */
  left: number;
  width: number;
  /** Which column of its group it is in, so that later ones lie on top. */
  column: number;
}

interface Span {
  start: number;
  end: number;
}

/**
 * Events of one day next to each other: whatever overlaps shares the width, and an event with free room to its right
 * uses it. `least` is how long the shortest event is drawn, so that short ones do not cover each other either.
 */
export function sideBySide<T extends Span>(items: T[], least = 0): Placed<T>[] {
  const end = (item: T): number => Math.max(item.end, item.start + least);
  const sorted = [...items].sort((a, b) => a.start - b.start || end(b) - end(a));
  const placed: Placed<T>[] = [];
  let group: Placed<T>[] = [];
  let groupEnd = -Infinity;
  const close = (): void => {
    const columns = Math.max(0, ...group.map(({ column }) => column)) + 1;
    for (const entry of group) {
      let span = 1;
      const free = (column: number): boolean =>
        !group.some(
          (other) =>
            other.column === column &&
            other.item.start < end(entry.item) &&
            end(other.item) > entry.item.start
        );
      while (entry.column + span < columns && free(entry.column + span)) span++;
      entry.left = entry.column / columns;
      entry.width = span / columns;
    }
    placed.push(...group);
    group = [];
  };
  for (const item of sorted) {
    if (item.start >= groupEnd) {
      close();
      groupEnd = -Infinity;
    }
    let column = 0;
    while (group.some((other) => other.column === column && end(other.item) > item.start)) column++;
    group.push({ item, column, left: 0, width: 1 });
    groupEnd = Math.max(groupEnd, end(item));
  }
  close();
  return placed;
}

export interface Bar<T> {
  item: T;
  /** Row below the date. */
  row: number;
  /** First column (0..days-1) and how many it covers. */
  from: number;
  span: number;
  /** Goes on before or after these days. */
  before: boolean;
  after: boolean;
}

/** Events as bars in a row of days (a week in the month view, the all-day part of the week view). */
export function asBars<T extends { day: Day; lastDay: Day }>(items: T[], days: Day[]): Bar<T>[] {
  const first = days[0];
  const last = days[days.length - 1];
  const rows: number[][] = [];
  return items
    .filter(({ day, lastDay }) => lastDay >= first && day <= last)
    .map((item) => {
      const from = Math.max(0, days.indexOf(item.day));
      const to = item.lastDay > last ? days.length - 1 : days.indexOf(item.lastDay);
      let row = 0;
      const taken = (r: number): boolean =>
        rows[r]?.some((column) => column >= from && column <= to) ?? false;
      while (taken(row)) row++;
      rows[row] ??= [];
      for (let column = from; column <= to; column++) rows[row].push(column);
      return {
        item,
        row,
        from,
        span: to - from + 1,
        before: item.day < first,
        after: item.lastDay > last
      };
    });
}
