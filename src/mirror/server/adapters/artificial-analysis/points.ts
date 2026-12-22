import type { Axis, AxisKind } from './axis';
import { axisFor } from './axis';
import { escape, tidy } from './html';

/*
 * Two numbers per model. Every .aa-point carries both as plain numbers (--x, --y), and its place follows from them. The
 * page script moves the names out of each other's way, because that depends on the width of the window.
 */

export interface Point {
  model: string;
  name: string;
  href?: string;
  color: string;
  x: number;
  y: number;
  /** Beside the ones the page is about. */
  faded?: boolean;
}
export interface Scale extends AxisKind {
  title: string;
  format: (value: number) => string;
}
export interface PointChart {
  points: Point[];
  x: Scale;
  y: Scale;
  /** The corner everybody wants to be in. */
  best: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /** Models that belong together, joined from left to right. */
  lines?: string[][];
}

/** How far along its axis a number is, in percent. */
function shareOf(value: number, { from, to }: Axis, { log }: Scale): number {
  const [a, b, c] = log ? [value, from, to].map(Math.log) : [value, from, to];
  return (100 * (a - b)) / (c - b);
}

const ticksOf = ({ ticks }: Axis, { format }: Scale, name: 'x' | 'y'): string =>
  `<div class="aa-ticks" data-axis="${name}">${ticks
    .map((tick) => `<span style="--${name}:${tidy(tick)}">${escape(format(tick))}</span>`)
    .join('')}</div>`;

export function pointChart({ points, x, y, best, lines = [] }: PointChart): string {
  const across = axisFor(
    points.map((point) => point.x),
    x
  );
  const up = axisFor(
    points.map((point) => point.y),
    y
  );
  const ends = `--x0:${tidy(across.from)};--x1:${tidy(across.to)};--y0:${tidy(up.from)};--y1:${tidy(up.to)}`;
  const items = points.map(
    ({ model, name, href, color, faded, ...at }) =>
      `<a class="aa-point" data-model="${escape(model)}" data-value="${escape(y.format(at.y))}" data-x="${escape(x.format(at.x))}"${faded ? ' data-faded' : ''}${href ? ` href="${escape(href)}"` : ''} style="--x:${tidy(at.x)};--y:${tidy(at.y)};--color:${color}"><i></i><span>${escape(name)}</span></a>`
  );
  const paths = lines.map((models) => {
    const places = points
      .filter(({ model }) => models.includes(model))
      .map((point) => [shareOf(point.x, across, x), 100 - shareOf(point.y, up, y)].map(tidy))
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    return `<path d="M${places.map((place) => place.join(' ')).join('L')}"/>`;
  });
  const drawn = lines.length
    ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths.join('')}</svg>`
    : '';
  return `<div class="aa-points" data-best="${best}"${x.log || y.log ? ` data-log="${x.log ? 'x' : ''}${y.log ? 'y' : ''}"` : ''} style="${ends}">${ticksOf(across, x, 'x')}${ticksOf(up, y, 'y')}<p data-axis="x">${escape(x.title)}</p><p data-axis="y">${escape(y.title)}</p><div class="aa-plot">${drawn}${items.join('')}</div></div>`;
}
