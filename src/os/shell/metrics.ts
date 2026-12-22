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
  /** Diameter of an app icon. */
  icon: number;
  /** A real phone held sideways: little height, so the launcher drops labels and the search bar. */
  short?: boolean;
  /** Setting up: the system is not usable yet. */
  setup?: boolean;
  /** The apps are still being loaded: there is the lock screen, and `Starting` behind it. */
  starting?: boolean;
}

export const TASKBAR = 56;

const ICON = 58;
/** Five icons in a row leave some air between them, on a narrow phone and with everything set larger too. */
export const iconFor = (width: number): number => Math.min(ICON, Math.round(((width - 24) / 5) * 0.76));

interface Bottom {
  /** The keyboard of a real phone is up, and takes the place of everything at the bottom. */
  typing?: boolean;
  /** Back, Home and Recents as buttons instead of the pill. */
  buttons?: boolean;
}

export function metricsFor(
  view: Metrics['view'],
  handheld: boolean,
  { typing, buttons }: Bottom = {}
): Metrics {
  if (view === 'full')
    return { view, handheld, statusBar: '34px', navBar: '0px', appBottom: '0px', icon: ICON };
  if (view === 'wide')
    return { view, handheld, statusBar: '32px', navBar: '0px', appBottom: `${TASKBAR}px`, icon: ICON };
  const strip = buttons ? 48 : handheld ? 20 : 24;
  // An iPhone started from its home screen draws its own line into this area; the pill stays above it.
  const navBar = typing
    ? '0px'
    : handheld
      ? `calc(${strip}px + env(safe-area-inset-bottom) * 0.8)`
      : `${strip}px`;
  const statusBar = handheld ? 'calc(30px + env(safe-area-inset-top))' : '46px';
  return { view, handheld, statusBar, navBar, appBottom: navBar, icon: ICON };
}

export const MetricsContext = createContext<Metrics>(metricsFor('phone', false));
export const useMetrics = (): Metrics => useContext(MetricsContext);
