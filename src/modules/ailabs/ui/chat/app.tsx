import { createContext, useContext, useMemo, useState } from 'react';
import cn from 'clsx';
import { createSlice } from '@/kernel/slice';
import { os } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { productOf, useRules } from '../../engine/chat/rules';
import { useDesk } from '../../engine/chat/store';
import css from './look.module.css';
import type { ComponentType, CSSProperties, ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';
import type { SurfaceProps } from '@/contracts/module';
import type { Id } from '@/contracts/common';
import type { Product, ProductId } from '../../engine/chat/products';
import type { Chat, Desk } from '../../engine/chat/store';

export type SettingsTab = 'general' | 'account' | 'billing' | 'capabilities';
const TABS: SettingsTab[] = ['general', 'account', 'billing', 'capabilities'];

/** Where in an app one is. Each of the four has its own addresses for the same places. */
export type Place =
  | { page: 'home'; query?: string; temporary?: boolean }
  | { page: 'chat'; id: Id }
  | { page: 'project'; id: Id }
  | { page: 'share'; id: Id }
  /** Something the lab's engineers added in this world. */
  | { page: 'added'; id: Id }
  | { page: 'settings'; tab: SettingsTab }
  | { page: 'projects' | 'recents' | 'artifacts' | 'images' | 'login' | 'upgrade' };

type PageName = Place['page'];
/** Address patterns per product; ':id' stands for the id. The first one is where links go. */
export const PATHS: Record<ProductId, Partial<Record<PageName, string[]>>> = {
  claude: {
    home: ['/new', '/'],
    chat: ['/chat/:id'],
    project: ['/project/:id'],
    projects: ['/projects'],
    recents: ['/recents'],
    artifacts: ['/artifacts'],
    share: ['/share/:id'],
    added: ['/tools/:id'],
    login: ['/login'],
    upgrade: ['/upgrade'],
    settings: [
      '/settings',
      '/settings/general',
      '/settings/billing',
      '/settings/capabilities',
      '/settings/account'
    ]
  },
  chatgpt: {
    home: ['/'],
    chat: ['/c/:id'],
    project: ['/g/:id/project'],
    projects: ['/projects'],
    recents: ['/search'],
    artifacts: ['/library'],
    images: ['/images'],
    share: ['/share/:id'],
    added: ['/tools/:id'],
    login: ['/auth/login'],
    upgrade: ['/pricing'],
    settings: ['/settings']
  },
  gemini: {
    home: ['/app', '/'],
    chat: ['/app/:id'],
    recents: ['/search'],
    images: ['/images'],
    share: ['/share/:id'],
    added: ['/tools/:id'],
    login: ['/login'],
    upgrade: ['/subscriptions'],
    settings: ['/settings']
  },
  grok: {
    home: ['/'],
    chat: ['/c/:id'],
    project: ['/project/:id'],
    projects: ['/projects'],
    recents: ['/chats'],
    images: ['/imagine'],
    share: ['/share/:id'],
    added: ['/tools/:id'],
    login: ['/sign-in'],
    upgrade: ['/plans', '/supergrok'],
    settings: ['/settings']
  }
};

export function placeOf(product: ProductId, path: string): Place {
  const url = new URL(path || '/', 'https://x');
  const steps = url.pathname.replace(/\/$/, '') || '/';
  for (const [page, patterns] of Object.entries(PATHS[product]) as [PageName, string[]][])
    for (const pattern of patterns) {
      const match = new RegExp(`^${pattern.replace(':id', '([^/]+)')}$`).exec(steps);
      if (!match) continue;
      if (page === 'home')
        return {
          page,
          query: url.searchParams.get('q') ?? url.searchParams.get('prompt') ?? undefined,
          temporary: url.searchParams.get('temporary-chat') === 'true' || url.hash === '#private'
        };
      if (page === 'settings') return { page, tab: TABS.find((tab) => steps.endsWith(tab)) ?? 'general' };
      return (match[1] ? { page, id: match[1] } : { page }) as Place;
    }
  return { page: 'home' };
}
export const pathTo = (product: ProductId, page: PageName, id = ''): string =>
  (PATHS[product][page]?.[0] ?? '/').replace(':id', id);

type Panel =
  { kind: 'settings'; tab: SettingsTab } | { kind: 'search' } | { kind: 'share'; chatId: Id } | null;

export interface App {
  product: Product;
  /** Look and words that differ between the four. */
  skin: Skin;
  account: SimAccount | null;
  desk: Desk & { key: string };
  place: Place;
  chat: Chat | undefined;
  surface: SurfaceProps['surface'];
  dark: boolean;
  /** Theme class, for the root and for every panel that opens above it. */
  theme: string;
  /** What the first screen says instead of its greeting, where the lab's head wanted something else. */
  welcome: string;
  go: (page: PageName, id?: string, options?: { replace?: boolean; query?: string }) => void;
  panel: Panel;
  open: (panel: Panel) => void;
  drawer: boolean;
  setDrawer: (open: boolean) => void;
}

export interface ComposerProps {
  projectId?: Id;
  placeholder?: string;
  autoFocus?: boolean;
  /** Whatever is typed is a picture to make. */
  drawing?: boolean;
}

export interface Skin {
  Side: ComponentType;
  Home: ComponentType;
  /** Bar over the content. */
  Head: ComponentType;
  Composer: ComponentType<ComposerProps>;
  /** What moves while an answer is on its way. */
  Waiting: ComponentType<{ label?: string }>;
  Mark: ComponentType<{ size?: number }>;
  /** Without an account: a login page, or the app itself without a memory. */
  guests: boolean;
  /** Width of the column with the conversation. */
  column: string;
  answerText: string;
  bubble: string;
  words: { newChat: string; recents: string; newProject: string };
  menu: string;
  menuItem: string;
}

const Context = createContext<App | null>(null);
export function useApp(): App {
  const app = useContext(Context);
  if (!app) throw new Error('useApp() outside of a chat app');
  return app;
}

export const look = createSlice('ailabs_look', () => ({
  folded: {} as Partial<Record<ProductId, boolean>>,
  artifactWide: false
}));

/** Side bar reduced to its icons. Grok begins that way. */
export const useFolded = (product: ProductId): boolean =>
  look.use((s) => s.folded[product] ?? product === 'grok');
export const toggleFolded = (product: ProductId): void =>
  look.set((s) => void (s.folded[product] = !(s.folded[product] ?? product === 'grok')));

const CLASSES: Record<ProductId, [string, string]> = {
  claude: [css.claude, css.claudeDark],
  chatgpt: [css.chatgpt, css.chatgptDark],
  gemini: [css.gemini, css.geminiDark],
  grok: [css.grok, css.grokDark]
};
export const themeOf = (product: ProductId, dark: boolean, surface?: SurfaceProps['surface']): string =>
  cn(
    css.root,
    CLASSES[product][0],
    dark ? cn(CLASSES[product][1], 'dark') : 'light',
    dark && product === 'grok' && surface === 'app' && css.grokPhone
  );

/** Buttons and links in a colour of the player's choice, with writing on them that can be read. */
export function accented(colour: string): CSSProperties {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));
  const ink = 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#141413' : '#ffffff';
  return {
    '--button': colour,
    '--button-ink': ink,
    '--accent': colour,
    '--accent-ink': ink,
    '--link': `color-mix(in srgb, ${colour} 78%, var(--ink))`
  } as CSSProperties;
}

