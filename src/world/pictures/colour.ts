export type Rgb = [r: number, g: number, b: number];

export const hex = (colour: Rgb): string =>
  `#${colour
    .map((c) =>
      Math.round(Math.min(Math.max(c, 0), 255))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')
    .toUpperCase()}`;

/** Reads '#abc', '#aabbcc' and 'rgb(1 2 3 / 0.5)' as browsers write them. */
export function parseColour(value: string): { rgb: Rgb; alpha: number } | null {
  const short = /^#([\da-f])([\da-f])([\da-f])$/i.exec(value.trim());
  const long = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value.trim());
  if (short) return { rgb: [short[1], short[2], short[3]].map((c) => parseInt(c + c, 16)) as Rgb, alpha: 1 };
  if (long) return { rgb: [long[1], long[2], long[3]].map((c) => parseInt(c, 16)) as Rgb, alpha: 1 };
  if (!/^rgb/i.test(value)) return null;
  const numbers = (value.match(/[\d.]+/g) ?? []).map(Number);
  return numbers.length >= 3 ? { rgb: numbers.slice(0, 3) as Rgb, alpha: numbers[3] ?? 1 } : null;
}

export function luminance([r, g, b]: Rgb): number {
  const [x, y, z] = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * x + 0.7152 * y + 0.0722 * z;
}

/** 1 (the same) to 21 (black on white). */
export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Roughly how different two colours look; under 30 most people call them the same. */
const distance = (a: Rgb, b: Rgb): number =>
  Math.sqrt(2 * (a[0] - b[0]) ** 2 + 4 * (a[1] - b[1]) ** 2 + 3 * (a[2] - b[2]) ** 2) / 1.7;

const vividness = ([r, g, b]: Rgb): number => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;

export interface Tone {
  colour: string;
  /** 0..1 of the area */
  share: number;
}

/** The colours a picture is made of: the large areas, and the small vivid ones that make its look. */
export function paletteOf(pixels: ArrayLike<number>): Tone[] {
  const boxes = new Map<number, { sum: Rgb; n: number }>();
  let all = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const box = boxes.get(key) ?? { sum: [0, 0, 0], n: 0 };
    box.sum[0] += r;
    box.sum[1] += g;
    box.sum[2] += b;
    box.n++;
    all++;
    boxes.set(key, box);
  }
  const tones: { rgb: Rgb; n: number }[] = [];
  const sorted = [...boxes.values()].sort((a, b) => b.n - a.n).slice(0, 400);
  for (const { sum, n } of sorted) {
    const rgb = sum.map((c) => c / n) as Rgb;
    const near = tones.find((tone) => distance(tone.rgb, rgb) < 34);
    if (near) near.n += n;
    else if (tones.length < 40) tones.push({ rgb, n });
  }
  const large = tones.sort((a, b) => b.n - a.n).slice(0, 4);
  const vivid = tones
    .filter((tone) => !large.includes(tone) && tone.n / all > 0.003 && vividness(tone.rgb) > 0.3)
    .sort((a, b) => b.n * vividness(b.rgb) - a.n * vividness(a.rgb))
    .slice(0, 3);
  return [...large.filter(({ n }) => n / all > 0.01), ...vivid]
    .sort((a, b) => b.n - a.n)
    .map(({ rgb, n }) => ({ colour: hex(rgb), share: n / all }));
}
