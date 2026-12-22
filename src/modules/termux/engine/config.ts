import { containerVolume } from '@/contracts/runtime';
import { bus } from '@/kernel/bus';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { toast } from '@/os/api';
import { themeFrom } from './colors';
import { DEFAULT_EXTRA_KEYS, parseExtraKeys } from './extra-keys';
import { parseProperties } from './properties';
import type { TerminalTheme } from '@/ui/terminal';
import type { ExtraKey } from './extra-keys';

/** The disk Termux lives on; its home is $HOME below. */
export const DISK = containerVolume('phone');
export const HOME = '/data/data/com.termux/files/home';
export const PREFIX = '/data/data/com.termux/files/usr';

export type Shortcut = 'create' | 'next' | 'previous' | 'rename';

/** What ~/.termux/termux.properties, colors.properties and font.ttf ask for. */
export interface TermuxConfig {
  theme: TerminalTheme;
  extraKeys: ExtraKey[][];
  toolbarHeight: number;
  backKey: 'back' | 'escape';
  bell: 'vibrate' | 'beep' | 'ignore';
  cursorStyle: 'block' | 'underline' | 'bar';
  /** ms; 0 for a steady cursor. */
  cursorBlinkRate: number;
  marginX: number;
  marginY: number;
  transcriptRows: number;
  nightMode: 'system' | 'true' | 'false';
  volumeKeys: 'virtual' | 'volume';
  startDirectory: string;
  sessionToasts: boolean;
  hardwareShortcuts: boolean;
  hideKeyboardOnStart: boolean;
  /** The drawer's KEYBOARD button switches the keyboard off for good instead of hiding it. */
  keyboardButtonDisables: boolean;
  openUrlOnTap: boolean;
  shortcuts: Partial<Record<Shortcut, string>>;
  /** Changes with every new ~/.termux/font.ttf; empty for the phone's own font. */
  font: string;
}

const flag = (value: string | undefined, normal: boolean): boolean =>
  value === undefined ? normal : ({ true: true, false: false }[value.trim().toLowerCase()] ?? normal);
const choice = <T extends string>(value: string | undefined, options: readonly [T, ...T[]]): T =>
  options.find((option) => option === value?.trim().toLowerCase()) ?? options[0];
const between = (value: string | undefined, normal: number, min: number, max: number): number => {
  const number = Number(value?.trim() || NaN);
  return number >= min && number <= max ? number : normal;
};
const chord = (value: string | undefined): string | undefined => {
  const [, key] = /^ctrl\s*\+\s*(.)$/.exec(value?.trim().toLowerCase() ?? '') ?? [];
  return key;
};

/** Everything but the font, from the text of the two files. `errors` is what the app shows as a message. */
export function readConfig(
  properties: string,
  colors: string
): { config: Omit<TermuxConfig, 'font'>; errors: string[] } {
  const p = parseProperties(properties);
  const { theme, errors } = themeFrom(parseProperties(colors));
  const style = p['extra-keys-style'];
  const upper = flag(p['extra-keys-text-all-caps'], true);
  let extraKeys: ExtraKey[][];
  try {
    extraKeys = parseExtraKeys(p['extra-keys'] ?? DEFAULT_EXTRA_KEYS, style, upper);
  } catch (error) {
    errors.unshift(
      `Could not load and set the "extra-keys" property from the properties file: ${error instanceof Error ? error.message : String(error)}`
    );
    extraKeys = parseExtraKeys(DEFAULT_EXTRA_KEYS, style, upper);
  }
  return {
    errors,
    config: {
      theme,
      extraKeys,
      toolbarHeight: between(p['terminal-toolbar-height'], 1, 0.4, 3),
      backKey: choice(p['back-key'], ['back', 'escape']),
      bell: choice(p['bell-character'], ['vibrate', 'beep', 'ignore']),
      cursorStyle: choice(p['terminal-cursor-style'], ['block', 'underline', 'bar']),
      cursorBlinkRate: between(p['terminal-cursor-blink-rate'], 0, 100, 2000),
      marginX: between(p['terminal-margin-horizontal'], 3, 0, 100),
      marginY: between(p['terminal-margin-vertical'], 0, 0, 100),
      transcriptRows: between(p['terminal-transcript-rows'], 2000, 100, 50_000),
      nightMode: choice(p['use-black-ui'] === undefined ? p['night-mode'] : p['use-black-ui'], [
        'system',
        'true',
        'false'
      ]),
      volumeKeys: choice(p['volume-keys'], ['virtual', 'volume']),
      startDirectory: p['default-working-directory']?.startsWith('/') ? p['default-working-directory'] : HOME,
      sessionToasts: !flag(p['disable-terminal-session-change-toast'], false),
      hardwareShortcuts: !flag(p['disable-hardware-keyboard-shortcuts'], false),
      hideKeyboardOnStart: flag(p['hide-soft-keyboard-on-startup'], false),
      keyboardButtonDisables: p['soft-keyboard-toggle-behaviour'] === 'enable/disable',
      openUrlOnTap: flag(p['terminal-onclick-url-open'], false),
      shortcuts: {
        create: chord(p['shortcut.create-session']),
        next: chord(p['shortcut.next-session']),
        previous: chord(p['shortcut.previous-session']),
        rename: chord(p['shortcut.rename-session'])
      }
    }
  };
}

/** Follows the files, so it is not saved with the world. */
export const config = createSlice<TermuxConfig>(
  'termux.config',
  () => ({ ...readConfig('', '').config, font: '' }),
  { persist: false }
);

/** The first of these that exists counts, as in the app. */
const PROPERTY_FILES = [`${HOME}/.termux/termux.properties`, `${HOME}/.config/termux/termux.properties`];
const FONT = `${HOME}/.termux/font.ttf`;

async function read(paths: string[]): Promise<string> {
  for (const path of paths) {
    const text = await vfs.readText(DISK, path).catch(() => null);
    if (text !== null) return text;
  }
  return '';
}

async function loadFont(): Promise<string> {
  const stat = await vfs.stat(DISK, FONT);
  if (!stat?.size) return '';
  const family = `Termux font ${stat.mtime}`;
  const bytes = await vfs.read(DISK, FONT);
  const face = await new FontFace(family, bytes.slice().buffer).load();
  document.fonts.add(face);
  return family;
}

export async function loadConfig(): Promise<void> {
  const [properties, colors] = await Promise.all([
    read(PROPERTY_FILES),
    read([`${HOME}/.termux/colors.properties`])
  ]);
  const result = readConfig(properties, colors);
  const font = await loadFont().catch(() => {
    result.errors.push('Could not load ~/.termux/font.ttf');
    return '';
  });
  config.set(() => ({ ...result.config, font }));
  for (const error of result.errors.slice(0, 2)) toast(error);
}

export const watchConfig = (): (() => void) => {
  void loadConfig();
  return bus.on('termux.reloadSettings', () => void loadConfig());
};
