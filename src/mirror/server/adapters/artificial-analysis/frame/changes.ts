import type { Lists } from '../lists';
import type { Format, makeNumbers } from '../numbers';
import type { Scale } from '../points';
import type { Fit } from './fit';
import type { Kit } from './kit';

/**
 * Charts follow what their owners write into them. A column gets as high as the number on it says, its bar moves to
 * where it belongs, the axis grows with it, and a copied bar becomes a model of its own.
 */
export function changes(
  { logoOf, slug, whenNew }: Kit,
  { fit, numberOf, setNumber }: Fit,
  lists: Lists,
  { write, numberIn }: ReturnType<typeof makeNumbers>
): void {
  const all = (root: ParentNode, selector: string): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>(selector)
  ];
  const textOf = (element: Element | null | undefined): string => element?.textContent?.trim() ?? '';

  /* Numbers. Each of these answers whether something was different. */

  /** Takes over the number that a label says now. */
  const follow = (column: HTMLElement, text: string): boolean => {
    const now = numberIn(text);
    if (now !== undefined) setNumber(column, 'value', now);
    return now !== undefined;
  };
  /** Whether a number is written like that. Right between two of them, it may have been rounded either way. */
  const isWritten = (text: string, value: number, format: Format): boolean =>
    [1, 1 - 1e-7, 1 + 1e-7].some((factor) => write[format](value * factor) === text);
  const sum = (columns: HTMLElement[]): number =>
    columns.reduce((total, column) => total + numberOf(column, 'value'), 0);

  const followBar = (bar: HTMLElement, { kind, format, partFormat = format }: DOMStringMap): boolean => {
    const isGrouped = kind === 'grouped';
    const parts = all(bar, isGrouped ? 'b' : 'i');
    const before = sum(parts);
    const changed = parts.filter(
      (part) =>
        !isWritten(textOf(part), numberOf(part, 'value'), partFormat as Format) && follow(part, textOf(part))
    );
    if (kind === 'share' || isGrouped) {
      if (!changed.length) return false;
      if (isGrouped) setNumber(bar, 'value', (numberOf(bar, 'value') * sum(parts)) / before);
      else {
        // Between the tasks a model solved and those it refused are the ones it failed.
        const [solved, failed, refused] = parts;
        const rest = 1 - numberOf(solved, 'value') - numberOf(refused, 'value');
        setNumber(failed, 'value', Math.max(0, rest));
        setNumber(bar, 'value', numberOf(solved, 'value'));
      }
      bar.dataset.value = write[format as Format](numberOf(bar, 'value'));
      return true;
    }
    const label = textOf(bar.querySelector('b > span'));
    if (label === bar.dataset.value || !follow(bar, label)) return changed.length > 0;
    bar.dataset.value = label;
    // The parts of the bar it was copied from say nothing about this one.
    const areTheirs = parts.length && !changed.length && !isWritten(label, sum(parts), format as Format);
    bar.toggleAttribute('data-sum', !!areTheirs);
    return true;
  };

  /** Points and ranks show no number that could be written over: here the words follow the place. */
  const say = (item: HTMLElement, name: string, value: number, format: Format): boolean => {
    if (isWritten(item.dataset[name] ?? '', value, format)) return false;
    item.dataset[name] = write[format](value);
    return true;
  };
  const followPoint = (point: HTMLElement, x: Scale, y: Scale): boolean =>
    [
      say(point, 'x', numberOf(point, 'x'), x.exact ?? x.format),
      say(point, 'value', numberOf(point, 'y'), y.exact ?? y.format)
    ].some(Boolean);
  const followRanks = (row: HTMLElement): boolean =>
    all(row, 'b')
      .map((dot) => say(dot, 'value', numberOf(dot, 'value'), 'whole'))
      .some(Boolean);

  /* Whose bar it is. */

  const nameOf = (item: Element): string => textOf(item.querySelector(':scope > :is(a, em, span)'));
  const linkOf = (item: Element): string =>
    (item.matches('a') ? item : item.querySelector('a'))?.getAttribute('href') ?? '';

  const COLORS = ['--color', '--ink', '--checkered', '--crosshatch', '--other', '--other-2', '--other-ink'];
  /** A bar with the logo of another lab has that lab's colour, unless it was given one. */
  const recolor = (item: HTMLElement, like: HTMLElement): void => {
    const logo = logoOf(item);
    const color = (one: HTMLElement): string => one.style.getPropertyValue('--color');
    if (logo === logoOf(like) || color(item) !== color(like)) return;
    const twin = all(document, '.aa-bar').find((bar) => bar !== item && logoOf(bar) === logo);
    for (const name of COLORS) {
      const value = twin?.style.getPropertyValue(name);
      if (value) item.style.setProperty(name, value);
      else item.style.removeProperty(name);
    }
    if (!twin) item.style.setProperty('--color', 'black');
  };

  /** Whether a bar is still about the model of that name, which has its lab and its size in it here and there. */
  const isAbout = (item: Element, name: string): boolean => {
    const [own, full] = [nameOf(item), name].map((text) => text.split(' (')[0]);
    return own.includes(full) || full.includes(own);
  };
  /** Gives a key of its own to every copy, and to a bar that is about another model now. */
  const tellApart = (chart: HTMLElement, items: HTMLElement[]): boolean => {
    const names = new Map(
      lists[chart.dataset.from as keyof Lists]?.models.map(([model, name]) => [model, name])
    );
    const known = new Map<string, HTMLElement>();
    const others = items.filter((item) => {
      const key = item.dataset.model!;
      const name = names.get(key);
      const isIts = name === undefined ? linkOf(item).endsWith(`/${key}`) : isAbout(item, name);
      if (known.has(key) || !isIts) return true;
      known.set(key, item);
      return false;
    });
    // Without a list to look it up in, the first of its kind is the one the others were made from.
    const copies = others.filter((item) => {
      const key = item.dataset.model!;
      if (names.has(key) || known.has(key)) return true;
      known.set(key, item);
      return false;
    });
    for (const item of copies) {
      const like = known.get(item.dataset.model!);
      const link = linkOf(item);
      const page = link.split(/[?#]/)[0].split('/').at(-1);
      let key = (like && link !== linkOf(like) && page) || slug(nameOf(item));
      while (known.has(key) || names.has(key)) key += '-new';
      item.dataset.model = key;
      delete item.dataset.note;
      known.set(key, item);
      if (like) recolor(item, like);
    }
    return copies.length > 0;
  };

  whenNew(() => {
    for (const chart of all(document, '.aa-bars')) {
      const bars = all(chart, '.aa-bar');
      const isNew = tellApart(chart, bars);
      const changed = bars.filter((bar) => followBar(bar, chart.dataset));
      for (const bar of changed) delete bar.dataset.note;
      const count = bars.filter((bar) => !bar.hidden).length;
      if (isNew || changed.length || count !== numberOf(chart, 'count')) fit(chart);
    }
    for (const chart of all(document, '.aa-points')) {
      const points = all(chart, '.aa-point');
      const isNew = tellApart(chart, points);
      const [x, y] = all(chart, '.aa-ticks').map(({ dataset }) => JSON.parse(dataset.scale!) as Scale);
      const changed = points.filter((point) => followPoint(point, x, y));
      if (isNew || changed.length) fit(chart);
    }
    for (const chart of all(document, '.aa-ranks')) {
      const rows = all(chart, '.aa-rank');
      const isNew = tellApart(chart, rows);
      const changed = rows.filter(followRanks);
      if (isNew || changed.length) fit(chart);
    }
  });
}
