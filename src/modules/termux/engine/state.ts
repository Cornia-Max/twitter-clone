import { createSlice } from '@/kernel/slice';

export type LogLevel = 'Off' | 'Normal' | 'Debug' | 'Verbose';

/** The app's own preferences, which survive a restart of the phone. */
export const prefs = createSlice('termux', () => ({
  /** The bootstrap packages are unpacked. */
  bootstrapped: false,
  fontSize: 0,
  toolbar: true,
  keepScreenOn: false,
  softKeyboard: true,
  softKeyboardOnlyWithoutHardware: false,
  marginAdjustment: true,
  logLevel: 'Normal' as LogLevel,
  keyLogging: false,
  pluginErrors: true,
  crashReports: true,
  /** Android asks no more than twice. */
  storage: 'ask' as 'ask' | 'granted' | 'denied',
  storageRefusals: 0
}));

/** Font sizes move in steps of 2 px of a 2.625 dp screen, as pinching does. */
const DENSITY = 2.625;
const DEFAULT_PX = 32;
const clampFont = (px: number): number => Math.max(Math.round(4 * DENSITY), Math.min(256, px));

export const fontSizeOf = (saved: number): number => (saved || DEFAULT_PX) / DENSITY;

export function changeFontSize(steps: number): void {
  prefs.set((s) => void (s.fontSize = clampFont((s.fontSize || DEFAULT_PX) + steps * 2)));
}

export interface OpenSession {
  /** Id of the terminal session behind it. */
  id: string;
  name: string;
  failsafe: boolean;
  /** Set when the program ended with an error; the window stays until Enter. */
  ended?: { failed: boolean };
}

/** What the background service holds while the app runs. Gone when the phone restarts, like the processes. */
export const service = createSlice(
  'termux.service',
  () => ({
    sessions: [] as OpenSession[],
    current: null as string | null,
    wakeLock: false,
    /** A program waits for Android's storage permission. */
    asksStorage: null as string | null
  }),
  { persist: false }
);
