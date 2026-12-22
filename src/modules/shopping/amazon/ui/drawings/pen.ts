/** A few strokes shared by all product drawings. Everything lives in a 200 by 200 box, light from the upper left. */

export const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i);

const channel = (hex: string, i: number): number => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);

/** Lighter (up to 1) or darker (down to -1). */
export const shade = (hex: string, amount: number): string =>
  `#${range(3)
    .map((i) => {
      const value = channel(hex, i);
      const mixed = amount > 0 ? value + (255 - value) * amount : value * (1 + amount);
      return Math.round(mixed).toString(16).padStart(2, '0');
    })
    .join('')}`;

interface Look {
  fill?: string;
  stroke?: string;
  width?: number;
  r?: number;
  opacity?: number;
  extra?: string;
}
const style = ({ fill = 'none', stroke, width = 1, opacity, extra = '' }: Look): string =>
  `fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${width}"` : ''}${opacity === undefined ? '' : ` opacity="${opacity}"`} ${extra}`;

export const box = (x: number, y: number, w: number, h: number, look: Look): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${look.r ?? 0}" ${style(look)}/>`;
export const disc = (cx: number, cy: number, r: number, look: Look): string =>
  `<circle cx="${cx}" cy="${cy}" r="${r}" ${style(look)}/>`;
export const oval = (cx: number, cy: number, rx: number, ry: number, look: Look): string =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" ${style(look)}/>`;
export const path = (d: string, look: Look): string =>
  `<path d="${d}" stroke-linecap="round" stroke-linejoin="round" ${style(look)}/>`;
export const word = (
  x: number,
  y: number,
  text: string,
  { fill = '#fff', size = 9, weight = 700, anchor = 'middle', extra = '' } = {}
): string =>
  `<text x="${x}" y="${y}" font-family="Arial,Helvetica,sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" ${extra}>${text.replace(/&/g, '&amp;')}</text>`;

/** A linear gradient; `down` runs from top to bottom, else from left to right. */
export const blend = (id: string, stops: string[], down = true): string =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="${down ? 0 : 1}" y2="${down ? 1 : 0}">${stops
    .map((colour, i) => `<stop offset="${(i / (stops.length - 1)).toFixed(2)}" stop-color="${colour}"/>`)
    .join('')}</linearGradient>`;

export const g = (transform: string, ...parts: string[]): string =>
  `<g transform="${transform}">${parts.join('')}</g>`;

/** Soft shadow where the thing stands. */
export const ground = (cx: number, y: number, rx: number): string =>
  `<ellipse cx="${cx}" cy="${y}" rx="${rx}" ry="${Math.max(2.5, rx / 16)}" fill="#0f1111" opacity=".13"/>`;

/** A fan seen from the front. */
export function fan(
  cx: number,
  cy: number,
  r: number,
  { body = '#26282c', blade = '#3d4046', hub = '#17181b', blades = 9 } = {}
): string {
  const petals = range(blades)
    .map((i) => {
      const at = (360 / blades) * i;
      return `<path transform="rotate(${at.toFixed(1)} ${cx} ${cy})" d="M${cx} ${cy - r * 0.25}C${cx + r * 0.2} ${cy - r * 0.5} ${cx + r * 0.42} ${cy - r * 0.7} ${cx + r * 0.36} ${cy - r * 0.86}C${cx + r * 0.12} ${cy - r * 0.95} ${cx - r * 0.06} ${cy - r * 0.7} ${cx} ${cy - r * 0.25}Z" fill="${blade}"/>`;
    })
    .join('');
  return (
    disc(cx, cy, r, { fill: body }) +
    petals +
    disc(cx, cy, r, { stroke: shade(body, 0.22), width: r * 0.05 }) +
    disc(cx, cy, r * 0.27, { fill: hub }) +
    disc(cx - r * 0.05, cy - r * 0.05, r * 0.16, { fill: shade(hub, 0.18) })
  );
}

/** Rows of small holes or slots. */
export const grid = (
  x: number,
  y: number,
  columns: number,
  rows: number,
  dx: number,
  dy: number,
  one: (x: number, y: number, i: number) => string
): string =>
  range(rows)
    .flatMap((row) =>
      range(columns).map((column) => one(x + column * dx, y + row * dy, row * columns + column))
    )
    .join('');

export const frame = (body: string, defs = ''): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">${defs ? `<defs>${defs}</defs>` : ''}${body}</svg>`;
