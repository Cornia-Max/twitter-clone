import { stopWaiting } from '../waiting';
import { simMark, whenRead } from './when-read';

/*
 * arcprize.org brings every result along in its cards and leaves it to a script to draw them as a chart, to switch
 * between the tests and to search. The tables stand in the page; only the colours and the axes are data of its own.
 */

interface Tick {
  offset: number;
  label: string;
}
interface Axis {
  min: number;
  max: number;
  ticks: Tick[];
}
interface Chart {
  colors: Record<string, string>;
  cost: Axis;
  costPerTask: Axis;
  /** The same for all tests: when the models came out. */
  date: Axis;
}

/** Runs in the page as its own text, so nothing from outside this function may be used in it. */
function leaderboard({ colors, cost, costPerTask, date }: Chart): void {
  const COLUMNS: Record<string, string> = {
    'arc-agi-1': 'v1_Semi_Private',
    'arc-agi-2': 'v2_Semi_Private',
    'arc-agi-3': 'v3_Semi_Private',
    'arc-agi-3-adapter': 'adapter'
  };
  const all = <E extends HTMLElement>(selector: string, from: ParentNode = document): E[] => [
    ...from.querySelectorAll<E>(selector)
  ];
  const cards = (): HTMLElement[] => all('.leaderboard-cards [data-model-key]');
  const tabs = all<HTMLButtonElement>('#prize-filter [data-version]');
  const search = document.querySelector<HTMLInputElement>('#graph-search');
  const chart = document.querySelector<HTMLElement>('#reusable-scatterplot-container');
  const plane = chart?.querySelector<HTMLElement>('[data-chart-placeholder] > div');
  let test = tabs.find((tab) => tab.ariaSelected === 'true')?.dataset.version ?? 'arc-agi-3';
  let byDate = false;

  const cellOf = (card: Element, column: string): HTMLElement | null =>
    card.querySelector(`[data-effort-column="${column}"]`);
  const wordsIn = (cell: Element | null): string =>
    cell?.querySelector('[data-result-text]')?.textContent?.trim() ?? '';
  const nameOf = (card: Element): string => card.querySelector('.leaderboard-model-name')?.textContent ?? '';
  const madeBy = (card: HTMLElement): string =>
    (JSON.parse(card.dataset.modelKey ?? '[]') as string[])[0] ?? '';
  const releasedAt = (card: Element): number => Date.parse(wordsIn(cellOf(card, 'release-date'))) || 0;
  const scoreOf = (card: Element, column: string): number => parseFloat(wordsIn(cellOf(card, column)));
  /** What it cost stands only in the words for screen readers: 'Total cost: $12.0K.' */
  const costOf = (card: Element, column: string): string =>
    /cost(?: per task)?: (\$[\d,]+(?:\.\d+)?[KM]?)/i.exec(
      cellOf(card, column)?.querySelector('a[aria-label]')?.ariaLabel ?? ''
    )?.[1] ?? '';
  const amount = (text: string): number =>
    parseFloat(text.replace(/[$,]/g, '')) * (text.endsWith('K') ? 1e3 : text.endsWith('M') ? 1e6 : 1);

  /** A card its owners have added is a copy of another one: it says so nowhere, and stands where its date belongs. */
  const settle = (): void => {
    for (const card of all('.leaderboard-cards [data-model-key][data-mw]:not([data-settled])')) {
      card.dataset.settled = '';
      const name = nameOf(card);
      for (const part of all('[title]', card))
        part.title = part.matches('.leaderboard-model-name') ? name : '';
      for (const cell of all('[data-effort-column]', card))
        for (const part of all('[aria-label]', cell)) part.ariaLabel = `${name}: ${wordsIn(cell)}`;
      // Its colour in the chart is that of the maker whose logo it has, and not of the card it was copied from.
      const logo = (from: Element): string | undefined =>
        /[\w.-]+\.svg/.exec(
          from.querySelector('img')?.getAttribute('src')?.replaceAll('%2F', '/') ?? ''
        )?.[0];
      const mate = cards().find((other) => !other.hasAttribute('data-mw') && logo(other) === logo(card));
      card.dataset.modelKey = JSON.stringify([mate ? madeBy(mate) : '', name]);
      const [link] = all<HTMLAnchorElement>('[data-effort-column="v2_Semi_Private"] a', card);
      if (link) for (const other of all<HTMLAnchorElement>('a', card)) other.href = link.href;
      const own = releasedAt(card);
      const next = cards().find((other) => other !== card && releasedAt(other) <= own);
      if (next && next !== card.nextElementSibling) next.before(card);
    }
  };

  const draw = (): void => {
    if (!plane) return;
    const column = COLUMNS[test];
    const axis = byDate ? date : test.startsWith('arc-agi-3') ? cost : costPerTask;
    plane.querySelector('[data-mirror-points]')?.remove();
    const layer = document.createElement('div');
    layer.dataset.mirrorPoints = '';
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:auto';
    const place = (value: number): number =>
      byDate
        ? (value - axis.min) / (axis.max - axis.min)
        : Math.log(value / axis.min) / Math.log(axis.max / axis.min);
    for (const { offset, label } of axis.ticks) {
      const tick = document.createElement('span');
      tick.textContent = label;
      tick.style.cssText = `position:absolute;left:${offset}%;top:100%;transform:translate(-50%,8px);font-size:13px;white-space:nowrap;color:#a6a6a6`;
      layer.append(tick);
    }
    const tip = document.createElement('a');
    tip.style.cssText =
      'position:absolute;z-index:5;display:none;max-width:220px;padding:8px 12px;border-radius:4px;background:rgba(0,0,0,.92);border:1px solid rgba(255,255,255,.2);color:#fff;font-size:14px;line-height:1.4;text-decoration:none';
    const wanted = (search?.value ?? '').toLowerCase().trim();
    for (const card of cards()) {
      const score = scoreOf(card, column);
      const value = byDate ? releasedAt(card) : amount(costOf(card, column));
      const x = place(value);
      if (!(score >= 0) || !(x >= 0 && x <= 1.02)) continue;
      const isWanted = !wanted || nameOf(card).toLowerCase().includes(wanted);
      const point = document.createElement('button');
      point.type = 'button';
      point.ariaLabel = `${nameOf(card)}, ${score}%`;
      point.style.cssText = `position:absolute;left:${x * 100}%;top:${100 - score}%;width:22px;height:22px;margin:-11px;padding:6px;border:0;background:none;cursor:pointer;opacity:${isWanted ? 1 : 0.15}`;
      const dot = document.createElement('span');
      dot.style.cssText = `display:block;width:10px;height:10px;border-radius:50%;background:${colors[madeBy(card)] ?? '#fff'}`;
      point.append(dot);
      point.addEventListener('click', () => {
        const spent = costOf(card, column);
        tip.replaceChildren(
          Object.assign(document.createElement('b'), { textContent: nameOf(card) }),
          document.createElement('br'),
          `${score}%${spent ? `, ${spent}${test.startsWith('arc-agi-3') ? ' in total' : ' per task'}` : ''}`
        );
        tip.href = cellOf(card, column)?.querySelector('a')?.href ?? '#';
        tip.style.display = 'block';
        tip.style.top = `calc(${100 - score}% + ${score > 80 ? 14 : -70}px)`;
        tip.style.left = x > 0.5 ? '' : `${x * 100}%`;
        tip.style.right = x > 0.5 ? `${(1 - x) * 100}%` : '';
      });
      layer.append(point);
    }
    layer.append(tip);
    plane.append(layer);
    chart?.setAttribute('aria-busy', 'false');
  };

  /** On a phone there is room for one test: its score and what it cost. */
  const showColumn = (): void => {
    for (const card of cards()) {
      const from = cellOf(card, COLUMNS[test]);
      const [score, spent] = [cellOf(card, 'mobile-score'), cellOf(card, 'mobile-cost')];
      const text = spent?.querySelector('[data-result-text]');
      const medal = from?.querySelector('button')?.cloneNode(true);
      const link = from?.querySelector('a')?.cloneNode(true);
      if (score?.firstElementChild && link)
        score.firstElementChild.replaceChildren(...(medal ? [medal] : []), link);
      if (text) text.textContent = costOf(card, COLUMNS[test]) || '—';
    }
  };

  // The same choice a second time, right above the table on a phone.
  const phoneTests = all<HTMLButtonElement>('[role="group"][aria-label="Leaderboard benchmark"] > button');
  const harnesses = all<HTMLButtonElement>('[role="group"][aria-label$="evaluation harness"] > button');

  /** The pressed one has a look of its own, which the page gives to the one that is pressed when it arrives. */
  const press = (buttons: HTMLButtonElement[], isPressed: (index: number) => boolean): void => {
    const lookOf = (pressed: boolean): string =>
      buttons.find((button) => (button.ariaPressed === 'true') === pressed)?.className ?? '';
    const [on, off] = [lookOf(true), lookOf(false)];
    for (const [i, button] of buttons.entries()) {
      button.className = isPressed(i) ? on : off;
      button.ariaPressed = String(isPressed(i));
    }
  };

  const show = (): void => {
    settle();
    for (const tab of tabs) tab.ariaSelected = String(tab.dataset.version === test);
    const [base, harness] = (
      tabs.find((tab) => tab.dataset.version === test)?.dataset.exportTitle ?? ''
    ).split(' · ');
    const part = (name: string): HTMLElement | null =>
      document.querySelector(`[data-leaderboard-title-${name}]`);
    if (base) part('base')?.replaceChildren(base);
    part('harness')?.replaceChildren(harness ? ` ${harness}` : '');
    const separator = part('separator');
    if (separator) separator.style.display = harness ? '' : 'none';
    const [big, isAdapter] = [test.replace('-adapter', ''), test.endsWith('-adapter')];
    press(phoneTests, (i) => big === `arc-agi-${i + 1}`);
    press(harnesses, (i) => isAdapter === i > 0);
    const switcher = harnesses[0]?.parentElement;
    switcher?.style.setProperty('--pill-active-index', isAdapter ? '1' : '0');
    if (switcher) switcher.style.display = big === 'arc-agi-3' ? '' : 'none';
    showColumn();
    draw();
  };
  const choose = (button: HTMLElement, wanted: string | undefined): void =>
    button.addEventListener('click', () => {
      test = wanted ?? test;
      show();
    });
  for (const tab of tabs) choose(tab, tab.dataset.version);
  phoneTests.forEach((button, i) => choose(button, `arc-agi-${i + 1}`));
  harnesses.forEach((button, i) => choose(button, i ? 'arc-agi-3-adapter' : 'arc-agi-3'));
  search?.addEventListener('input', () => {
    const wanted = search.value.toLowerCase().trim();
    for (const card of cards())
      card.style.display = `${nameOf(card)} ${madeBy(card)}`.toLowerCase().includes(wanted) ? '' : 'none';
    draw();
  });

  /** A box with choices below a button, and what happens when one of them is taken. */
  const list = (label: string, pick: (index: number, text: string, opener: HTMLElement) => void): void => {
    const box = document.querySelector<HTMLElement>(`[role="listbox"][aria-label="${label}"]`);
    const opener = box?.parentElement?.querySelector<HTMLElement>('button[aria-haspopup]');
    if (!box || !opener) return;
    const setOpen = (open: boolean): void => {
      box.hidden = !open;
      opener.ariaExpanded = String(open);
    };
    opener.addEventListener('click', () => setOpen(!!box.hidden));
    document.addEventListener('click', ({ target }) => {
      if (target instanceof Node && !box.contains(target) && !opener.contains(target)) setOpen(false);
    });
    const choices = all('[role="option"]', box);
    choices.forEach((choice, i) =>
      choice.addEventListener('click', () => {
        for (const other of choices) other.ariaSelected = String(other === choice);
        setOpen(false);
        pick(i, choice.textContent ?? '', opener);
      })
    );
  };
  list('Graph x-axis', (index, text, opener) => {
    byDate = index > 0;
    opener.querySelector('span span')?.replaceChildren(text);
    draw();
  });

  const kinds = ['Release date', ...Object.values(COLUMNS)];
  let [sorted, direction] = [0, -1];
  const sort = (): void => {
    const value = (card: Element): number => (sorted ? scoreOf(card, kinds[sorted]) : releasedAt(card));
    // What has no result comes last either way.
    const order = (a: Element, b: Element): number => {
      const [x, y] = [value(a), value(b)];
      return Number.isNaN(x) || Number.isNaN(y)
        ? Number(Number.isNaN(x)) - Number(Number.isNaN(y))
        : (x - y) * direction;
    };
    const known = cards();
    known[0]?.parentElement?.append(...known.sort(order));
  };
  list('Leaderboard sort order', (index) => {
    [sorted, direction] = [index, -1];
    sort();
    if (index) test = Object.keys(COLUMNS)[index - 1];
    show();
  });
  const headings = all('thead [data-leaderboard-heading]').slice(1);
  headings.forEach((heading, i) =>
    heading.addEventListener('click', () => {
      direction = sorted === i ? -direction : -1;
      sorted = i;
      sort();
      for (const [at, other] of headings.entries())
        for (const part of [other, ...all('[data-active]', other)]) part.dataset.active = String(at === i);
    })
  );

  show();
  // Changes its owners have made come after this script, or later with a message.
  addEventListener('DOMContentLoaded', show);
  addEventListener('message', ({ source, data }) => {
    if (source === parent && (data as { type?: string } | null)?.type === 'mirror:edit') show();
  });
}

