import { escape, tidy } from './html';

/* How eight traits (0 to 100) are spread: an outline per model around a common middle. */

export interface Outline {
  model: string;
  name: string;
  color: string;
  values: number[];
  /** Beside the ones the page is about. */
  faded?: boolean;
}
export interface RadarChart {
  axes: { label: string; href: string }[];
  outlines: Outline[];
  /** For the page's script: which list of models this is. */
  from: string;
}

/** The place of `share` of the radius on an axis; the first one points up and the next ones follow clockwise. */
function placeOn(axis: number, count: number, share: number): string {
  const turn = (axis / count) * 2 * Math.PI;
  return `${tidy(100 * share * Math.sin(turn))} ${tidy(-100 * share * Math.cos(turn))}`;
}

export function radarChart({ axes, outlines, from }: RadarChart): string {
  const around = (shareOf: (axis: number) => number): string[] =>
    axes.map((_, i) => placeOn(i, axes.length, shareOf(i)));
  const rings = [25, 50, 75, 100]
    .map((ring) => `<path d="M${around(() => ring / 100).join('L')}Z"/>`)
    .join('');
  const spokes = `<path d="${around(() => 1)
    .map((end) => `M0 0L${end}`)
    .join('')}"/>`;
  const shapes = outlines.map(({ model, color, values, faded }) => {
    const corners = around((i) => values[i] / 100);
    return `<g class="aa-outline" data-model="${escape(model)}"${faded ? ' data-faded' : ''} style="--color:${color}"><path d="M${corners.join('L')}Z"/><path class="aa-dots" d="${corners.map((corner) => `M${corner}h0`).join('')}"/></g>`;
  });
  const names = axes.map(({ label, href }, i) => {
    const turn = (i / axes.length) * 2 * Math.PI;
    const [x, y] = [Math.sin(turn), -Math.cos(turn)].map((side) => Number(side.toFixed(4)));
    const side = (value: number): string => (value > 0.1 ? 'end' : value < -0.1 ? 'start' : 'middle');
    return `<a href="${escape(href)}" data-x="${side(x)}" data-y="${side(y)}" style="--x:${x};--y:${y}"><span>${escape(label)}</span></a>`;
  });
  const numbers = [25, 50, 75, 100].map((ring) => `<small style="--ring:${ring}">${ring}</small>`);
  return `<div class="aa-radar" data-from="${from}"><svg viewBox="-100 -100 200 200" aria-hidden="true"><g>${rings}${spokes}</g>${shapes.join('')}</svg>${numbers.join('')}${names.join('')}</div>`;
}

/** The same names again as a list: on a phone the chart has only their numbers. */
export const axisList = (axes: RadarChart['axes']): string =>
  `<ol class="aa-axes">${axes.map(({ label, href }) => `<li><a href="${escape(href)}">${escape(label)}</a></li>`).join('')}</ol>`;
