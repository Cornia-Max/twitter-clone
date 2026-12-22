import { os } from '@/os/api';
import { getWallpaper } from '@/os/wallpapers';
import type { CSSProperties } from 'react';

/**
 * Material 3 colour roles as CSS variables. Accents come from the wallpaper, as Android does it; surfaces are the
 * neutral ones of Android 16's Settings and setup wizard.
 */
export function materialVars(wallpaper: string, theme: 'dark' | 'light'): CSSProperties {
  const [accent, onAccent] = getWallpaper(wallpaper).accent[theme];
  const roles =
    theme === 'dark'
      ? {
          bg: '#111318',
          card: '#1f2127',
          raised: '#2b2d34',
          text: '#e3e2e9',
          sub: '#c4c6d0',
          line: '#8e9099',
          hair: '#43474f',
          error: '#ffb4ab',
          'error-box': '#5c1a16',
          'on-error-box': '#ffdad6',
          tonal: `color-mix(in oklab, ${accent} 26%, #1f2127)`,
          'on-tonal': `color-mix(in oklab, ${accent} 45%, #ffffff)`
        }
      : {
          bg: '#efeff6',
          card: '#fcfbff',
          raised: '#ffffff',
          text: '#1a1b21',
          sub: '#44464f',
          line: '#74777f',
          hair: '#c4c6d0',
          error: '#ba1a1a',
          'error-box': '#ffdad6',
          'on-error-box': '#410002',
          tonal: `color-mix(in oklab, ${accent} 20%, #ffffff)`,
          'on-tonal': `color-mix(in oklab, ${accent} 65%, #000000)`
        };
  return Object.fromEntries(
    Object.entries({ ...roles, accent, 'on-accent': onAccent }).map(([name, value]) => [`--m-${name}`, value])
  ) as CSSProperties;
}

export const useMaterial = (): CSSProperties => {
  const { wallpaper, theme } = os.use((s) => ({ wallpaper: s.wallpaper, theme: s.theme }));
  return materialVars(wallpaper, theme);
};