export function arcPrize(document: Document): string {
  const data = document.querySelector('#leaderboard-chart-data');
  if (!data || !document.querySelector('.leaderboard-cards [data-model-key]')) {
    stopWaiting(document);
    return '';
  }
  const { providerColors, axes } = JSON.parse(data.textContent ?? '') as {
    providerColors: Record<string, string>;
    axes: {
      cost: Axis;
      costPerTask: Axis;
      releaseDate: Record<string, { min: number; max: number; ticks: Record<string, Tick[]> }>;
    };
  };
  const [days] = Object.values(axes.releaseDate);
  const only = ({ min, max, ticks }: Axis): Axis => ({
    min,
    max,
    ticks: ticks.map(({ offset, label }) => ({ offset, label }))
  });
  const chart: Chart = {
    colors: providerColors,
    cost: only(axes.cost),
    costPerTask: only(axes.costPerTask),
    date: only({ min: days.min, max: days.max, ticks: Object.values(days.ticks)[0] })
  };
  // How a model does with less effort is fetched when somebody opens its card, which nobody can here.
  for (const sign of document.querySelectorAll('.leaderboard-expand-icon, .leaderboard-effort-icon'))
    sign.remove();
  for (const button of document.querySelectorAll('.leaderboard-model-toggle'))
    button.setAttribute('tabindex', '-1');
  // Long names would run into the numbers, which the site measures with its own script.
  document.head?.insertAdjacentHTML(
    'beforeend',
    `<style>${simMark('.leaderboard-model-name')}@media (max-width:900px){.leaderboard-model-title{max-width:52%}.leaderboard-model-title span{padding-right:0}.leaderboard-model-name{font-size:14px;overflow:hidden;text-overflow:ellipsis}}</style>`
  );
  stopWaiting(document);
  return whenRead(`(${leaderboard})(${JSON.stringify(chart).replaceAll('<', '\\u003c')})`);
}
