import cn from 'clsx';
import { createSlice } from '@/kernel/slice';
import { os } from '@/os/api';
import css from './theme.module.css';

export const BACKGROUNDS = ['default', 'dim', 'dark'] as const;
export type Background = (typeof BACKGROUNDS)[number];
export const ACCENTS = ['blue', 'yellow', 'pink', 'purple', 'orange', 'green'] as const;
export type Accent = (typeof ACCENTS)[number];
export const ACCENT_HEX: Record<Accent, string> = {
  blue: '#1d9bf0',
  yellow: '#ffd400',
  pink: '#f91880',
  purple: '#7856ff',
  orange: '#ff7a00',
  green: '#00ba7c'
};

export const TEXT_SIZES = ['xs', 's', 'm', 'l', 'xl'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** "Display" in X's settings. `auto` follows the phone: white by day, lights out in dark mode. */
export const display = createSlice('x.display', () => ({
  background: 'auto' as Background | 'auto',
  accent: 'blue' as Accent,
  /** Follow the device in dark mode with this one of X's two dark backgrounds. */
  darkStyle: 'dark' as 'dim' | 'dark',
  textSize: 'm' as TextSize,
  /** Limits the animations of X. */
  still: false,
  /** Videos in the timeline start by themselves. */
  autoplay: true
}));

export function useBackground(): Background {
  const device = os.use((s) => s.theme);
  const { background, darkStyle } = display.use();
  return background === 'auto' ? (device === 'light' ? 'default' : darkStyle) : background;
}

/** Colours, type and selection. Goes on the app root and on everything drawn through an overlay. */
export function useXClass(): string {
  const background = useBackground();
  const { accent, textSize, still } = display.use();
  return cn(css.root, css[background], css[accent], css[`text-${textSize ?? 'm'}`], still && css.still);
}

export const themeClass = (background: Background, accent: Accent): string =>
  cn(css.root, css[background], css[accent]);

export { css as motion };
