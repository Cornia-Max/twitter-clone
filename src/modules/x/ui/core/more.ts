import type { ComponentType, LazyExoticComponent } from 'react';

export interface MoreScreenProps {
  /** With query: '/messages/compose?to=nasa'. */
  path: string;
}
/** A screen drawn by src/modules/x/more. */
export interface MoreRoute {
  match: (path: string) => boolean;
  /** Use `lazy()`. Gets the path; everything else comes from `useNav()` and the engine. */
  component: ComponentType<MoreScreenProps> | LazyExoticComponent<ComponentType<MoreScreenProps>>;
  /**
   * - `column` (default): the 600 px centre column, right column beside it, bottom tabs on phones
   * - `wide`: centre and right column in one, full height without page scrolling (messages, settings)
   * - `bare`: the whole window, no navigation (sign-up, Premium checkout)
   * - `modal`: over the screen the player came from; draw an <XDialog>
   */
  layout?: 'column' | 'wide' | 'bare' | 'modal';
  /** Hides the bottom tabs on phones (an open conversation). */
  hideTabs?: (path: string) => boolean;
  /** Paths with the same key are one screen that stays mounted (the chats next to the open one). Default: the path. */
  keyOf?: (path: string) => string;
  /** Works without an account; others show the login page. */
  guests?: boolean;
}

export interface HomeTab {
  id: string;
  label: string;
  /** Post ids, newest first. */
  ids: string[];
}
