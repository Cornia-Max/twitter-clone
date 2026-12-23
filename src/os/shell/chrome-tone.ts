import { createSlice } from '@/kernel/slice';

type Rgba = [number, number, number, number];

/** A picture that reaches the upper edge of an app, such as the banner of a profile. */
interface Picture {
  src: string;
  width: number;
  height: number;
  /** Where its upper left corner is, seen from the upper left corner of the app. */
  x: number;
  y: number;
}

/** What the bars look like over each open app: colours read from the app's own edges, so it looks edge-to-edge. */
export const tones = createSlice(
  'osTones',
  () => ({
    byApp: {} as Record<
      string,
      { top: string; bottom: string; lightIcons: boolean; lightPill: boolean; picture?: Picture }
    >
  }),
  { persist: false }
);

const parsed = new Map<string, Rgba>();
let painter: CanvasRenderingContext2D | null | undefined;

/** Any CSS colour, including oklch() and lab(), as sRGB. */
function toRgba(color: string): Rgba {
  const known = parsed.get(color);
  if (known) return known;
  painter ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', {
    willReadFrequently: true
  });
  if (!painter) return [0, 0, 0, 0];
  painter.clearRect(0, 0, 1, 1);
  painter.fillStyle = 'rgba(0,0,0,0)';
  painter.fillStyle = color;
  painter.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = painter.getImageData(0, 0, 1, 1).data;
  const value: Rgba = [r, g, b, a / 255];
  if (parsed.size > 300) parsed.clear();
  parsed.set(color, value);
  return value;
}

const COLOUR = /^(?:#[\da-f]+|[a-z-]+\([^()]*\)|[a-z]+)/i;

/** What a computed `linear-gradient(…)` shows at a point of the box it fills, or null for anything else. */
export function gradientAt(
  image: string,
  box: { left: number; top: number; width: number; height: number },
  x: number,
  y: number
): Rgba | null {
  const inner = /^linear-gradient\((.*)\)$/i.exec(image)?.[1];
  if (!inner) return null;
  // At the commas outside of brackets.
  const parts = inner.split(/,(?![^(]*\))/).map((part) => part.trim());
  let angle = 180;
  const turn = /^(-?[\d.]+)deg/.exec(parts[0]);
  const side = /^to (.+)/.exec(parts[0]);
  if (turn) angle = Number(turn[1]);
  else if (side) {
    const dx = side[1].includes('right') ? 1 : side[1].includes('left') ? -1 : 0;
    const dy = side[1].includes('top') ? 1 : side[1].includes('bottom') ? -1 : 0;
    // A corner is met by the line that is square to the other diagonal.
    angle = (Math.atan2(dx && dy ? dx * box.height : dx, dx && dy ? dy * box.width : dy) * 180) / Math.PI;
  }
  // 'in oklab' may stand after the direction or alone.
  if (!COLOUR.test(parts[0]) || turn || side || /^in /.test(parts[0])) parts.shift();
  const sin = Math.sin((angle * Math.PI) / 180);
  const cos = Math.cos((angle * Math.PI) / 180);
  const length = Math.abs(box.width * sin) + Math.abs(box.height * cos) || 1;
  const at = ((x - box.left - box.width / 2) * sin - (y - box.top - box.height / 2) * cos) / length + 0.5;

  const stops = parts.flatMap((part): { colour: Rgba; at?: number }[] => {
    const name = COLOUR.exec(part)?.[0];
    if (!name) return [];
    const place = /(-?[\d.]+)(%|px)/.exec(part.slice(name.length));
    return [
      { colour: toRgba(name), at: place ? Number(place[1]) / (place[2] === '%' ? 100 : length) : undefined }
    ];
  });
  if (!stops.length) return null;
  stops[0].at ??= 0;
  stops[stops.length - 1].at ??= 1;
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].at !== undefined) continue;
    const next = stops.findIndex((stop, k) => k > i && stop.at !== undefined);
    stops[i].at = stops[i - 1].at! + (stops[next].at! - stops[i - 1].at!) / (next - i + 1);
  }
  const after = stops.findIndex((stop) => stop.at! >= at);
  if (after <= 0) return stops[after < 0 ? stops.length - 1 : 0].colour;
  const [from, to] = [stops[after - 1], stops[after]];
  const part = (at - from.at!) / (to.at! - from.at! || 1);
  return from.colour.map((one, i) => one + (to.colour[i] - one) * part) as Rgba;
}

/** The colour showing at a point of `root`, through translucent layers such as dialog scrims. */
export function colourAt(root: HTMLElement, x: number, y: number): Rgba | null {
  let [r, g, b] = [0, 0, 0];
  let left = 1;
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === root) break;
    if (!root.contains(el)) continue;
    const style = getComputedStyle(el);
    const over = style.backgroundImage.startsWith('linear')
      ? gradientAt(style.backgroundImage, el.getBoundingClientRect(), x, y)
      : null;
    for (const [cr, cg, cb, ca] of over
      ? [over, toRgba(style.backgroundColor)]
      : [toRgba(style.backgroundColor)]) {
      const alpha = ca * Number(style.opacity || 1) * left;
      r += cr * alpha;
      g += cg * alpha;
      b += cb * alpha;
      left -= alpha;
    }
    if (left < 0.02) return [Math.round(r), Math.round(g), Math.round(b), 1];
  }
  return null;
}

/** Whether one gradient lies under both ends of the upper edge, and not a side bar here and a page there. */
export const runsAcross = (surface: DOMRect): boolean => {
  const at = (x: number): Element | undefined =>
    document
      .elementsFromPoint(x, surface.top + 2)
      .find((el) => getComputedStyle(el).backgroundImage.startsWith('linear'));
  const left = at(surface.left + 3);
  return !!left && left === at(surface.right - 3);
};

/** The picture that fills the upper edge of `root` from side to side, if one does. */
export function pictureAt(root: HTMLElement, surface: DOMRect): Picture | undefined {
  for (const el of document.elementsFromPoint(surface.left + 3, surface.top + 2)) {
    if (el === root) return undefined;
    if (!root.contains(el)) continue;
    if (el instanceof HTMLImageElement && el.naturalWidth) {
      const box = el.getBoundingClientRect();
      if (box.width < surface.width * 0.95) return undefined;
      const fit = getComputedStyle(el).objectFit;
      const scale = Math.max(box.width / el.naturalWidth, box.height / el.naturalHeight);
      const [width, height] =
        fit === 'cover' ? [el.naturalWidth * scale, el.naturalHeight * scale] : [box.width, box.height];
      return {
        src: el.currentSrc || el.src,
        width: Math.round(width),
        height: Math.round(height),
        x: Math.round(box.left - surface.left + (box.width - width) / 2),
        y: Math.round(box.top - surface.top + (box.height - height) / 2)
      };
    }
    // Something else that is not see-through lies there.
    if (toRgba(getComputedStyle(el).backgroundColor)[3] > 0.6) return undefined;
  }
  return undefined;
}

export const isDark = ([r, g, b]: Rgba): boolean => (r * 299 + g * 587 + b * 114) / 1000 < 140;
export const css = ([r, g, b]: Rgba): string => `rgb(${r} ${g} ${b})`;
