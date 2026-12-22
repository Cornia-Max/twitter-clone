/* The lab's colour, and the tones the site mixes from it. */

const channels = (hex: string): number[] => {
  const [, digits] = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim()) ?? [];
  if (!digits) return [128, 128, 128];
  const long = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
  return [0, 2, 4].map((at) => parseInt(long.slice(at, at + 2), 16));
};

/** The same colour with `points` more lightness (HSL, of 100). */
export function lighter(hex: string, points: number): string {
  const [r, g, b] = channels(hex).map((value) => value / 255);
  const high = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const spread = high - low;
  const lightness = (high + low) / 2;
  const saturation = spread ? spread / (1 - Math.abs(2 * lightness - 1)) : 0;
  const hue = !spread
    ? 0
    : high === r
      ? ((g - b) / spread + 6) % 6
      : high === g
        ? (b - r) / spread + 2
        : (r - g) / spread + 4;
  const target = Math.min(1, Math.max(0, lightness + points / 100));
  const reach = saturation * Math.min(target, 1 - target);
  const channel = (offset: number): string => {
    const k = (offset + hue * 2) % 12;
    const value = target - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const part = value / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Text on this colour: white unless it would be too faint. */
export const textOn = (hex: string): 'white' | 'black' =>
  1.05 / (luminance(hex) + 0.05) >= 2 ? 'white' : 'black';

export type Pattern = 'checkered' | 'crosshatch';
const SECOND: Record<Pattern, { onDark: number; onLight: number }> = {
  checkered: { onDark: 12, onLight: -3 },
  crosshatch: { onDark: 18, onLight: -8 }
};
/** The second colour of a pattern. */
export const secondTone = (hex: string, pattern: Pattern): string =>
  lighter(hex, SECOND[pattern][luminance(hex) > 0.5 ? 'onLight' : 'onDark']);
