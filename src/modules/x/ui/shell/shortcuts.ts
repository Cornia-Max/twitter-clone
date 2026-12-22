import { useEffect, useRef } from 'react';
import { os } from '@/os/api';
import { to } from '../core/routes';
import type { RefObject } from 'react';
import type { SurfaceProps } from '@/contracts/module';

const ACTIONS: Record<string, string> = { l: 'like', r: 'reply', t: 'repost', b: 'bookmark', s: 'share' };

interface Target {
  root: RefObject<HTMLElement | null>;
  scroller: HTMLElement | null;
  surface: SurfaceProps['surface'];
  handle?: string;
  navigate: (path: string) => void;
  refresh: () => void;
}

/** X's shortcuts for the desktop layout. They act on the focused post, which j and k move. */
export function useShortcuts(enabled: boolean, target: Target): void {
  const latest = useRef(target);
  useEffect(() => {
    latest.current = target;
  });
  useEffect(() => {
    if (!enabled) return;
    let afterG = 0;
    const press = (event: KeyboardEvent): void => {
      const { scroller, surface, handle, navigate, refresh } = latest.current;
      const root = latest.current.root.current;
      const { front } = os.get();
      if (!root?.offsetParent || (front !== null && front !== (surface === 'app' ? 'x' : 'chrome'))) return;
      if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const at = event.target as HTMLElement;
      if (at.isContentEditable || at.closest?.('input, textarea, select, [role=dialog], [role=menu]')) return;
      if (root.closest('[data-surface]')?.querySelector('[data-overlay-root] [role=dialog]')) return;

      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const run = (action: () => void): void => {
        event.preventDefault();
        action();
      };
      if (event.timeStamp - afterG < 1200) {
        afterG = 0;
        const path = {
          h: to.home,
          e: to.explore,
          n: to.notifications,
          m: to.messages,
          p: handle && to.profile(handle),
          b: to.bookmarks
        }[key];
        if (path) return run(() => navigate(path));
      }
      if (key === 'g') return void (afterG = event.timeStamp);
      if (key === 'n') return run(() => navigate(to.compose()));
      if (key === '?') return run(() => navigate(to.shortcuts));
      if (key === '.') return run(refresh);
      if (key === '/') return run(() => root.querySelector<HTMLElement>('[data-x-search]')?.focus());
      if (!scroller) return;

      const posts = [...scroller.querySelectorAll<HTMLElement>('main [data-post]')];
      const current = document.activeElement?.closest<HTMLElement>('[data-post]');
      if (key === 'j' || key === 'k') {
        const top = scroller.getBoundingClientRect().top + 60;
        const index = current
          ? posts.indexOf(current) + (key === 'j' ? 1 : -1)
          : posts.findIndex((post) => post.getBoundingClientRect().bottom > top + 20);
        const next = posts[index];
        if (!next) return;
        run(() => {
          next.focus({ preventScroll: true });
          const header = scroller.querySelector('main header')?.getBoundingClientRect().height ?? 53;
          scroller.scrollBy({
            top: next.getBoundingClientRect().top - scroller.getBoundingClientRect().top - header
          });
        });
      } else if (current && ACTIONS[key])
        run(() => current.querySelector<HTMLElement>(`[data-act=${ACTIONS[key]}]`)?.click());
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [enabled]);
}
