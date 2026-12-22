import type { Component, Flight, Props } from '../flight';
import { barChart, type Bar } from './bars';
import { camel, cellOf } from './cells';
import { clear } from './clear';
import { barOf, barsOf, painter, stepBack, type Drawing } from './draw';
import { escape } from './html';
import { listOf, type Lists } from './lists';
import { rankChart, type Ranked } from './ranks';
import {
  at,
  isRecord,
  isShown,
  numberAt,
  recordsIn,
  slug,
  sourcesOf,
  textAt,
  type Entry,
  type Sources
} from './sources';

/*
 * Puts the drawings into the cards of the page. The server of the site delivers a card with its words and an empty box
 * for each chart that is visible from the start; those behind a tab get the same card with their own words. What the page
 * brings no numbers for is taken off.
 */

const ARROW =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-arrow-up-right mt-1 ml-1 inline-block h-4 w-4 align-top text-neutral-500 group-hover/title:text-foreground" aria-hidden="true"><path d="M7 7h10v10"/><path d="M7 17 17 7"/></svg>';
const CHECKERED =
  '<div class="flex flex-wrap items-start gap-x-4 gap-y-1 text-sm ml-1"><div class="flex items-start gap-2"><div class="mt-1 flex-shrink-0 w-4 h-3 rounded-sm bg-neutral-100" style="background-image:repeating-conic-gradient(rgb(160,160,160) 0% 25%,transparent 0% 50%);background-size:6px 6px"></div><span>No publicly available API</span></div></div>';
const swatchRow = (swatch: string, label: string): string =>
  `<div class="flex items-center gap-2">${swatch}<span>${escape(label)}</span></div>`;
const QUADRANT = swatchRow(
  '<div class="flex-shrink-0 w-4 h-3 rounded-sm border" style="background:rgba(144,238,144,0.25);border-color:rgba(144,238,144,0.4)"></div>',
  'Most attractive quadrant'
);
const LINE =
  '<svg aria-hidden="true" width="16" height="8" viewBox="0 0 16 8"><line x1="1.25" y1="4" x2="14.75" y2="4" stroke="rgba(0, 0, 0, 0.55)" stroke-width="2" stroke-linecap="round"/></svg>';

const legendOf = ({ legend }: Drawing): string =>
  legend.length
    ? `<div class="text-sm flex flex-wrap items-start">${legend
        .map(
          ({ label, color, of }) =>
            `<button type="button" data-aa-of="${escape(of)}" class="flex items-start gap-1 px-1.5 py-0.5 text-left"><span class="mt-1.5 shrink-0"><svg width="8" height="8" viewBox="0 0 16 16" class="shrink-0" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="${escape(color)}"/></svg></span><span>${escape(label)}</span></button>`
        )
        .join('')}</div>`
    : '';
const logo = (inset: number, opacity: number): string =>
  `<img alt="Artificial Analysis logo" src="/img/chart-logo.svg" style="position:absolute;top:${inset}px;right:${inset}px;width:137px;height:15px;opacity:${opacity};pointer-events:none;z-index:1">`;

function bodyOf(drawing: Drawing): string {
  const legend = legendOf(drawing) && `<div class="mt-2">${legendOf(drawing)}</div>`;
  if (drawing.kind === 'points')
    return `<div class="mt-2 ml-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">${QUADRANT}${(drawing.lines ?? []).map((label) => swatchRow(LINE, label)).join('')}</div>${legend}<div class="relative mt-2">${logo(12, 0.65)}<div data-chart-scroll="true" class="light-scrollbar overflow-x-scroll 2xl:overflow-visible"><div style="height:384px">${drawing.html}</div></div></div>${drawing.below ?? ''}`;
  return `${drawing.checkered ? CHECKERED : ''}${legend}<div class="relative">${logo(4, 0.75)}<div data-chart-scroll="true" class="light-scrollbar overflow-x-scroll pl-4 -ml-4 2xl:overflow-visible 2xl:pl-0 2xl:ml-0"><div style="height:330px">${drawing.html}</div></div></div>`;
}

const idOf = ({ title }: Drawing): string => `${slug(title)}-chart`;
const boxOf = (card: Element): Element | null => card.querySelector('[data-chart-scroll] > div');

/** Says for each entry of the legend that came with a card what it stands for. */
function nameLegend(card: Element, { legend }: Drawing): void {
  for (const text of card.querySelectorAll('.flex-wrap span:last-child')) {
    const entry = legend.find(({ label }) => label === text.textContent);
    if (entry) text.parentElement!.setAttribute('data-aa-of', entry.of);
  }
}

