import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import type { ReactNode } from 'react';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';

/** A page whose request never got through sends no message at all. Slow pages answer well within this. */
const PATIENCE_MS = 25_000;

/** The real public page. `route` may send one of its links somewhere else in this world. */
export function LiveSite({
  surface: { host, path, navigate },
  home,
  route = (url) => url,
  offline
}: {
  surface: SurfaceProps;
  /** The site, when the surface does not say which one. */
  home: string;
  route?: (url: string) => string;
  /** Shown when the real page cannot be reached. */
  offline: ReactNode;
}): React.JSX.Element {
  const [broken, setBroken] = useState<string>();
  const answered = useRef<string>(undefined);
  useEffect(() => {
    const timer = setTimeout(
      () => answered.current !== path && setBroken(path),
      navigator.onLine ? PATIENCE_MS : 0
    );
    return () => clearTimeout(timer);
  }, [path]);
  const follow = useRef(route);
  useEffect(() => void (follow.current = route));
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type === 'mirror:loaded') {
        answered.current = path;
        if (message.error) setBroken(path);
      }
      if (message.type !== 'mirror:navigate') return;
      const to = new URL(follow.current(message.url));
      if (message.newTab) openUrl(to.href, { newTab: true });
      else navigate(to.host === host ? to.pathname + to.search + to.hash : to.href);
    },
    [navigate, path, host]
  );
  if (broken === path) return <>{offline}</>;
  return (
    <LivePage
      key={path}
      url={`https://${host || home}${path}`}
      theme='light'
      onMessage={onMessage}
      className='size-full bg-white'
    />
  );
}
