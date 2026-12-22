import cn from 'clsx';
import { createSlice } from '@/kernel/slice';
import css from './theme.module.css';

export { css };

export const look = createSlice('spheron_look', () => ({
  theme: 'dark' as 'dark' | 'light',
  /** Sidebar reduced to its icons. */
  narrow: false
}));
const classOf = (theme: 'dark' | 'light'): string => cn(css.vars, theme === 'dark' && css.dark, theme);

/** Colours and mode of the console, for its root and for every panel that opens above it. */
export const useTheme = (): string => look.use((s) => classOf(s.theme));
export const toggleTheme = (): void =>
  look.set((s) => void (s.theme = s.theme === 'dark' ? 'light' : 'dark'));
