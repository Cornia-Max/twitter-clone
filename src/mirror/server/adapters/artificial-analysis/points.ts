import { axisFor, lineThrough, shareOf, type Axis, type AxisKind } from './axis';
import { escape, tidy } from './html';
import { write, type Format } from './numbers';

/*
 * Two numbers per model. Every .aa-point carries both as plain numbers (--x, --y), and its place follows from them. The
 * page script moves the names out of each other's way, because that depends on the width of the window.
 */

export interface Point {
  model: string;
  name: string;
  href?: string;
  color: string;
  lab: string;
  x: number;
  y: number;
  /** Beside the ones the page is about. */
  faded?: boolean;
  /** Not one of those the chart starts with. */
  hidden?: boolean;
}
export interface Scale extends AxisKind {
  title: string;
  /** How the numbers along the axis are written, and those of a single model where that is not the same. */
  format: Format;
  exact?: Format;
}
export interface PointChart {
  points: Point[];
  x: Scale;
  y: Scale;
  /** The corner everybody wants to be in. */
  best: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  /** Models that belong together, joined from left to right. */
  lines?: string[][];
  /** For the page's script: which list of models this is. */
  from?: string;
}

/** The numbers along an axis, with what it takes to lay it out again. */
function ticksOf({ ticks }: Axis, { title: _, ...kind }: Scale, name: 'x' | 'y'): string {
  const scale = JSON.stringify(kind);
  const { format } = kind;
  const texts = ticks.map(
    (tick) => `<span style="--${name}:${tidy(tick)}">${escape(write[format](tick))}</span>`
  );
  return `<div class="aa-ticks" data-axis="${name}" data-scale="${escape(scale)}">${texts.join('')}</div>`;
}

export function pointChart({ points, x, y, best, lines = [], from }: PointChart): string {
  const shown = points.filter(({ hidden }) => !hidden);
  const across = axisFor(
    shown.map((point) => point.x),
    x
  );
  const up = axisFor(
    shown.map((point) => point.y),
    y
  );
  const ends = `--x0:${tidy(across.from)};--x1:${tidy(across.to)};--y0:${tidy(up.from)};--y1:${tidy(up.to)}`;
  const [sayX, sayY] = [x, y].map(({ format, exact }) => write[exact ?? format]);
  const items = points.map(
    ({ model, name, href, color, lab, faded, hidden, ...at }) =>
      `<a class="aa-point" data-model="${escape(model)}" data-lab="${escape(lab)}"  data-value="${escape(sayY(at.y))}" data-x="${escape(sayX(at.x))}"${faded ? ' data-faded' : ''}${hidden ? ' hidden' : ''}${href ? ` href="${escape(href)}"` : ''} style="--x:${tidy(at.x)};--y:${tidy(at.y)};--color:${color}"><i></i><span>${escape(name)}</span></a>`
  );
  const paths = lines.map((models) => {
    const places = shown
      .filter(({ model }) => models.includes(model))
      .map((point) => [shareOf(point.x, across, x), 100 - shareOf(point.y, up, y)].map(tidy).map(Number))
      .sort((a, b) => a[0] - b[0]);
    return `<path data-models="${escape(models.join(' '))}" d="${lineThrough(places)}"/>`;
  });
  const drawn = lines.length
    ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths.join('')}</svg>`
    : '';
  return `<div class="aa-points" data-best="${best}"${from ? ` data-from="${from}"` : ''}${x.log || y.log ? ` data-log="${x.log ? 'x' : ''}${y.log ? 'y' : ''}"` : ''} style="${ends}">${ticksOf(across, x, 'x')}${ticksOf(up, y, 'y')}<p data-axis="x">${escape(x.title)}</p><p data-axis="y">${escape(y.title)}</p><div class="aa-plot">${drawn}${items.join('')}</div></div>`;
}
