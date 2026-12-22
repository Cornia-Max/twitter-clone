import { createContext, useContext } from 'react';

/** How the display is divided at the moment. Heights are CSS lengths because of `env(safe-area-inset-*)`. */
export interface Metrics {
  view: 'phone' | 'wide' | 'full';
  /** Running on a real phone: no frame, no controls beside it. */
  handheld: boolean;
  statusBar: string;
  /** Strip with the gesture pill. */
  navBar: string;
  /** What an app window leaves free at the bottom: the pill, or the taskbar. */
  appBottom: string;
  /** A real phone held sideways: little height, so the launcher drops labels and the search bar. */
  short?: boolean;
  /** Setting up: the system is not usable yet. */
  setup?: boolean;
}

export const TASKBAR = 56;

export function metricsFor(view: Metrics['view'], handheld: boolean): Metrics {
  if (view === 'full') return { view, handheld, statusBar: '34px', navBar: '0px', appBottom: '0px' };
  if (view === 'wide') return { view, handheld, statusBar: '32px', navBar: '0px', appBottom: `${TASKBAR}px` };
  if (!handheld) return { view, handheld, statusBar: '46px', navBar: '24px', appBottom: '24px' };
  const navBar = 'calc(20px + env(safe-area-inset-bottom) * 0.6)';
  return { view, handheld, statusBar: 'calc(30px + env(safe-area-inset-top))', navBar, appBottom: navBar };
}

export const MetricsContext = createContext<Metrics>(metricsFor('phone', false));
export const useMetrics = (): Metrics => useContext(MetricsContext);
