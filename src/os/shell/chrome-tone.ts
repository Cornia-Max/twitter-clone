import { createSlice } from '@/kernel/slice';

type Rgba = [number, number, number, number];

/** What the bars look like over each open app: colours read from the app's own edges, so it looks edge-to-edge. */
export const tones = createSlice(
  'osTones',
  () => ({
    byApp: {} as Record<string, { top: string; bottom: string; lightIcons: boolean; lightPill: boolean }>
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

/** The colour showing at a point of `root`, through translucent layers such as dialog scrims. */
export function colourAt(root: HTMLElement, x: number, y: number): Rgba | null {
  let [r, g, b] = [0, 0, 0];
  let left = 1;
  for (const el of document.elementsFromPoint(x, y)) {
    if (el === root) break;
    if (!root.contains(el)) continue;
    const style = getComputedStyle(el);
    const [cr, cg, cb, ca] = toRgba(style.backgroundColor);
    const alpha = ca * Number(style.opacity || 1) * left;
    r += cr * alpha;
    g += cg * alpha;
    b += cb * alpha;
    left -= alpha;
    if (left < 0.02) return [Math.round(r), Math.round(g), Math.round(b), 1];
  }
  return null;
}

export const isDark = ([r, g, b]: Rgba): boolean => (r * 299 + g * 587 + b * 114) / 1000 < 140;
export const css = ([r, g, b]: Rgba): string => `rgb(${r} ${g} ${b})`;
