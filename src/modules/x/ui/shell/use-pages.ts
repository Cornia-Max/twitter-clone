import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { os } from '@/os/api';
import { moreRoutes } from '../../more/routes';
import { isModal, parseRoute, to } from '../core/routes';
import type { SurfaceProps } from '@/contracts/module';
import type { MoreRoute } from '../core/more';
import type { ScreenMemory, ScreenState } from '../core/nav';
import type { Route } from '../core/routes';

export interface Page {
  path: string;
  route: Route;
  more?: MoreRoute;
}
const pageOf = (path: string): Page => ({
  path,
  route: parseRoute(path),
  more: moreRoutes.find((r) => r.match(path))
});
const isOver = ({ route, more }: Page): boolean => (more ? more.layout === 'modal' : isModal(route));

/** Screens that differ only by their tab stay mounted when the tab changes. */
export function pageKey({ path, route, more }: Page): string {
  if (more) return more.keyOf?.(path) ?? path;
  switch (route.screen) {
    case 'profile':
      return `profile:${route.handle.toLowerCase()}`;
    case 'follows':
      return `follows:${route.handle.toLowerCase()}`;
    case 'post':
      return `post:${route.id}`;
    case 'engagements':
      return `engagements:${route.id}`;
    case 'hidden':
      return `hidden:${route.id}`;
    case 'search':
      return `search:${route.query}`;
    case 'story':
      return `story:${route.title}`;
    default:
      return route.screen;
  }
}
const KEEP = ['home', 'explore', 'notifications'];

/** What a dialog opened straight from outside appears over. */
const below = ({ route }: Page): string =>
  route.screen === 'photo' ? to.post(route.handle, route.id) : to.home;

/**
 * Turns the path of the window into the screen below, the dialog over it, and a history that knows where each screen
 * was scrolled to.
 */
export function usePages(props: SurfaceProps): {
  page: Page;
  over?: Page;
  navigate: SurfaceProps['navigate'];
  close: () => void;
  memory: ScreenMemory;
  scroller: HTMLDivElement | null;
  setScroller: (element: HTMLDivElement | null) => void;
} {
  const { path } = props;
  const now = useMemo(() => pageOf(path), [path]);
  const over = isOver(now) ? now : undefined;
  const [base, setBase] = useState(over ? below(now) : path);
  if (!over && base !== path) setBase(path);
  const page = useMemo(() => pageOf(over ? base : path), [over, base, path]);
  const key = pageKey(page);

  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const latest = useRef(props);
  const trail = useRef<string[]>([]);
  const replacing = useRef(false);
  const place = useRef({ key, path: page.path });
  const store = useRef(new Map<string, ScreenState & { path: string }>());

  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    const list = trail.current;
    if (list.at(-1) === path) return;
    if (list.at(-2) === path) list.pop();
    else if (replacing.current && list.length) list[list.length - 1] = path;
    else list.push(path);
    replacing.current = false;
  }, [path]);

  // Runs after the old screen's lists have written down where they were.
  useLayoutEffect(() => {
    const moved = place.current.key !== key;
    place.current = { key, path: page.path };
    if (moved && scroller) scroller.scrollTo({ top: store.current.get(key)?.top ?? 0 });
  }, [key, page.path, scroller]);
  useLayoutEffect(() => {
    if (!scroller) return;
    const note = (): void => {
      const at = place.current;
      store.current.set(at.key, { ...store.current.get(at.key), top: scroller.scrollTop, path: at.path });
    };
    scroller.addEventListener('scroll', note, { passive: true });
    return () => scroller.removeEventListener('scroll', note);
  }, [scroller]);

  // Fields in a dialog take focus before the dialog can note who had it, so whoever opened it is remembered here.
  const opener = useRef<HTMLElement | null>(null);
  const covered = !!over;
  useEffect(() => {
    if (covered) return;
    if (opener.current?.isConnected && document.activeElement === document.body)
      opener.current.focus({ preventScroll: true });
    opener.current = null;
  }, [covered]);

  const navigate = useCallback<SurfaceProps['navigate']>((target, options) => {
    replacing.current = !!options?.replace;
    const next = pageOf(target);
    if (isOver(next) && !options?.replace) opener.current = document.activeElement as HTMLElement | null;
    const nextKey = pageKey(next);
    // A screen opened anew starts at its top; the main tabs remember.
    if (!options?.replace && !isOver(next) && !KEEP.includes(nextKey) && nextKey !== place.current.key)
      store.current.delete(nextKey);
    latest.current.navigate(target, options);
  }, []);
  const close = useCallback(() => {
    const steps =
      latest.current.surface === 'app'
        ? (os.get().tasks.find(({ appId }) => appId === 'x')?.stack.length ?? 1)
        : trail.current.length;
    if (steps > 1) latest.current.back();
    else {
      // Opened from outside: chats and settings pages have a list above them.
      const [section, inner] = place.current.path.split('?')[0].split('/').slice(1);
      const list = inner && (section === 'messages' || section === 'settings');
      navigate(list ? `/${section}` : to.home, { replace: true });
    }
  }, [navigate]);

  const memory = useMemo<ScreenMemory>(
    () => ({
      key,
      read: () => {
        const state = store.current.get(key);
        return state?.path === page.path ? state : undefined;
      },
      write: (state) =>
        void store.current.set(key, { top: 0, ...store.current.get(key), ...state, path: page.path })
    }),
    [key, page.path]
  );
  return { page, over, navigate, close, memory, scroller, setScroller };
}
