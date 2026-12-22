import { rng } from '@/kernel/rng';
import { canvasOf } from './files';
import { parseColour } from './colour';
import type { Rgb } from './colour';

/* What a designer does to a found picture before it goes into a layout: print it in one ink, in dots, in two colours. */

export const PRINTS = ['ink', 'halftone', 'photocopy', 'duotone', 'mono'] as const;
export type Print = (typeof PRINTS)[number];
export const isPrint = (value: string | null): value is Print => PRINTS.includes(value as Print);

/** 0 (black) to 1 (white) per pixel, stretched so that the paper is white and the darkest parts are black. */
function tones(data: Uint8ClampedArray): Float32Array {
  const grey = new Float32Array(data.length / 4);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < grey.length; i++) {
    const v = (0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]) / 255;
    grey[i] = v;
    histogram[Math.min(255, Math.floor(v * 255))]++;
  }
  const at = (share: number): number => {
    let left = share * grey.length;
    for (let v = 0; v < 256; v++) if ((left -= histogram[v]) <= 0) return v / 255;
    return 1;
  };
  const [black, white] = [at(0.03), at(0.9)];
  const range = Math.max(white - black, 0.08);
  return grey.map((v) => Math.min(Math.max((v - black) / range, 0), 1));
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
];

/**
 * `source` is already cut to the size it has in the layout. 'ink', 'halftone' and 'photocopy' leave the paper
 * transparent, so that whatever lies underneath shows through.
 */
export function print(
  source: HTMLCanvasElement,
  how: Print,
  { ink = '#141413', paper = '#F4F1EA', dot = 7 }: { ink?: string; paper?: string; dot?: number }
): HTMLCanvasElement {
  const { width, height } = source;
  const context = source.getContext('2d', { willReadFrequently: true })!;
  const image = context.getImageData(0, 0, width, height);
  const light = tones(image.data);
  const dark = parseColour(ink)?.rgb ?? [20, 20, 19];
  const bright = parseColour(paper)?.rgb ?? [244, 241, 234];
  const { canvas, context: out } = canvasOf(width, height);

  if (how === 'halftone') {
    // Rows of dots at 45 degrees, each as large as its spot is dark.
    const step = Math.max(3, dot);
    const reach = Math.ceil((width + height) / step);
    const [cos, sin] = [Math.SQRT1_2, Math.SQRT1_2];
    out.fillStyle = `rgb(${dark.map(Math.round).join(' ')})`;
    out.beginPath();
    for (let row = -reach; row <= reach; row++)
      for (let column = -reach; column <= reach; column++) {
        const x = (column * cos - row * sin) * step + width / 2;
        const y = (column * sin + row * cos) * step + height / 2;
        if (x < -step || y < -step || x > width + step || y > height + step) continue;
        const px = Math.min(Math.max(Math.round(x), 0), width - 1);
        const py = Math.min(Math.max(Math.round(y), 0), height - 1);
        const radius = Math.sqrt(1 - light[py * width + px]) * step * 0.72;
        if (radius < 0.35) continue;
        out.moveTo(x + radius, y);
        out.arc(x, y, radius, 0, Math.PI * 2);
      }
    out.fill();
    return canvas;
  }

  const random = rng(`${how}${width}${height}`);
  const result = out.createImageData(width, height);
  for (let i = 0; i < light.length; i++) {
    const v = light[i];
    let colour = dark;
    let alpha = 1;
    if (how === 'mono') colour = [v * 255, v * 255, v * 255];
    else if (how === 'duotone') colour = mix(dark, bright, v);
    else if (how === 'ink') alpha = Math.min(1, (1 - v) ** 1.35 * 1.25);
    else {
      const edge = 0.52 + (random.next() - 0.5) * 0.34;
      alpha = Math.min(Math.max((edge - v) * 5 + 0.5, 0), 1);
    }
    result.data.set([colour[0], colour[1], colour[2], alpha * 255], i * 4);
  }
  out.putImageData(result, 0, 0);
  return canvas;
}

/* --------------------------------------------------- surfaces --------------------------------------------------- */

export const SURFACES = ['grain', 'paper', 'crumpled'] as const;
export type Surface = (typeof SURFACES)[number];
const SIZE: Record<Surface, number> = { grain: 180, paper: 320, crumpled: 720 };
const tiles = new Map<Surface, string>();

/** Smooth random hills, 0 to 1, that continue at the opposite edge. */
function hills(size: number, cell: number, random: () => number): (x: number, y: number) => number {
  const n = Math.round(size / cell);
  const at = Float32Array.from({ length: n * n }, random);
  const soft = (t: number): number => t * t * (3 - 2 * t);
  return (x, y) => {
    const [u, v] = [x / cell, y / cell];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [soft(u - i), soft(v - j)];
    const get = (p: number, q: number): number => at[(q % n) * n + (p % n)];
    const top = get(i, j) * (1 - a) + get(i + 1, j) * a;
    const low = get(i, j + 1) * (1 - a) + get(i + 1, j + 1) * a;
    return top * (1 - b) + low * b;
  };
}

/** One tile of a surface. Film grain is transparent in between, the papers are white with grey shadows. */
export function surface(kind: Surface): string {
  const known = tiles.get(kind);
  if (known) return known;
  const size = SIZE[kind];
  const { canvas, context } = canvasOf(size, size);
  const tile = context.createImageData(size, size);
  const source = rng(kind);
  const random = (): number => source.next();
  if (kind === 'grain')
    for (let i = 0; i < size * size; i++) {
      const v = random();
      const tone = v < 0.5 ? 0 : 255;
      tile.data.set([tone, tone, tone, Math.abs(v - 0.5) * 2 * 150], i * 4);
    }
  else {
    const [fine, middle, wide] = [hills(size, 2, random), hills(size, 5, random), hills(size, 80, random)];
    const folds = [180, 90, 45].map((cell) => hills(size, cell, random));
    // Folds are where two hills meet.
    const height = (x: number, y: number): number =>
      folds.reduce((sum, hill, i) => sum + Math.abs(hill(x % size, y % size) * 2 - 1) * [46, 22, 9][i], 0);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        let tone = 255 - (fine(x, y) * 13 + middle(x, y) * 9 + wide(x, y) * 7);
        if (kind === 'crumpled') {
          const slope = height(x + 2, y + 2) - height(x, y);
          tone = Math.min(255, tone - 6 - Math.max(-14, Math.min(slope * 9, 64)));
        }
        tile.data.set([tone, tone, tone, 255], (y * size + x) * 4);
      }
  }
  context.putImageData(tile, 0, 0);
  const url = canvas.toDataURL(kind === 'grain' ? 'image/png' : 'image/webp', 0.8);
  tiles.set(kind, url);
  return url;
}