/** '30 of 826 models' counts all models of the site, but some lists come with the page as a whole. */
function count(card: Element, entries: Entry[]): void {
  const text = card.querySelector('[role=combobox] > span');
  const total = /^\d+ of (\d+) models$/.exec(text?.textContent ?? '')?.[1];
  if (!text || !total || Number(total) > 100) return;
  const all = entries.filter(({ extra }) => !extra);
  text.textContent = `${all.filter(isShown).length} of ${all.length} models`;
}

/** The same card with another chart in it. */
function cardLike(card: Element, drawing: Drawing, entries: Entry[]): Element {
  const copy = card.cloneNode(true) as Element;
  copy.id = idOf(drawing);
  count(copy, entries);
  const title = escape(drawing.title);
  const heading = copy.querySelector('h3 > span') ?? copy.querySelector('h3');
  if (heading)
    heading.innerHTML = drawing.link
      ? `<a target="_blank" class="group/title decoration-1 underline-offset-4 hover:underline" href="${escape(drawing.link)}">${title}${ARROW}</a>`
      : title;
  const subtitle = copy.querySelector('h3 + div');
  if (subtitle) subtitle.innerHTML = `<span style="text-wrap:pretty">${escape(drawing.subtitle)}</span>`;
  const body = copy.querySelector('[data-chart-scroll]')?.parentElement?.parentElement;
  if (body) body.innerHTML = bodyOf(drawing);
  return copy;
}

/** A chart that comes with its finished labels, at the top of a page. */
function highlight(
  { props }: Component,
  read: Flight['read'],
  modelOf: Map<string, string>,
  measure: string
): string {
  const focus = read(props.focusIds);
  const bars = recordsIn(read(props.data)).flatMap((row): Bar[] => {
    const value = numberAt(row, 'value');
    if (value === undefined) return [];
    const id = textAt(row, 'id');
    const entry: Entry = {
      id,
      model: modelOf.get(id) ?? textAt(row, 'url').split('/').at(-1) ?? '',
      name: textAt(row, 'label'),
      fullName: textAt(row, 'label'),
      href: textAt(row, 'url'),
      logos: [textAt(row, 'logo')],
      color: textAt(row, 'color'),
      lab: '',
      pattern: row.pattern === 'checkered' ? 'checkered' : undefined,
      record: row
    };
    const label = textAt(row, 'displayValue') || `$${value.toFixed(2)}`;
    const faded = Array.isArray(focus) && focus.length > 0 && !focus.includes(id);
    return [{ ...barOf(entry, value, label), faded }];
  });
  return barChart({ bars, size: 'card', measure });
}

/** The cards at the top, once for every choice of the switch above them. */
function fillHighlights(document: Document, flight: Flight, sources: Sources): void {
  const modelOf = new Map(sources.models.map(({ id, model }) => [id, model]));
  const boxesIn = (grid: ParentNode): Element[] => [
    ...grid.querySelectorAll('.recharts-responsive-container')
  ];
  const chartsIn = (from?: Props[string]): Component[] =>
    flight.components(from).filter(({ name }) => name === 'HighlightBarChart');
  const fill = (grid: ParentNode, charts: Component[]): void =>
    boxesIn(grid).forEach((box, i) => {
      if (!charts[i]) return;
      const measure = box.closest('.border')?.querySelector('h3')?.textContent ?? '';
      box.outerHTML = highlight(charts[i], flight.read, modelOf, measure);
    });

  const grid = boxesIn(document)[0]?.closest('.grid');
  if (!grid) return;
  const toggle = flight.components().find(({ props }) => props.param === 'highlights')?.props;
  const [shown, ...others] = recordsIn(toggle?.options);
  for (const option of others.reverse()) {
    const copy = grid.cloneNode(true) as Element;
    fill(copy, chartsIn(option.content));
    copy.setAttribute('data-aa-option', textAt(option, 'value'));
    copy.setAttribute('hidden', '');
    grid.after(copy);
  }
  fill(grid, chartsIn(shown?.content));
  if (shown) grid.setAttribute('data-aa-option', textAt(shown, 'value'));
}

/** What each benchmark is about, in the words of the page: 'Coding', 'Tool Use', 'Private Dataset' … */
function subjectsOf(flight: Flight): (path: string) => string[] {
  const components = flight.components();
  const evaluations = flight.read(components.find(({ name }) => name === 'Nav')?.props.evaluations);
  const words = components
    .map(({ name, props }) => (/CompactBarChartsGrid$/.test(name) ? flight.read(props.messages) : undefined))
    .find((messages) => isRecord(at(messages, 'evaluations.skills')));
  const known = recordsIn(at(evaluations, 'generalEvaluations'));
  return (path) => {
    const evaluation = known.find(({ href }) => path.replace(/\?.*/, '') === href);
    const subjects = ['skills', 'knowledge', 'attributes'].flatMap((kind) =>
      ((evaluation?.[kind] ?? []) as string[]).map((subject) =>
        textAt(words, `evaluations.${kind}.${subject}`)
      )
    );
    return [...new Set(subjects)].filter(Boolean);
  };
}

