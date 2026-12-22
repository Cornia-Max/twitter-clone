import type { makeNumbers } from '../numbers';
import type { Kit } from './kit';

/** The columns a table is sorted by, the most important one first. */
export type Order = { column: string; falls: boolean }[];
export type Sorting = ReturnType<typeof makeSorting>;

export function makeSorting({ icon }: Kit) {
  const words = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

  /** What a press on a heading makes of an order: falling, then rising, then without this column. */
  const press = (order: Order, column: string, isMore: boolean): Order => {
    const before = order.find((one) => one.column === column);
    if (!before) return [...(isMore ? order : []), { column, falls: true }];
    if (!before.falls) return order.filter((one) => one !== before);
    return order.map((one) => (one === before ? { column, falls: false } : one));
  };

  /** What has no value comes last, or counts as less than anything else where that `isLow`. */
  const compare = (
    a: number | string | undefined,
    b: number | string | undefined,
    falls: boolean,
    isLow = false
  ): number => {
    if (a === undefined || b === undefined)
      return a === b ? 0 : (a === undefined ? 1 : -1) * (isLow && !falls ? -1 : 1);
    const way = typeof a === 'number' && typeof b === 'number' ? a - b : words.compare(String(a), String(b));
    return falls ? -way : way;
  };

  /** Shows in a heading how its column is sorted. */
  const show = (head: Element, order: Order, column: string): void => {
    const falls = order.find((one) => one.column === column)?.falls;
    const [name, state] =
      falls === undefined
        ? (['arrow-up-down', 'none'] as const)
        : falls
          ? (['arrow-down', 'descending'] as const)
          : (['arrow-up', 'ascending'] as const);
    if (head.ariaSort === state) return;
    head.ariaSort = state;
    head.querySelector('button > svg')!.outerHTML = icon(
      name,
      `lucide-${name} flex-none h-4 w-4 text-muted-foreground ${falls === undefined ? 'opacity-50' : 'opacity-100'}`
    );
  };
  return { press, compare, show };
}

/** Sorts tables by what stands in their cells. The big table of all models does that itself. */
export function sortable(
  { on, whenChanges }: Kit,
  { press, compare, show }: Sorting,
  { numberIn }: ReturnType<typeof makeNumbers>
): void {
  const HEADS = 'thead th:has(> button > .lucide-arrow-up-down, > button > .lucide-arrow-down)';
  interface Table {
    heads: HTMLTableCellElement[];
    /** As the page had them. */
    rows: HTMLTableRowElement[];
    first: Order;
    order: Order;
  }
  let sorted = new Map<HTMLTableElement, Table>();

  const read = (table: HTMLTableElement): Table => {
    const heads = [...table.querySelectorAll<HTMLTableCellElement>(HEADS)];
    const falling = heads.filter((head) => head.querySelector('.lucide-arrow-down'));
    const first = falling.map(({ cellIndex }) => ({ column: String(cellIndex), falls: true }));
    return { heads, rows: [...table.tBodies[0].rows], first, order: first };
  };
  const valueOf = (row: HTMLTableRowElement, column: string): number | string | undefined => {
    const text = row.cells[Number(column)]?.textContent?.trim() ?? '';
    return /^[-–—]*$/.test(text) ? undefined : /^[-−$<]*[\d.]/.test(text) ? numberIn(text) : text;
  };
  const lay = (table: HTMLTableElement, rows: HTMLTableRowElement[], order: Order): void => {
    table.tBodies[0].append(...rows);
    for (const head of sorted.get(table)!.heads) show(head, order, String(head.cellIndex));
  };

  on('click', `${HEADS} > button, th[aria-sort] > button`, (button, { shiftKey }) => {
    const table = button.closest('table')!;
    if (table.closest('[data-aa-board]')) return;
    const state = sorted.get(table) ?? read(table);
    sorted.set(table, state);
    state.order = press(state.order, String(button.closest('th')!.cellIndex), shiftKey);
    const rows = [...state.rows].sort((a, b) => {
      for (const { column, falls } of state.order) {
        const way = compare(valueOf(a, column), valueOf(b, column), falls);
        if (way) return way;
      }
      return 0;
    });
    lay(table, rows, state.order);
  });
  whenChanges(() => {
    for (const [table, { rows, first }] of sorted) lay(table, rows, first);
    sorted = new Map();
  });
}
