import type { ComponentType, LazyExoticComponent } from 'react';
import type { Ms, Unsubscribe } from './common';

/**
 * A screen of the simulated world. The same component can run as an Android app window (`surface: 'app'`) or inside a
 * simulated Chrome tab (`surface: 'web'`). `path` is the in-app route, always starting with '/', and may carry a
 * query string ('/models?sort=trending'). Layout must respond to its CONTAINER (Tailwind `@container` queries), never
 * to the viewport: the same component is shown 412px wide in the phone and 1400px wide in the unfolded/full view.
 */
export interface SurfaceProps {
  path: string;
  host: string;
  surface: 'app' | 'web';
  navigate: (to: string, opts?: { replace?: boolean }) => void;
  back: () => void;
}

export type SurfaceComponent = ComponentType<SurfaceProps> | LazyExoticComponent<ComponentType<SurfaceProps>>;

export interface AppManifest {
  id: string;
  name: string;
  /** Key into the brand registry (src/ui/brands.ts); drives launcher icon and accent. */
  brand: string;
  component: SurfaceComponent;
  /** Status-bar/nav-bar treatment while the app is in front. `auto` follows the device theme. */
  chrome?: { background: string; foreground: 'light' | 'dark' } | 'auto';
  /** Shown on first boot. Everything else is installed from the Play Store. */
  preinstalled?: boolean;
  /** Pin to the dock (max 5). */
  dock?: boolean;
  /** No launcher icon (settings sub-apps, share targets...). */
  hidden?: boolean;
  /** Default route when opened from the launcher. */
  home?: string;
  store?: {
    developer: string;
    category: string;
    /** Only what is known: an app of this world without them is simply new. */
    rating?: number;
    reviews?: string;
    downloads?: string;
    sizeMb: number;
    summary: string;
    description: string;
    contentRating?: string;
  };
}

export interface SiteManifest {
  /** 'huggingface.co', or '*.vercel.app' for wildcards. */
  hosts: string[];
  title: string;
  brand?: string;
  component: SurfaceComponent;
  /** Native app to offer ("Open in app") when it is installed. */
  appId?: string;
  /** Paths the app does not have, such as contact forms: links to them open in the browser. */
  notInApp?: RegExp;
  /** What the site is for, as the grey text below a search result: how Google finds it for people who do not know its name. */
  about?: string;
}

export interface ModuleDef {
  id: string;
  apps?: AppManifest[];
  sites?: SiteManifest[];
  /**
   * Runs once at boot, after all slices are hydrated and before the UI shows. Register bus listeners, scheduler
   * handlers and services here. Must be synchronous and cheap; must not call the network or Claude.
   */
  start?: () => void | Unsubscribe | Unsubscribe[];
  /** Recurring work while the world runs. Never put money/progress in here: derive it from timestamps instead. */
  ticks?: { everyMs: Ms; run: (now: Ms) => void }[];
  /** The world was closed between `from` and `to`. Settle anything continuous (billing, traffic, progress). */
  catchUp?: (from: Ms, to: Ms) => void | Promise<void>;
}