/** Many small charts in one card, each under a heading that says which benchmark it is. */
function fillCells(document: Document, flight: Flight, sources: Sources): void {
  const subjects = subjectsOf(flight);
  const focus = flight
    .components()
    .map(({ props }) => flight.read(props.focusModelIds))
    .find(Array.isArray);
  for (const cell of [...document.querySelectorAll('.text-left')]) {
    const box = boxOf(cell);
    const heading = cell.querySelector('a[href]');
    if (!box || !heading) continue;
    const path = heading.getAttribute('href') ?? '';
    const from = path.includes('aa-personalitybench/') ? 'personality' : 'models';
    const spec = cellOf(path, heading.textContent ?? '');
    const all = spec ? barsOf(sources[from], { ...spec, order: 'highest first' }) : [];
    const bars = stepBack(all, sources[from], focus).map((bar) =>
      spec!.unmarked ? { ...bar, pattern: undefined } : bar
    );
    if (bars.length) box.innerHTML = barChart({ bars, size: 'cell', from, format: spec!.label });
    else cell.remove();
    cell.setAttribute('data-aa-cell', subjects(path).join('|'));
  }
  const known = new Set(
    [...document.querySelectorAll('[data-aa-cell]')].flatMap((cell) =>
      cell.getAttribute('data-aa-cell')!.split('|')
    )
  );
  for (const chip of document.querySelectorAll('button.rounded-full > .truncate'))
    if (known.has(chip.textContent ?? '')) chip.parentElement!.setAttribute('data-aa-subject', '');
}

/** The ranks also stand in the page as a table for screen readers, whose head names the columns. */
function fillRanks(document: Document, sources: Sources): void {
  for (const table of document.querySelectorAll('.sr-only > table')) {
    const card = table.closest('[id$="-chart"]');
    const box = card && boxOf(card);
    if (!box) continue;
    const columns = [...table.querySelectorAll('th[scope=col]')].map(({ textContent }) => ({
      label: textContent ?? '',
      href: `/indexes/${slug(textContent ?? '')}`
    }));
    const rows = sources.ranks.flatMap((entry): Ranked[] => {
      const scores = columns.map(({ label }) => numberAt(entry.record, `capabilities.${camel(slug(label))}`));
      if (scores.some((score) => score === undefined)) return [];
      return [{ ...entry, logo: entry.logos[0], scores: scores as number[] }];
    });
    if (rows.length) box.innerHTML = rankChart({ columns, rows });
  }
}

function fillTabs(
  document: Document,
  flight: Flight,
  sources: Sources,
  draw: ReturnType<typeof painter>
): void {
  for (const { name, props } of flight.components()) {
    const group = name === 'ChartTabs' && document.getElementById(`${String(props.param)}-tabs`);
    if (!group) continue;
    const template = boxOf(group)?.closest('[id$="-chart"]');
    for (const tab of recordsIn(props.tabs)) {
      const panel = [...group.querySelectorAll('[role=tabpanel]')].find(({ id }) =>
        id.endsWith(`-content-${String(tab.value)}`)
      );
      if (!panel || panel.children.length || !template) continue;
      const column = document.createElement('div');
      column.className = 'flex flex-col gap-8';
      for (const component of flight.components(tab.panel)) {
        const drawing = draw(component);
        if (drawing) column.append(cardLike(template, drawing, sources[drawing.from]));
      }
      if (column.children.length) panel.append(column);
    }
  }
}

/** Draws all charts, and says which models they are about. */
export function fillCards(document: Document, flight: Flight): Lists {
  const sources = sourcesOf(flight);
  const draw = painter(flight, sources);
  for (const component of flight.components()) {
    const drawing = draw(component);
    const card = drawing && document.getElementById(idOf(drawing));
    const box = card && (boxOf(card) ?? card.querySelector('[style*="aspect-ratio"]'));
    if (!box || box.querySelector('[data-model]')) continue;
    box.innerHTML = drawing.html;
    nameLegend(card, drawing);
    if (drawing.below) box.parentElement?.insertAdjacentHTML('afterend', drawing.below);
  }
  fillHighlights(document, flight, sources);
  fillCells(document, flight, sources);
  fillRanks(document, sources);
  fillTabs(document, flight, sources, draw);
  clear(document);
  const used = [...document.querySelectorAll('[data-from]')].map((chart) => chart.getAttribute('data-from'));
  return Object.fromEntries(
    [...new Set(used as (keyof Sources)[])].map((from) => [from, listOf(sources[from])])
  );
}
