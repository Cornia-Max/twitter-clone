import type { List, Lists } from '../lists';
import type { Format, makeNumbers } from '../numbers';
import type { Fit } from './fit';
import type { Kit } from './kit';

/** What a chart says about the model under the mouse, and which ones its legend brings out. */
export function charts(
  { escape, on, layer, tip }: Kit,
  { isOf, numberOf }: Fit,
  lists: Lists,
  { write }: ReturnType<typeof makeNumbers>
): void {
  const MORE = 'Click for more info';
  const chartOf = (item: Element): HTMLElement =>
    item.closest<HTMLElement>('.aa-bars, .aa-points, .aa-ranks')!;
  const cardOf = (item: Element): Element | null => item.closest('[id$="-chart"]');

  /** The full name of a model and its lab. A model the page did not come with has only what stands beside its bar. */
  const known = (item: HTMLElement): { name: string; lab: string } => {
    const list = (lists as Record<string, List>)[chartOf(item).dataset.from ?? ''];
    const own = item.querySelector(':scope > :is(a, em, span)')?.textContent ?? '';
    const found = list?.models.find(([model]) => model === item.dataset.model);
    const logos = [...item.querySelectorAll('img')].map(({ src }) => src);
    const lab = found
      ? list.labs[found[2]]
      : list?.labs.find(([, logo]) => logos.some((src) => src.endsWith(logo)));
    return { name: found?.[1] ?? own, lab: item.dataset.lab ?? lab?.[0] ?? '' };
  };

  const dot = (color: string): string =>
    `<span class="h-2 w-2 shrink-0 rounded-full" style="background:${escape(color)}"></span>`;
  const colorOf = (item: Element): string => getComputedStyle(item).getPropertyValue('--color');
  /** Of a part that is only tinted. */
  const TINTS: Record<string, string> = { pale: '5%, transparent', hatched: '15%, white' };
  const tintOf = (part: HTMLElement): string => {
    const tint = TINTS[part.dataset.look ?? ''];
    return tint ? `color-mix(in srgb, ${colorOf(part)} ${tint})` : colorOf(part);
  };

  /** Says of a model that exists only in this world that it does. */
  const signOf = ({ dataset }: HTMLElement): string =>
    dataset.aaSim
      ? `<div class="mt-0.5 text-[10px] leading-tight text-neutral-500" style="max-width:190px">${escape(dataset.aaSim)}</div>`
      : '';

  const overBar = (bar: HTMLElement): string => {
    const { kind, format, exact = format, names = '', tip: words, labs } = chartOf(bar).dataset;
    const { name, lab } = known(bar);
    /** The number of the bar or of one of its parts. Those at the top of a page have only their labels. */
    const told = (one: HTMLElement): string =>
      exact ? write[exact as Format](numberOf(one, 'value')) : bar.dataset.value!;
    const logos = [...bar.querySelectorAll('img')].map(
      ({ src }) => `<img src="${escape(src)}" alt="" class="h-3 w-3 object-contain">`
    );
    const title = `<div class="flex items-center gap-1">${logos.join('')}<span class="text-[10px]">${escape(name)}</span></div>`;
    const more = bar.querySelector('a[href]') ? MORE : '';
    if (kind === 'plain') {
      const note = bar.dataset.note ?? (labs === undefined ? '' : lab);
      const about = note && `<div class="text-[10px] text-neutral-500">${escape(note)}</div>`;
      const [before, value, after = ''] = (words ?? '{value}')
        .replace(/\{\w+\}/, () => told(bar))
        .split(/<\/?strong>/);
      const strong = value ? `<span class="font-semibold">${escape(value)}</span>` : '';
      return `<div class="flex flex-col gap-0.5 rounded border bg-background px-2 py-1 shadow" style="border-color:color-mix(in srgb,${escape(colorOf(bar.firstElementChild!))} 50%,transparent)">${title}${about}<span class="text-xs">${escape(before)}${strong}${escape(after)}</span>${signOf(bar)}<span class="mt-0.5 text-[10px] text-neutral-400">${more}</span></div>`;
    }
    const parts = [...bar.querySelectorAll<HTMLElement>(kind === 'grouped' ? 'b' : 'i')].map((part, i) => {
      const isKnown = !bar.hasAttribute('data-sum') && (kind === 'share' || part.textContent);
      if (!isKnown) return '';
      return `<div class="flex items-center justify-between gap-2"><div class="flex items-center gap-1">${dot(tintOf(part))}<span>${escape(names.split('|')[i])}</span></div><span class="font-medium">${escape(told(part))}</span></div>`;
    });
    const total = kind === 'stacked' ? `<div class="mt-0.5 font-semibold">${escape(told(bar))}</div>` : '';
    return `<div class="min-w-[160px] rounded border bg-background px-2 py-1 text-xs shadow">${title}${total}<div class="mt-1 flex flex-col text-[10px]">${(kind === 'grouped' ? parts : parts.reverse()).join('')}</div>${signOf(bar)}<div class="mt-1 text-[10px] text-neutral-400">${more}</div></div>`;
  };

  const PLAIN = 'max-w-[320px] rounded-md border border-neutral-200 bg-white p-2 text-xs shadow-sm';
  const overPoint = (point: HTMLElement): string => {
    const line = (axis: string, value: string): string =>
      `<div class="flex items-start justify-between gap-3"><span class="leading-tight text-neutral-700" style="text-wrap:balance">${escape(chartOf(point).querySelector(`p[data-axis=${axis}]`)!.textContent)}</span><span class="shrink-0 whitespace-nowrap font-medium leading-tight text-neutral-900">${escape(value)}</span></div>`;
    return `<div class="${PLAIN}"><div class="mb-1 flex items-center gap-1.5 font-medium text-neutral-700">${dot(colorOf(point))}<span style="text-wrap:balance">${escape(point.lastElementChild!.textContent)}</span></div><div class="flex flex-col gap-1">${line('x', point.dataset.x!)}${line('y', point.dataset.value!)}</div>${signOf(point)}<div class="mt-1 text-[10px] text-neutral-400">${point.hasAttribute('href') ? MORE : ''}</div></div>`;
  };

  const overRank = (row: HTMLElement, column: number): string => {
    const place = row.querySelectorAll('b')[column];
    const title = chartOf(row).querySelectorAll('.aa-column')[column].textContent;
    return `<div class="${PLAIN}"><div class="mb-1 font-medium text-neutral-700">${escape(title)}</div><div class="flex items-center justify-between gap-2"><div class="flex items-center gap-1.5">${dot(colorOf(row))}<span class="min-w-0 break-words text-neutral-700">${escape(known(row).name)}</span></div><span class="shrink-0 whitespace-nowrap font-medium tabular-nums text-neutral-900">#${escape(place.textContent)} · ${escape(place.dataset.value!)}</span></div>${signOf(row)}</div>`;
  };

  /** The place in a chart of ranks that is nearest to the mouse. */
  const nearest = (chart: HTMLElement, x: number, y: number): [HTMLElement, number] | undefined => {
    const lines = chart.querySelector(':scope > svg')!.getBoundingClientRect();
    const last = chart.querySelectorAll('.aa-column').length - 1;
    const column = Math.round(((x - lines.left) / lines.width) * last);
    const rows = [...chart.querySelectorAll<HTMLElement>('.aa-rank:not([hidden])')];
    if (!(column >= 0 && column <= last) || !rows.length) return undefined;
    const away = (row: HTMLElement): number => {
      const { top, height } = row.querySelectorAll('b')[column].getBoundingClientRect();
      return Math.abs(top + height / 2 - y);
    };
    const row = rows.reduce((a, b) => (away(b) < away(a) ? b : a));
    return away(row) < 40 ? [row, column] : undefined;
  };

  let box: HTMLElement | undefined;
  let marked: HTMLElement | undefined;
  const mark = (row?: HTMLElement): void => {
    if (marked !== row) marked?.removeAttribute('data-on');
    marked = row;
    row?.setAttribute('data-on', '');
  };
  const hide = (): void => {
    box?.remove();
    box = undefined;
    mark();
  };
  /** Shows the box beside a place, on the side where there is room for it. */
  const show = (html: string, x: number, y: number, gap: number, room: DOMRect): void => {
    if (!box) {
      box = document.createElement('div');
      box.className = 'aa-over';
      layer().append(box);
    }
    box.innerHTML = html;
    const { offsetWidth: width, offsetHeight: height } = box;
    const left = x + gap + width > room.right ? Math.max(x - gap - width, room.left) : x + gap;
    const top = y + gap + height > room.bottom ? Math.max(y - gap - height, room.top) : y + gap;
    box.style.translate = `${left}px ${top}px`;
  };

  document.addEventListener('pointermove', ({ target, clientX: x, clientY: y, pointerType }) => {
    const item =
      target instanceof Element &&
      pointerType === 'mouse' &&
      target.closest<HTMLElement>('.aa-bar, .aa-point, .aa-ranks');
    if (!item || (target as Element).closest('.aa-bar > :is(a, em, img), .aa-ranks > a, .aa-rank > a'))
      return hide();
    const screen = new DOMRect(0, 0, innerWidth, innerHeight);
    if (item.matches('.aa-bar')) {
      const { left, width } = item.getBoundingClientRect();
      const room = (item.closest('[data-chart-scroll]') ?? chartOf(item)).getBoundingClientRect();
      return show(overBar(item), left + width / 2, y, 10, room);
    }
    if (item.matches('.aa-point')) return show(overPoint(item), x, y, 12, screen);
    const [row, column] = nearest(item, x, y) ?? [];
    if (!row) return hide();
    mark(row);
    show(overRank(row, column!), x, y, 12, screen);
  });
  document.addEventListener('pointerout', ({ relatedTarget }) => relatedTarget ?? hide());
  addEventListener('scroll', hide, { passive: true, capture: true });
  // A column leads where its name does.
  on('click', '.aa-bar > b', (column) => column.parentElement!.querySelector('a')?.click());

  /* The legend. */

  const ENTRY = 'button[data-aa-of]';
  const bringOut = (card: Element, under?: Element): void => {
    const entries = [...card.querySelectorAll<HTMLElement>(ENTRY)];
    const chosen = entries.filter((entry) => entry === under || entry.ariaPressed === 'true');
    for (const entry of entries)
      entry.classList.toggle('opacity-50', !!chosen.length && !chosen.includes(entry));
    for (const item of card.querySelectorAll<HTMLElement>(
      '.aa-bar, .aa-point, .aa-outline, [data-kind=grouped] > .aa-bar > b, .aa-bar i'
    )) {
      const answers = chosen.map((entry) => isOf(entry, item));
      item.toggleAttribute('data-lit', answers.includes(true));
      item.toggleAttribute('data-dim', answers.length > 0 && answers.every((is) => is === false));
    }
  };
  on('pointerover', ENTRY, (entry, { pointerType }) => {
    if (pointerType === 'mouse') bringOut(cardOf(entry)!, entry);
  });
  on('pointerout', ENTRY, (entry) => bringOut(cardOf(entry)!));
  const say = tip(
    ENTRY,
    ({ ariaPressed }) => (ariaPressed === 'true' ? 'Remove highlight' : 'Click to highlight'),
    'rounded-sm px-2 py-1 text-[10px]'
  );
  on('click', ENTRY, (entry, event) => {
    const isOn = entry.ariaPressed !== 'true';
    const color = entry.querySelector('circle')?.getAttribute('fill') ?? '';
    entry.ariaPressed = String(isOn);
    entry.classList.toggle('rounded-sm', isOn);
    entry.style.backgroundColor = isOn ? `color-mix(in srgb, ${color} 10%, transparent)` : '';
    bringOut(cardOf(entry)!, isOn ? entry : undefined);
    if ((event as PointerEvent).pointerType === 'mouse') say(entry);
  });
}
