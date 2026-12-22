import cn from 'clsx';
import { os } from '@/os/api';
import css from '../../theme.module.css';
import { vercel } from '../engine/state';

export { css };

/** Classes with the colours of the dashboard. Panels above it live outside its root and need them again. */
export function useTheme(): string {
  const device = os.use((s) => s.theme);
  const chosen = vercel.use((s) => s.theme);
  const dark = (chosen === 'system' ? device : chosen) === 'dark';
  return cn(css.vercel, dark ? cn(css.vercelDark, 'dark') : 'light');
}
