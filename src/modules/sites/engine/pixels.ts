/* What a designer does to a partner's logo before it goes into the row. Pure functions on RGBA pixels. */

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export type Rgb = [number, number, number];

const at = ({ width }: Pixels, x: number, y: number): number => (y * width + x) * 4;
const near = (a: ArrayLike<number>, b: Rgb): number =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/** Colour of an opaque, even background, or null when there is none. */
export function backdrop(image: Pixels): Rgb | null {
  const { data, width, height } = image;
  const rim: number[] = [];
  for (let x = 0; x < width; x += Math.max(1, width >> 5))
    rim.push(at(image, x, 0), at(image, x, height - 1));
  for (let y = 0; y < height; y += Math.max(1, height >> 5))
    rim.push(at(image, 0, y), at(image, width - 1, y));
  if (rim.filter((i) => data[i + 3] > 200).length < rim.length * 0.9) return null;
  const color: Rgb = [data[rim[0]], data[rim[0] + 1], data[rim[0] + 2]];
  return rim.filter((i) => near(data.subarray(i, i + 3), color) < 26).length > rim.length * 0.86
    ? color
    : null;
}

/** Makes an even background transparent, keeping soft edges. */
export function withoutBackdrop(image: Pixels): Pixels {
  const color = backdrop(image);
  if (!color) return image;
  const data = new Uint8ClampedArray(image.data);
  for (let i = 0; i < data.length; i += 4) {
    const distance = near(data.subarray(i, i + 3), color);
    data[i + 3] = Math.round(data[i + 3] * Math.min(1, Math.max(0, (distance - 14) / 60)));
  }
  const kept = { ...image, data };
  // A picture that was nothing but its background is better left alone.
  return coverage(kept) < 0.004 ? image : kept;
}

export const coverage = ({ data }: Pixels): number => {
  let seen = 0;
  for (let i = 3; i < data.length; i += 4) seen += data[i] / 255;
  return seen / (data.length / 4);
};

/** The rectangle that holds everything visible. */
export function bounds(image: Pixels): { x: number; y: number; width: number; height: number } | null {
  const { data, width, height } = image;
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (data[at(image, x, y) + 3] > 24) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** Mean colour of what is visible, and whether it is all one shade. */
export function tone(image: Pixels): { color: Rgb; mono: boolean; colourful: number } | null {
  const { data } = image;
  const sum = [0, 0, 0];
  let weight = 0;
  let vivid = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    if (alpha < 0.3) continue;
    for (const c of [0, 1, 2]) sum[c] += data[i + c] * alpha;
    vivid +=
      (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])) * alpha;
    weight += alpha;
  }
  if (weight < 4) return null;
  const color = sum.map((value) => Math.round(value / weight)) as Rgb;
  const colourful = vivid / weight / 255;
  let spread = 0;
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 200) spread += near(data.subarray(i, i + 3), color) / 255;
  return { color, mono: colourful < 0.12 && spread / weight < 0.22, colourful };
}

/**
 * One colour, shape by transparency. Light areas inside a filled mark become holes, so that a white letter on a black
 * tile is still a letter.
 */
export function inOneColour(image: Pixels, color: Rgb): Pixels {
  const data = new Uint8ClampedArray(image.data);
  const luminance = (i: number): number =>
    (image.data[i] * 299 + image.data[i + 1] * 587 + image.data[i + 2] * 114) / 1000;
  let dark = 255;
  let light = 0;
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 200) {
      dark = Math.min(dark, luminance(i));
      light = Math.max(light, luminance(i));
    }
  // Which end is the ink: the shade most of the mark has.
  const middle = (dark + light) / 2;
  let ink = 0;
  let total = 0;
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] > 200) {
      total++;
      if (luminance(i) <= middle) ink++;
    }
  const darkInk = ink >= total / 2;
  const contrast = light - dark;
  for (let i = 0; i < data.length; i += 4) {
    if (contrast > 110) {
      const part = (luminance(i) - dark) / contrast;
      const solid = darkInk ? 1 - part : part;
      data[i + 3] = Math.round(data[i + 3] * Math.min(1, Math.max(0, (solid - 0.15) / 0.55)));
    }
    [data[i], data[i + 1], data[i + 2]] = color;
  }
  return { ...image, data };
}

export const rgbOf = (css: string): Rgb | null => {
  const parts = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css);
  return parts ? [Number(parts[1]), Number(parts[2]), Number(parts[3])] : null;
};

const lightOf = (color: string): number => {
  const [r, g, b] = rgbOf(color) ?? [255, 255, 255];
  return (r * 299 + g * 587 + b * 114) / 1000;
};
/** The colour of the page's text where it can be read on this ground, else plain white or black. */
export const inkOn = (ground: string, text: string): string =>
  Math.abs(lightOf(text) - lightOf(ground)) >= 90
    ? text
    : lightOf(ground) < 128
      ? 'rgb(255, 255, 255)'
      : 'rgb(17, 17, 17)';

export const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
};
