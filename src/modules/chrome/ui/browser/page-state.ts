import { createSlice } from '@/kernel/slice';
import type { Id } from '@/contracts/common';

export type PageKind =
  'internal' | 'site' | 'customer' | 'deployment' | 'press' | 'external' | 'parked' | 'nxdomain' | 'offline';

/** What is going on in an open page right now. Gone with the page. */
export interface PageState {
  /** Counts reloads: a new number builds the page again. */
  turn: number;
  loading: boolean;
  kind?: PageKind;
  /** The mirror could not show it. */
  blocked?: string;
  reader: boolean;
  /** Language the reader text is translated into. */
  translateTo?: string;
  find?: { text: string; count: number; at: number };
}

export const FRESH: PageState = { turn: 0, loading: true, reader: false };

export const pages = createSlice('chrome_pages', () => ({ byTab: {} as Record<Id, PageState> }), {
  persist: false
});

export const patchPage = (id: Id, patch: Partial<PageState>): void =>
  pages.set((s) => void (s.byTab[id] = { ...(s.byTab[id] ?? FRESH), ...patch }));

export const usePage = (id: Id | undefined): PageState =>
  pages.use((s) => ({ page: (id && s.byTab[id]) || FRESH })).page;

export const reload = (id: Id): void => {
  const { turn, reader } = pages.get().byTab[id] ?? FRESH;
  pages.set((s) => void (s.byTab[id] = { ...FRESH, turn: turn + 1, reader }));
};

/** What a page on screen can do for the toolbar around it. */
export interface PageCommands {
  find?: (text: string, backwards: boolean) => void;
}
const commands = new Map<Id, PageCommands>();
export const commandsOf = (id: Id): PageCommands => commands.get(id) ?? {};
export function offerCommands(id: Id, own: PageCommands): () => void {
  commands.set(id, own);
  return () => {
    if (commands.get(id) === own) commands.delete(id);
  };
}

let addressBar: (() => void) | undefined;
/** Lets the player type in the address bar, as the search box of a new tab does. */
export const typeAddress = (): void => addressBar?.();
export function offerAddressBar(focus: () => void): () => void {
  addressBar = focus;
  return () => {
    if (addressBar === focus) addressBar = undefined;
  };
}
