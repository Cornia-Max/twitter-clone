import { createContext, useContext } from 'react';
import type { SurfaceProps } from '@/contracts/module';

/** `narrow` is the phone, `rail` a tablet with icons on the left, `full` the three-column desktop site. */
export type XLayout = 'narrow' | 'rail' | 'full';

/** Deliberately without the path: every post on screen reads this, and none of them cares where the player is. */
export interface XNav extends Pick<SurfaceProps, 'surface' | 'navigate'> {
  layout: XLayout;
  /** One step back inside X, or home when this screen was opened from outside. */
  close: () => void;
  /** What scrolls this screen; lists virtualise against it. */
  scroller: HTMLElement | null;
  /** Remembers where a list was, so Back finds it again. */
  memory: ScreenMemory;
}

export interface ScreenMemory {
  key: string;
  read: () => ScreenState | undefined;
  write: (state: Partial<ScreenState>) => void;
}
export interface ScreenState {
  top: number;
  list?: unknown;
}

const NavContext = createContext<XNav | null>(null);
export const NavProvider = NavContext.Provider;

export function useNav(): XNav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('useNav outside of X');
  return nav;
}
