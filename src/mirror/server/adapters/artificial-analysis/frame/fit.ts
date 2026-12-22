import type { AxisKind, makeAxes } from '../axis';
import type { Format, makeNumbers } from '../numbers';
import type { makeRanks } from '../ranks';
import type { Kit } from './kit';
import type { makeNames } from './names';

/** Lays the charts out: again when they show other models, and in the parts that depend on the room there is. */
export type Fit = ReturnType<typeof makeFit>;

export function makeFit(
  { whenNew }: Kit,
  { write, heightOf }: ReturnType<typeof makeNumbers>,
  { axisEnd, axisFor, lineThrough }: ReturnType<typeof makeAxes>,
  { heightOfRanks, rankLine, guides, ranksOf }: ReturnType<typeof makeRanks>,
  { wayTo, placeNames }: ReturnType<typeof makeNames>
) {
  const numberOf = (element: HTMLElement, name: string): number =>
    Number(element.style.getPropertyValue(`--${name}`));
  const setNumber = (element: HTMLElement, name: string, value: number): void =>
    element.style.setProperty(`--${name}`, String(Number(value.toPrecision(8))));
  const all = (root: ParentNode, selector: string): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>(selector)
  ];
  const shownIn = (chart: HTMLElement): HTMLElement[] =>
    all(chart, ':is(.aa-bar,.aa-point,.aa-rank,.aa-outline):not([hidden])');

  /* The numbers behind the lines. */

  const scaleBars = (chart: HTMLElement): void => {
    const bars = shownIn(chart);
    const isGrouped = chart.dataset.kind === 'grouped';
    const highest = Math.max(
      ...bars.flatMap((bar) => (isGrouped ? all(bar, 'b') : [bar]).map((one) => numberOf(one, 'value')))
    );
    const top = chart.dataset.kind === 'share' ? 1 : axisEnd(highest);
    setNumber(chart, 'top', top);
    setNumber(chart, 'rank', (Math.sign(numberOf(chart, 'rank')) * 1e6) / top);
    setNumber(chart, 'count', bars.length);
  };

  const scalePoints = (chart: HTMLElement): void => {
    const points = shownIn(chart);
    for (const axis of ['x', 'y']) {
      const ticks = chart.querySelector<HTMLElement>(`.aa-ticks[data-axis=${axis}]`)!;
      const { format, ...kind } = JSON.parse(ticks.dataset.scale!) as AxisKind & { format: Format };
      const values = points.map((point) => numberOf(point, axis));
      const { from, to, ticks: places } = axisFor(values, kind);
      setNumber(chart, `${axis}0`, from);
      setNumber(chart, `${axis}1`, to);
      ticks.innerHTML = places
        .map((tick) => `<span style="--${axis}:${tick}">${write[format](tick)}</span>`)
        .join('');
    }
  };

  const scaleRanks = (chart: HTMLElement): void => {
    const rows = shownIn(chart).map((row) => ({ row, dots: all(row, 'b') }));
    const last = rows[0].dots.length - 1;
    const height = heightOfRanks(rows.length);
    const columns = rows[0].dots.map((_, i) => ranksOf(rows.map(({ dots }) => numberOf(dots[i], 'value'))));
    rows.forEach(({ row, dots }, at) => {
      const ranks = columns.map((column) => column[at]);
      dots.forEach((dot, i) => {
        setNumber(dot, 'rank', ranks[i]);
        dot.textContent = String(ranks[i]);
      });
      all(row, 'a').forEach((name, i) => setNumber(name, 'rank', ranks[i && last]));
      row.querySelector('path')!.setAttribute('d', rankLine(ranks));
      row.toggleAttribute(
        'data-leading',
        ranks.some((rank) => rank <= 3)
      );
    });
    chart.querySelector(':scope > svg > path')!.setAttribute('d', guides(rows.length, last + 1));
    chart.style.height = `${height}px`;
    for (const svg of chart.querySelectorAll('svg')) svg.setAttribute('viewBox', `0 0 ${last} ${height}`);
  };

  /* What depends on the room. */

  const arrangeBars = (chart: HTMLElement): void => {
    const bars = shownIn(chart);
    const { kind, size } = chart.dataset;
    const height = bars[0].clientHeight;
    const top = numberOf(chart, 'top');
    const highOf = (one: HTMLElement): number => (numberOf(one, 'value') / top) * height;
    if (kind === 'plain' && size !== 'cell') {
      // The numbers stand inside the columns when every one of them fits, and otherwise all above.
      const isInside = bars.every((bar) => {
        const label = bar.querySelector('b > span')!;
        return (
          label.getBoundingClientRect().width <= label.parentElement!.offsetWidth &&
          highOf(bar) >= heightOf(label.textContent)
        );
      });
      chart.toggleAttribute('data-inside', isInside);
    }
    for (const part of all(chart, '.aa-bar:not([hidden]) i'))
      part.toggleAttribute('data-low', highOf(part) < heightOf(part.textContent));
  };

  const arrangePoints = (chart: HTMLElement): void => {
    // From the high end of the axis down, a number only stays when it does not run into the one before it.
    let before = Infinity;
    for (const tick of all(chart, '.aa-ticks[data-axis=x] span').reverse()) {
      tick.hidden = false;
      const { left, right } = tick.getBoundingClientRect();
      tick.hidden = right + 5 > before;
      if (!tick.hidden) before = left;
    }

    const items = shownIn(chart);
    const plot = chart.querySelector('.aa-plot')!.getBoundingClientRect();
    const { width, height } = plot;
    const points = items.map((item) => {
      const { left, top } = item.getBoundingClientRect();
      const name = item.lastElementChild!.getBoundingClientRect().width;
      return { x: left - plot.left, y: top - plot.top, name };
    });
    const lines = all(chart, 'path[data-models]').map((path) => {
      const models = path.dataset.models!.split(' ');
      const joined = points.filter((_, i) => models.includes(items[i].dataset.model!));
      joined.sort((a, b) => a.x - b.x);
      const places = joined.map(({ x, y }) => [(100 * x) / width, (100 * y) / height]);
      path.setAttribute('d', places.length > 1 ? lineThrough(places) : '');
      return joined;
    });
    const logo = { left: width - 148, top: 3, right: width - 3, bottom: 26 };

    placeNames({ width, height, points, lines, logo }).forEach((box, i) => {
      const [across, down] = wayTo(box, points[i]);
      const line = Math.hypot(across, down) - 6;
      const styles = {
        '--dx': `${(box.left - points[i].x).toFixed(1)}px`,
        '--dy': `${(box.top - points[i].y).toFixed(1)}px`,
        '--line': line > 4 ? `${line.toFixed(1)}px` : '0px',
        '--turn': `${Math.atan2(down, across).toFixed(3)}rad`
      };
      for (const [name, value] of Object.entries(styles)) items[i].style.setProperty(name, value);
    });
  };

  const kindOf = (chart: HTMLElement): string => /aa-(bars|points|ranks)/.exec(chart.className)?.[1] ?? '';
  const scales: Record<string, (chart: HTMLElement) => void> = {
    bars: scaleBars,
    points: scalePoints,
    ranks: scaleRanks
  };
  const layouts: Record<string, (chart: HTMLElement) => void> = { bars: arrangeBars, points: arrangePoints };

  const arrange = (chart: HTMLElement): void => {
    if (chart.clientWidth && shownIn(chart).length) layouts[kindOf(chart)]?.(chart);
  };
  /** For a chart whose models or numbers have changed. */
  const fit = (chart: HTMLElement): void => {
    if (shownIn(chart).length) scales[kindOf(chart)]?.(chart);
    arrange(chart);
  };

  const CHARTS = '.aa-bars:not([data-size=cell]), .aa-points';
  const sizes = new ResizeObserver((changes) => {
    for (const { target } of changes) arrange(target as HTMLElement);
  });
  whenNew(() => {
    sizes.disconnect();
    for (const chart of all(document, CHARTS)) sizes.observe(chart);
  });
  document.fonts?.addEventListener('loadingdone', () => all(document, CHARTS).forEach(arrange));

  /** Whether something in a chart is what an entry of its legend stands for; undefined when it is about other things. */
  const isOf = (entry: HTMLElement, item: HTMLElement): boolean | undefined => {
    const [, kind, what] = /^(\w+):(.*)$/.exec(entry.dataset.aaOf!)!;
    const isPart = !item.matches('[data-model]');
    if ((kind === 'part') !== isPart) return undefined;
    if (kind === 'part') return item.parentElement!.children[Number(what)] === item;
    if (kind === 'color') return item.style.getPropertyValue('--color') === what;
    return (kind === 'lab' ? item.dataset.lab : item.dataset.model) === what;
  };

  return { fit, isOf, shownIn, numberOf, setNumber };
}
