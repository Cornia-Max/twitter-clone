import type { Column, Leaderboard } from '../leaderboard';
import type { makeNumbers } from '../numbers';
import type { Kit } from './kit';
import type { Order, Sorting } from './sorting';

export type Board = ReturnType<typeof makeBoard>;

/**
 * The big table of all models: which rows and columns there are, and in which order. A model has one row, with the
 * numbers of its best effort level among those looked for; unfolded, all of these levels have rows below it.
 */
export function makeBoard(
  { escape, icon, logoOf, slug, has, whenNew, whenChanges }: Kit,
  { compare, show }: Sorting,
  { write, numberIn }: ReturnType<typeof makeNumbers>,
  { groups, filters, levels: delivered }: Leaderboard
) {
  const columns = groups.flat();
  interface Level {
    name: string;
    /** Its option in every filter. */
    places: number[];
    parameters?: number;
    /** For every column: its number, and what the page shows when that is something else. */
    values: (number | undefined)[];
    texts: (string | undefined)[];
    /** Its place in the data, where nothing else decides. */
    place: number;
    /** Of an unfolded model. */
    row?: HTMLTableRowElement;
  }
  interface Model {
    key: string;
    name: string;
    lab: string;
    levels: Level[];
    row: HTMLTableRowElement;
  }

  /** How the page arrives. */
  const start = () => ({
    order: [{ column: columns[0].id, falls: true }] as Order,
    typed: '',
    /** The options chosen in every filter. */
    chosen: filters.map(() => new Set<number>()),
    /** Billions of parameters, instead of the options for the size. */
    range: undefined as [number, number] | undefined,
    /** Columns beside the main ones, and models that are unfolded. */
    added: new Set<string>(),
    open: new Set<string>()
  });
  let now = start();
  let models: Model[] = [];

  const table = (): HTMLTableElement => document.querySelector<HTMLTableElement>('[data-aa-board] table')!;
  const cellIn = (row: Element, column: string): HTMLTableCellElement | null =>
    row.querySelector<HTMLTableCellElement>(`:scope > [data-column="${column}"]`);
  const isThere = ({ id, isMain }: Column): boolean => !!isMain || now.added.has(id);
  const textOf = (level: Level, i: number): string => {
    const value = level.values[i];
    const { names, format } = columns[i];
    return level.texts[i] ?? (value === undefined ? '--' : (names?.[value] ?? write[format](value)));
  };
  const partOf = (row: Element, part: 'name' | 'level'): HTMLElement | null =>
    row.querySelector<HTMLElement>(`[data-part=${part}]`);
  const leadOf = (levels: Level[]): Level =>
    levels.reduce((a, b) => ((b.values[0] ?? -Infinity) > (a.values[0] ?? -Infinity) ? b : a));

  const LEVELS = [...new Set(delivered.map(([, name]) => name))].sort((a, b) => b.length - a.length);
  /** Name and level of a new row may have been written in one go, over whichever of the two was longer. */
  const split = (row: Element): void => {
    const [name, level] = [partOf(row, 'name'), partOf(row, 'level')];
    const only = name && level ? undefined : (name ?? level);
    if (!only) return;
    const text = only.textContent!.trim();
    const end = LEVELS.find((known) => known && text.endsWith(` ${known}`)) ?? '';
    const start = text.slice(0, text.length - end.length).trim();
    only.outerHTML = `<span data-part="name">${escape(start)}</span>${end && ` <span data-part="level" class="font-normal text-neutral-500">${escape(end)}</span>`}`;
  };
  /** A new row with the logo of another lab has that lab's colour, unless it was given one. */
  const recolor = (row: HTMLTableRowElement, rows: HTMLTableRowElement[]): void => {
    const stripeOf = (one: HTMLTableRowElement): CSSStyleDeclaration =>
      (one.cells[0].firstElementChild as HTMLElement).style;
    const like = rows.find((one) => one !== row && one.dataset.model === row.dataset.model);
    if (!like || logoOf(like) === logoOf(row)) return;
    if (stripeOf(like).borderLeftColor !== stripeOf(row).borderLeftColor) return;
    const twin = rows.find((one) => one !== row && logoOf(one) === logoOf(row));
    stripeOf(row).borderLeftColor = twin ? stripeOf(twin).borderLeftColor : 'black';
  };

  /** Reads the rows as the page has them now. What its owners have changed there counts more than the data. */
  const read = (): void => {
    const known = new Map<string, Level[]>();
    delivered.forEach(([model, name, places, parameters, values], place) => {
      const level: Level = {
        name,
        places,
        parameters: parameters ?? undefined,
        values: values.split('|').map((value) => (value ? Number(value) : undefined)),
        texts: [],
        place
      };
      known.set(model, [...(known.get(model) ?? []), level]);
    });
    const seen = new Set<string>();
    models = [...table().tBodies[0].rows].map((row, i, rows) => {
      const link = cellIn(row, 'links')?.querySelector('a')?.getAttribute('href') ?? '';
      const model = /\/models\/([^/?#]+)/.exec(link)?.[1] ?? '';
      const isOwn = row.hasAttribute('data-mw') || !known.has(model) || seen.has(model);
      if (isOwn) {
        split(row);
        recolor(row, rows);
      } else seen.add(model);
      const levels = isOwn ? [{ name: '', places: [], values: [], texts: [], place: -1 }] : known.get(model)!;
      const lead: Level = leadOf(levels);
      lead.name = partOf(row, 'level')?.textContent ?? '';
      columns.forEach(({ id, isMain }, at) => {
        const text = isMain ? cellIn(row, id)?.textContent?.trim() : undefined;
        if (text === undefined || text === textOf(lead, at)) return;
        lead.texts[at] = text;
        lead.values[at] = numberIn(text);
      });
      const name = partOf(row, 'name')?.textContent ?? '';
      row.dataset.model = model || slug(name);
      return {
        key: isOwn ? `${model} ${i}` : model,
        name,
        lab: row.querySelector('img')?.alt ?? '',
        levels,
        row
      };
    });
  };

  /* Drawing. */

  const LINE = '1px solid hsl(var(--neutral-200))';
  /** Every cell a row ever had, and what it was filled with last. */
  const cellsOf = new WeakMap<Element, { cells: Map<string, HTMLTableCellElement>; look: string }>();
  const sizeOf = (cell: HTMLElement, { width }: Column, isLast: boolean): void => {
    cell.style.minWidth = `${width}px`;
    cell.style.borderRight = isLast ? LINE : '';
  };

  /** The columns there are, each with its place in the data and whether it is the last one of its group. */
  const shownColumns = (): { column: Column; at: number; isLast: boolean }[] =>
    groups.flatMap((group) => {
      const there = group.filter(isThere);
      return there.map((column) => ({
        column,
        at: columns.indexOf(column),
        isLast: column === there.at(-1)
      }));
    });
  let shown = shownColumns();
  let look = 0;

  /** Puts the numbers of a level into a row. `unfolded` says how many rows below belong to it. */
  const fill = (row: HTMLTableRowElement, level: Level, unfolded: number, isBelow = false): void => {
    const kept = cellsOf.get(row) ?? {
      cells: new Map([...row.cells].map((cell) => [cell.dataset.column!, cell])),
      look: ''
    };
    cellsOf.set(row, kept);
    const wanted = `${look} ${level.place} ${unfolded}`;
    if (kept.look === wanted) return;
    kept.look = wanted;
    const { cells } = kept;
    const pattern = cells.get(columns[0].id)!;
    const cellOf = (column: Column): HTMLTableCellElement => {
      const known = cells.get(column.id);
      if (known) return known;
      const made = pattern.cloneNode(true) as HTMLTableCellElement;
      made.dataset.column = column.id;
      cells.set(column.id, made);
      return made;
    };
    const filled = shown.flatMap(({ column, at, isLast }) => {
      // What is the same for all levels stands beside them only once.
      if (isBelow && column.isShared) return [];
      const cell = cellOf(column);
      const text = unfolded && !column.isShared ? '' : textOf(level, at);
      if (cell.firstElementChild!.textContent !== text) cell.firstElementChild!.textContent = text;
      cell.rowSpan = column.isShared ? 1 + unfolded : 1;
      sizeOf(cell, column, isLast);
      return [cell];
    });
    const links = isBelow ? undefined : cells.get('links');
    if (links) links.rowSpan = 1 + unfolded;
    const wantedCells = [cells.get('model')!, ...filled, ...(links ? [links] : [])];
    if (wantedCells.length !== row.cells.length || wantedCells.some((cell, i) => cell !== row.cells[i]))
      row.replaceChildren(...wantedCells);
  };

  const nameRow = ({ row }: Model, level: Level, count: number, isOpen: boolean): void => {
    const button = row.cells[0].querySelector('button');
    const name = partOf(row, 'level');
    if (button) {
      button.ariaExpanded = String(isOpen);
      button.inert = count < 2;
      const arrow = button.querySelector('svg')!;
      arrow.classList.toggle('rotate-180', isOpen);
      arrow.toggleAttribute('hidden', count < 2);
    }
    if (!name) return;
    name.hidden = isOpen;
    if (name.textContent !== level.name) name.textContent = level.name;
  };

  /** The row of one level below its unfolded model. */
  const rowBelow = (model: Model, level: Level): HTMLTableRowElement => {
    if (level.row) return level.row;
    const row = model.row.cloneNode(false) as HTMLTableRowElement;
    row.classList.add('animate-in', 'fade-in-0', 'duration-150', 'ease-out');
    for (const column of ['model', columns[0].id]) {
      const cell = cellIn(model.row, column)!.cloneNode(false) as HTMLTableCellElement;
      cell.classList.remove('border-t');
      cell.innerHTML =
        column === 'model'
          ? `<div class="border-l-4 border-transparent pl-2 text-xs text-neutral-500">${escape(level.name || model.name)}</div>`
          : '<div class="text-center"></div>';
      row.append(cell);
    }
    return (level.row = row);
  };

  const drawHead = (): void => {
    const [above, below] = table().tHead!.rows;
    const heads = new Map([...below.cells].map((head) => [head.dataset.column!, head]));
    const headOf = (column: Column): HTMLTableCellElement => {
      const known = heads.get(column.id);
      if (known) return known;
      const made = heads.get('cost-per-task')!.cloneNode(true) as HTMLTableCellElement;
      made.dataset.column = column.id;
      const [title, more] = made.querySelectorAll('button > span > span');
      title.textContent = column.title;
      if (column.more) more.textContent = column.more;
      else more.remove();
      return made;
    };
    const filled = shown.map(({ column, isLast }) => {
      const head = headOf(column);
      sizeOf(head, column, isLast);
      return head;
    });
    below.replaceChildren(heads.get('model')!, ...filled, heads.get('links')!);
    for (const head of [heads.get('model')!, ...filled]) show(head, now.order, head.dataset.column!);
    groups.forEach((group, i) => {
      const head = above.cells[i + 1];
      const count = group.filter(isThere).length;
      const isFull = count === group.length;
      head.colSpan = count;
      head.querySelector('button')!.ariaExpanded = String(isFull);
      head.querySelector('svg')!.outerHTML = icon(
        isFull ? 'arrow-left-from-line' : 'arrow-right-from-line',
        `flex-none h-4 w-4 text-muted-foreground ${isFull ? 'opacity-100' : 'opacity-50'}`
      );
    });
  };

  const passes = (model: Model, { name, places, parameters }: Level): boolean =>
    has(`${model.name} ${name} ${model.lab}`, now.typed) &&
    now.chosen.every((options, i) => !options.size || options.has(places[i])) &&
    (!now.range || (parameters !== undefined && parameters >= now.range[0] && parameters <= now.range[1]));

  const inOrder = (model: Model, a: Level, other: Model, b: Level): number => {
    for (const { column, falls } of now.order) {
      const at = columns.findIndex(({ id }) => id === column);
      const way =
        at < 0
          ? compare(model.name, other.name, falls)
          : compare(a.values[at], b.values[at], falls, columns[at].isLow);
      if (way) return way;
    }
    return 0;
  };

  const drawRows = (): void => {
    const found = models.flatMap((model) => {
      const levels = model.levels.filter((level) => passes(model, level));
      return levels.length ? [{ model, levels, lead: leadOf(levels) }] : [];
    });
    found.sort((a, b) => inOrder(a.model, a.lead, b.model, b.lead) || a.levels[0].place - b.levels[0].place);
    const rows = found.flatMap(({ model, levels, lead }) => {
      const isOpen = levels.length > 1 && now.open.has(model.key);
      nameRow(model, lead, levels.length, isOpen);
      fill(model.row, lead, isOpen ? levels.length : 0);
      if (!isOpen) return [model.row];
      const below = [...levels]
        .sort((a, b) => inOrder(model, a, model, b))
        .map((level) => {
          const row = rowBelow(model, level);
          fill(row, level, 0, true);
          return row;
        });
      return [model.row, ...below];
    });
    const body = table().tBodies[0];
    if (!rows.length) {
      body.innerHTML = `<tr class="border-b"><td colspan="${shown.length + 2}" class="h-24 p-2 text-center align-middle">No results.</td></tr>`;
    } else if (rows.length !== body.rows.length || rows.some((row, i) => row !== body.rows[i])) {
      body.replaceChildren(...rows);
    }
  };

  const drawn = new Set<() => void>();
  /** Shows the table as it is wanted now. */
  const draw = (): void => {
    const wanted = shownColumns();
    if (wanted.length !== shown.length || wanted.some(({ column }, i) => column !== shown[i].column)) look++;
    shown = wanted;
    drawHead();
    drawRows();
    for (const act of drawn) act();
  };
  whenChanges(() => {
    const before = now;
    now = start();
    draw();
    now = before;
  });
  whenNew(() => {
    look++;
    read();
    draw();
  });

  return {
    /** What is looked for, and how: changed by whoever then calls `draw`. */
    state: () => now,
    isFull: () => columns.every(isThere),
    draw,
    whenDrawn: (act: () => void) => drawn.add(act)
  };
}
