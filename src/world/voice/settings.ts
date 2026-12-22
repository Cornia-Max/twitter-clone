import { createSlice } from '@/kernel/slice';

/** How the player talks and listens, the same in every app that has voices. */
export const voiceSettings = createSlice('voice', () => ({
  /** Off: the player types what they say. */
  microphone: true,
  /** Whether the microphone stays open while others talk. 'auto': where the browser does not hear its own voices. */
  interrupt: 'auto' as 'auto' | 'on' | 'off',
  /** What the player speaks, as the browser's speech service names it. Empty: English as the browser has it. */
  language: '',
  /** What is said on the phone, as text on the screen. */
  captions: true,
  /** The player has read where their words go. */
  told: false
}));

/** What it is called, when it is not English. */
export function foreignLanguage(): string | undefined {
  const tag = spokenLanguage();
  return /^en\b/i.test(tag) ? undefined : LANGUAGES.find(([known]) => known === tag)?.[1];
}

/** The world speaks English, so that is what is listened for, in the player's own kind of it. */
export function spokenLanguage(): string {
  const chosen = voiceSettings.get().language;
  if (chosen) return chosen;
  const mine = typeof navigator === 'undefined' ? [] : navigator.languages;
  return mine.find((tag) => /^en-[a-z]{2}$/i.test(tag)) ?? 'en-US';
}

export const LANGUAGES: [string, string][] = [
  ['en-US', 'English (US)'],
  ['en-GB', 'English (UK)'],
  ['en-AU', 'English (Australia)'],
  ['en-CA', 'English (Canada)'],
  ['en-IN', 'English (India)'],
  ['en-IE', 'English (Ireland)'],
  ['en-NG', 'English (Nigeria)'],
  ['en-ZA', 'English (South Africa)'],
  ['de-DE', 'Deutsch'],
  ['es-ES', 'Español'],
  ['es-MX', 'Español (México)'],
  ['fr-FR', 'Français'],
  ['it-IT', 'Italiano'],
  ['nl-NL', 'Nederlands'],
  ['pl-PL', 'Polski'],
  ['pt-BR', 'Português (Brasil)'],
  ['tr-TR', 'Türkçe'],
  ['ru-RU', 'Русский'],
  ['hi-IN', 'हिन्दी'],
  ['ar-SA', 'العربية'],
  ['ja-JP', '日本語'],
  ['ko-KR', '한국어'],
  ['zh-CN', '中文']
];
