/** What the editor of Photos does to colours. Pure maths on RGBA bytes; every slider runs from -100 to 100. */
export interface Adjust {
  brightness: number;
  contrast: number;
  white: number;
  highlights: number;
  shadows: number;
  black: number;
  saturation: number;
  warmth: number;
  tint: number;
  /** 0 to 100. */
  pop: number;
  /** 0 to 100. */
  sharpen: number;
  vignette: number;
}
export const NEUTRAL: Adjust = {
  brightness: 0,
  contrast: 0,
  white: 0,
  highlights: 0,
  shadows: 0,
  black: 0,
  saturation: 0,
  warmth: 0,
  tint: 0,
  pop: 0,
  sharpen: 0,
  vignette: 0
};
export const isNeutral = (adjust: Adjust): boolean => Object.values(adjust).every((value) => value === 0);

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** Brightness 0..1 in, brightness 0..1 out. Never turns the order of two tones round. */
export function tone(value: number, a: Adjust): number {
  const low = -a.black * 0.0018;
  const high = 1 - a.white * 0.0024;
  let v = clamp((value - low) / (high - low));
  v = v ** (2 ** (-a.brightness * 0.011));
  v += a.shadows * 0.0095 * v * (1 - v) ** 2;
  v += a.highlights * 0.0095 * (1 - v) * v ** 2;
  const c = a.contrast / 100;
  // An S-curve one way, a flatter line the other.
  v = c >= 0 ? v + c * 0.9 * (v * v * (3 - 2 * v) - v) : 0.5 + (v - 0.5) * (1 + c * 0.6);
  return clamp(v);
}

export interface Channels {
  r: Uint8ClampedArray;
  g: Uint8ClampedArray;
  b: Uint8ClampedArray;
}

/** One table per channel: the tone curve, then warmth and tint as gains. */
export function tables(a: Adjust): Channels {
  const gains = {
    r: 1 + a.warmth * 0.0016 + a.tint * 0.0007,
    g: 1 + a.warmth * 0.0002 - a.tint * 0.0012,
    b: 1 - a.warmth * 0.0022 + a.tint * 0.0007
  };
  const table = (gain: number): Uint8ClampedArray =>
    Uint8ClampedArray.from({ length: 256 }, (_, i) => Math.round(clamp(tone(i / 255, a) * gain) * 255));
  return { r: table(gains.r), g: table(gains.g), b: table(gains.b) };
}

export const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export interface Filter {
  id: string;
  name: string;
  adjust: Partial<Adjust>;
  mono?: boolean;
  /** Mixed in by brightness: shadows and highlights, 0..1 strong. */
  split?: { shadow: [number, number, number]; light: [number, number, number]; amount: number };
}

/** The names Photos uses. What each one does is a setting of the same sliders. */
export const FILTERS: Filter[] = [
  { id: 'none', name: 'Original', adjust: {} },
  { id: 'vivid', name: 'Vivid', adjust: { contrast: 22, saturation: 34, black: -8 } },
  {
    id: 'playa',
    name: 'Playa',
    adjust: { brightness: 14, warmth: 18, saturation: 8, contrast: -8 },
    split: { shadow: [40, 90, 110], light: [255, 226, 190], amount: 0.12 }
  },
  {
    id: 'honey',
    name: 'Honey',
    adjust: { warmth: 46, saturation: 6, contrast: 6 },
    split: { shadow: [70, 40, 10], light: [255, 214, 140], amount: 0.14 }
  },
  {
    id: 'isla',
    name: 'Isla',
    adjust: { brightness: 8, saturation: 14, warmth: -16 },
    split: { shadow: [10, 60, 90], light: [240, 250, 255], amount: 0.12 }
  },
  {
    id: 'desert',
    name: 'Desert',
    adjust: { warmth: 32, saturation: -20, contrast: 10, shadows: 16 },
    split: { shadow: [90, 60, 50], light: [255, 230, 200], amount: 0.16 }
  },
  {
    id: 'clay',
    name: 'Clay',
    adjust: { saturation: -34, warmth: 20, contrast: -6 },
    split: { shadow: [80, 50, 45], light: [245, 225, 210], amount: 0.2 }
  },
  { id: 'palma', name: 'Palma', adjust: { saturation: 18, warmth: 8, tint: -14, contrast: 12 } },
  {
    id: 'blush',
    name: 'Blush',
    adjust: { brightness: 10, tint: 22, saturation: -6, contrast: -4 },
    split: { shadow: [90, 50, 80], light: [255, 228, 232], amount: 0.14 }
  },
  { id: 'alpaca', name: 'Alpaca', adjust: { brightness: 12, saturation: -26, contrast: -14, black: 20 } },
  { id: 'modena', name: 'Modena', adjust: { contrast: 24, warmth: 14, saturation: -8, vignette: 26 } },
  {
    id: 'west',
    name: 'West',
    adjust: { warmth: 26, contrast: 18, saturation: -14, highlights: -14 },
    split: { shadow: [20, 50, 60], light: [255, 220, 170], amount: 0.16 }
  },
  { id: 'metro', name: 'Metro', adjust: { contrast: 30, saturation: -38, warmth: -10, vignette: 14 } },
  {
    id: 'reel',
    name: 'Reel',
    adjust: { black: 26, contrast: -10, saturation: -12 },
    split: { shadow: [30, 40, 90], light: [255, 235, 200], amount: 0.18 }
  },
  { id: 'bazaar', name: 'Bazaar', adjust: { saturation: 28, warmth: 22, contrast: 14, tint: 8 } },
  {
    id: 'ollie',
    name: 'Ollie',
    adjust: { brightness: 6, saturation: -18, warmth: -14, contrast: 8 },
    split: { shadow: [20, 60, 70], light: [235, 245, 240], amount: 0.16 }
  },
  { id: 'onyx', name: 'Onyx', adjust: { contrast: 34, black: -14 }, mono: true },
  { id: 'eiffel', name: 'Eiffel', adjust: { contrast: 8, brightness: 6 }, mono: true },
  { id: 'vogue', name: 'Vogue', adjust: { contrast: 54, black: -20, white: 14 }, mono: true },
  {
    id: 'vista',
    name: 'Vista',
    adjust: { contrast: 14 },
    mono: true,
    split: { shadow: [60, 40, 30], light: [255, 240, 215], amount: 0.35 }
  }
];
export const filterOf = (id: string): Filter => FILTERS.find((filter) => filter.id === id) ?? FILTERS[0];