export function AppProvider({
  productId,
  skin,
  surface: props,
  children
}: {
  productId: ProductId;
  skin: Skin;
  surface: SurfaceProps;
  children: ReactNode;
}): React.JSX.Element {
  const { path, navigate, surface } = props;
  const { accent, welcome } = useRules(productId);
  const product = productOf(productId);
  const account = useAccount(productId);
  const desk = useDesk(productId);
  const device = os.use((s) => s.theme);
  const [panel, open] = useState<Panel>(null);
  // It belongs to the page it was opened on, so whatever leads to another page closes it.
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  const setDrawer = (open: boolean): void => setDrawerOn(open ? path : null);
  const { theme: wanted } = desk.prefs;
  const dark = (wanted === 'system' ? device : wanted) === 'dark';
  const place = useMemo(() => placeOf(productId, path), [productId, path]);
  const chat = 'id' in place && place.page === 'chat' ? desk.chats[place.id] : undefined;
  const app: App = {
    product,
    skin,
    account,
    desk,
    place,
    chat,
    surface,
    dark,
    theme: themeOf(productId, dark, surface),
    welcome,
    go: (page, id, options = {}) => {
      setDrawer(false);
      navigate(`${pathTo(productId, page, id)}${options.query ?? ''}`, { replace: options.replace });
    },
    panel,
    open: (next) => {
      setDrawer(false);
      open(next);
    },
    drawer: drawerOn === path,
    setDrawer
  };
  return (
    <div className='@container/app h-full'>
      <div
        className={cn(app.theme, 'relative flex h-full overflow-hidden text-[14px] leading-5 antialiased')}
        style={accent ? accented(accent) : undefined}
      >
        <Context.Provider value={app}>{children}</Context.Provider>
      </div>
    </div>
  );
}
