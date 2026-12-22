import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import type { ReactNode } from 'react';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';

/** A frame whose request never got through sends no message at all. Slow pages answer well within this. */
const PATIENCE_MS = 25_000;

/** A company's real site. Its own links stay in it, all others (its console too) open in this world. */
export function LiveSite({
  host,
  path,
  navigate,
  hosts,
  theme,
  background,
  offline
}: Pick<SurfaceProps, 'host' | 'path' | 'navigate'> & {
  hosts: string[];
  theme: 'light' | 'dark';
  background: string;
  /** Shown when the real page cannot be reached. */
  offline: ReactNode;
}): React.JSX.Element {
  const [brokenPath, setBrokenPath] = useState<string>();
  const answered = useRef<string>(undefined);
  useEffect(() => {
    const giveUp = (): void => {
      if (answered.current !== path) setBrokenPath(path);
    };
    const timer = setTimeout(giveUp, navigator.onLine ? PATIENCE_MS : 0);
    return () => clearTimeout(timer);
  }, [path]);
  const own = hosts.join(' ');
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type === 'mirror:loaded') {
        answered.current = path;
        if (message.error) setBrokenPath(path);
      }
      if (message.type !== 'mirror:navigate') return;
      const url = new URL(message.url);
      if (own.split(' ').includes(url.host) && !message.newTab) navigate(url.pathname + url.search);
      else openUrl(url.href, { newTab: message.newTab });
    },
    [navigate, own, path]
  );
  if (brokenPath === path) return <>{offline}</>;
  return (
    <LivePage
      key={path}
      url={`https://${host || hosts[0]}${path}`}
      theme={theme}
      onMessage={onMessage}
      className={`size-full border-0 ${background}`}
    />
  );
}