/** Mean of the square around each pixel, along rows and then columns, on one plane. */
export function blur(plane: Float32Array, width: number, height: number, radius: number): Float32Array {
  const pass = (
    from: Float32Array,
    length: number,
    lines: number,
    step: number,
    jump: number
  ): Float32Array => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line++) {
      const start = line * jump;
      const at = (i: number): number => from[start + Math.min(length - 1, Math.max(0, i)) * step];
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        to[start + i * step] = sum / (2 * radius + 1);
        sum += at(i + radius + 1) - at(i - radius);
      }
    }
    return to;
  };
  return pass(pass(plane, width, height, 1, width), height, width, width, 1);
}

/** Adds what a blurred copy lacks: fine detail with a small radius, depth with a large one. */
function clarify(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radius: number,
  amount: number
): void {
  const plane = new Float32Array(width * height);
  for (let i = 0; i < plane.length; i++) plane[i] = luma(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  const soft = blur(plane, width, height, radius);
  for (let i = 0; i < plane.length; i++) {
    const more = (plane[i] - soft[i]) * amount;
    data[i * 4] += more;
    data[i * 4 + 1] += more;
    data[i * 4 + 2] += more;
  }
}

/** Changes the pixels in place. The filter comes first, the sliders work on its result, as in Photos. */
export function develop(
  image: { data: Uint8ClampedArray; width: number; height: number },
  adjust: Adjust,
  filter: Filter = FILTERS[0],
  strength = 1
): void {
  if (filter.id !== 'none' && strength > 0) {
    const scaled = { ...NEUTRAL };
    for (const [key, value] of Object.entries(filter.adjust)) scaled[key as keyof Adjust] = value * strength;
    colours(image, scaled, filter.mono ? strength : 0, filter.split, strength);
  }
  if (isNeutral(adjust)) return;
  colours(image, adjust, 0, undefined, 0);
  const edge = Math.max(image.width, image.height);
  if (adjust.pop > 0)
    clarify(image.data, image.width, image.height, Math.max(2, Math.round(edge / 45)), adjust.pop / 140);
  if (adjust.sharpen > 0) clarify(image.data, image.width, image.height, 1, adjust.sharpen / 55);
}

function colours(
  { data, width, height }: { data: Uint8ClampedArray; width: number; height: number },
  a: Adjust,
  mono: number,
  split: Filter['split'],
  strength: number
): void {
  const map = tables(a);
  const saturation = (1 + (a.saturation / 100) * (a.saturation > 0 ? 0.9 : 1)) * (1 - mono);
  const mixing = split ? split.amount * strength : 0;
  const [cx, cy] = [(width - 1) / 2, (height - 1) / 2];
  const far = cx * cx + cy * cy || 1;
  for (let y = 0, i = 0; y < height; y++) {
    const dy = (y - cy) ** 2;
    for (let x = 0; x < width; x++, i += 4) {
      let r = map.r[data[i]];
      let g = map.g[data[i + 1]];
      let b = map.b[data[i + 2]];
      const l = luma(r, g, b);
      r = l + (r - l) * saturation;
      g = l + (g - l) * saturation;
      b = l + (b - l) * saturation;
      if (split) {
        const t = l / 255;
        r += (split.shadow[0] + (split.light[0] - split.shadow[0]) * t - r) * mixing;
        g += (split.shadow[1] + (split.light[1] - split.shadow[1]) * t - g) * mixing;
        b += (split.shadow[2] + (split.light[2] - split.shadow[2]) * t - b) * mixing;
      }
      if (a.vignette) {
        const d = ((x - cx) ** 2 + dy) / far;
        const f = 1 - (a.vignette / 100) * 0.85 * d * d;
        if (a.vignette > 0) {
          r *= f;
          g *= f;
          b *= f;
        } else {
          r += (255 - r) * (f - 1);
          g += (255 - g) * (f - 1);
          b += (255 - b) * (f - 1);
        }
      }
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
}

/** What "Enhance" does: spreads the tones of this very picture and lifts what is too dark. */
export function enhance({ data }: { data: Uint8ClampedArray }): Adjust {
  const histogram = new Uint32Array(256);
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    histogram[Math.round(luma(data[i], data[i + 1], data[i + 2]))]++;
    count++;
  }
  const at = (share: number): number => {
    let seen = 0;
    for (let v = 0; v < 256; v++) if ((seen += histogram[v]) >= count * share) return v / 255;
    return 1;
  };
  const [dark, middle, bright] = [at(0.01), at(0.5), at(0.99)];
  const limit = (value: number, most: number): number => Math.round(Math.min(most, Math.max(-most, value)));
  return {
    ...NEUTRAL,
    black: limit(-dark / 0.0018 / 2, 40),
    white: limit((1 - bright) / 0.0024 / 2, 60),
    brightness: limit((0.46 - middle) * 90, 30),
    shadows: middle < 0.4 ? limit((0.4 - middle) * 120, 35) : 0,
    saturation: 10,
    pop: 14
  };
}
