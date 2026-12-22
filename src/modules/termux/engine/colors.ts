import { XTERM_COLORS } from '@/ui/terminal';
import type { TerminalTheme } from '@/ui/terminal';

const SLOTS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite'
] as const;

/** '#rgb', '#rrggbb' or X11's 'rgb:ff/ff/ff', as a CSS colour. */
export function parseColor(value: string): string | null {
  const text = value.trim();
  const [, hex] = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{9}|[0-9a-f]{12})$/i.exec(text) ?? [];
  const parts = hex
    ? [0, 1, 2].map((i) => hex.slice((i * hex.length) / 3, ((i + 1) * hex.length) / 3))
    : (/^rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})$/i.exec(text)?.slice(1) ?? null);
  if (!parts) return null;
  const byte = (part: string): string =>
    Math.round((parseInt(part, 16) / (16 ** part.length - 1)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${parts.map(byte).join('')}`;
}

export const brightness = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.sqrt(0.241 * r * r + 0.691 * g * g + 0.068 * b * b);
};

/** ~/.termux/colors.properties over the default colours. Unknown names and unreadable values are reported. */
export function themeFrom(properties: Record<string, string>): { theme: TerminalTheme; errors: string[] } {
  const theme: TerminalTheme = { ...XTERM_COLORS };
  const errors: string[] = [];
  const extended: string[] = [];
  let cursor = false;
  for (const [key, value] of Object.entries(properties)) {
    const color = parseColor(value);
    const index = Number(/^color(\d{1,3})$/.exec(key)?.[1] ?? NaN);
    if (!color) errors.push(`Property '${key}' has invalid color: '${value}'`);
    else if (key === 'foreground' || key === 'background') theme[key] = color;
    else if (key === 'cursor') {
      theme.cursor = color;
      cursor = true;
    } else if (index < 16) theme[SLOTS[index]] = color;
    else if (index < 256) extended[index - 16] = color;
    else errors.push(`Invalid property: '${key}'`);
  }
  // A white cursor would vanish on a light background.
  if (!cursor && brightness(theme.background ?? '#000000') >= 130) theme.cursor = '#000000';
  theme.cursorAccent = theme.background;
  // Selected text is inverted.
  theme.selectionBackground = theme.selectionInactiveBackground = theme.foreground;
  theme.selectionForeground = theme.background;
  if (extended.length) theme.extendedAnsi = Array.from(extended, (color, i) => color ?? defaultColor(i + 16));
  return { theme, errors };
}

/** The 6x6x6 cube and the 24 greys of every 256-colour terminal. */
function defaultColor(index: number): string {
  const hex = (level: number): string => level.toString(16).padStart(2, '0');
  if (index >= 232) return `#${hex(8 + (index - 232) * 10).repeat(3)}`;
  const at = index - 16;
  const level = (n: number): string => hex(n ? 55 + n * 40 : 0);
  return `#${level(Math.floor(at / 36))}${level(Math.floor(at / 6) % 6)}${level(at % 6)}`;
}
