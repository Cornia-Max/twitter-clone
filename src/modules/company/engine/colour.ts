/** Colours taken out of a logo, and what can be read on them. */

type Rgb = [number, number, number];

export const rgbOf = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
export const hexOf = (rgb: number[]): string =>
  `#${rgb
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`;

export function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
export const mix = (a: string, b: string, share: number): string => {
  const [from, to] = [rgbOf(a), rgbOf(b)];
  return hexOf(from.map((v, i) => v + (to[i] - v) * share));
};

export const INK = '#15181d';
export const PAPER = '#ffffff';
/** Text on a ground of this colour. White is kept a little longer than the numbers ask for: it is what logos do. */
export const textOn = (hex: string): string => (contrast(hex, PAPER) >= 2.9 ? PAPER : INK);

/** The nearest shade of a colour that can be read on `ground`. */
export function legible(hex: string, ground: string, wanted = 4.5): string {
  const towards = luminance(ground) > 0.4 ? INK : PAPER;
  for (let share = 0; share < 1; share += 0.08) {
    const shade = mix(hex, towards, share);
    if (contrast(shade, ground) >= wanted) return shade;
  }
  return towards;
}

/** For companies without a picture: strong grounds that carry a white letter. */
const GROUNDS = [
  '#1f5fe0',
  '#0f7b5f',
  '#d1432f',
  '#5a3fd0',
  '#0b7690',
  '#b83a78',
  '#93600a',
  '#2c6e35',
  '#8a3ab0',
  '#33475e'
];
export function groundFor(name: string): string {
  let sum = 7;
  for (const c of name.trim().toLowerCase()) sum = (sum * 31 + c.charCodeAt(0)) % 9973;
  return GROUNDS[sum % GROUNDS.length];
}

/** The colour people would name if asked for that of a logo. Black and white ones answer with ink. */
export function colourOf(pixels: Uint8ClampedArray): string {
  const buckets = new Map<number, { weight: number; sum: Rgb }>();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const high = Math.max(r, g, b);
    const spread = high - Math.min(r, g, b);
    // Pale, dark and grey tones are paper, ink and shadow.
    if (spread < 36 || high < 50) continue;
    const hue =
      high === r ? ((g - b) / spread + 6) % 6 : high === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    const key = Math.round(hue * 4) % 24;
    const bucket = buckets.get(key) ?? { weight: 0, sum: [0, 0, 0] };
    const weight = spread / high;
    bucket.weight += weight;
    bucket.sum = [bucket.sum[0] + r * weight, bucket.sum[1] + g * weight, bucket.sum[2] + b * weight];
    buckets.set(key, bucket);
  }
  const [best] = [...buckets.values()].sort((a, b) => b.weight - a.weight);
  if (!best || best.weight < pixels.length / 4 / 200) return '#262b33';
  return hexOf(best.sum.map((v) => v / best.weight));
}

/** Whether a picture with a see-through ground needs a dark one behind it. */
export function isLight(pixels: Uint8ClampedArray): boolean {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    sum += 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
    count++;
  }
  return count > 0 && sum / count > 205;
}
