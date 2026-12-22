import { createContext, useEffect, useMemo, useState } from 'react';
import { os } from '@/os/api';
import { groundFor, legible, mix, textOn } from '../engine/colour';
import type { CSSProperties } from 'react';

/** The app has no colour of its own: it takes on the one of the company. */

export const QUIET = 'text-[#5a616d] dark:text-[#a2a9b5]';
export const LINE = 'border-[#dfe2e8] dark:border-[#2d3139]';
export const SURFACE = 'bg-white dark:bg-[#1a1d23]';
export const FILL = 'bg-[#eef0f4] dark:bg-[#252931]';
export const PRESS = 'transition-[background,transform] active:scale-[.985]';
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-(--co-text)';

const NO_NAME = '#4a5464';
/** Black, white and the greys between them. */
const colourless = (colour: string): boolean => {
  const parts = [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16));
  return Math.max(...parts) - Math.min(...parts) < 14;
};

/** Dialogs are drawn outside of the screen they belong to and have to be told its colours. */
export const LookContext = createContext<CSSProperties>({});

export function useLook(name: string, colour?: string): CSSProperties {
  const { dark } = os.use((s) => ({ dark: s.theme === 'dark' }));
  return useMemo(() => {
    const co = colour ?? (name.trim() ? groundFor(name) : NO_NAME);
    // A button in the company's black would vanish on a dark screen, and a grey one looks switched off.
    const go = !dark ? co : colourless(co) ? '#eceef1' : legible(co, '#1a1d23', 2.6);
    return {
      '--co': co,
      '--co-on': textOn(co),
      '--co-text': legible(co, dark ? '#1a1d23' : '#ffffff'),
      '--co-soft': dark ? mix(co, '#1a1d23', 0.74) : mix(co, '#ffffff', 0.88),
      '--desk': dark ? mix(co, '#0c0e11', 0.76) : mix(co, '#f4f6f9', 0.8),
      '--ink-co': legible(co, '#ffffff'),
      '--go': go,
      '--go-on': textOn(go)
    } as CSSProperties;
  }, [name, colour, dark]);
}
export const inkOf = (colour: string): string => legible(colour, '#ffffff');

/** Two faces that no phone brings along. Without a network the next best one stands in. */
const FACES = {
  Signature: 'la-belle-aurore@5.1.1/files/la-belle-aurore-latin-400-normal.woff2',
  Deed: 'libre-caslon-display@5.1.1/files/libre-caslon-display-latin-400-normal.woff2'
};
const asked = new Set<string>();
export function useFaces(): void {
  useEffect(() => {
    for (const [name, file] of Object.entries(FACES)) {
      if (asked.has(name)) continue;
      asked.add(name);
      const face = new FontFace(`Company ${name}`, `url(https://cdn.jsdelivr.net/npm/@fontsource/${file})`);
      void face.load().then(
        (loaded) => document.fonts.add(loaded),
        () => asked.delete(name)
      );
    }
  }, []);
}
export const SIGNATURE = "'Company Signature', 'Snell Roundhand', 'Segoe Script', 'Dancing Script', cursive";
export const DEED = "'Company Deed', 'Libre Caslon Text', Baskerville, 'Times New Roman', serif";

export const calm = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Text that is asked about only once the typing pauses. */
export function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
