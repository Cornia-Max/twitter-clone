import { useCallback, useEffect, useRef, useState } from 'react';
import { openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { editsOf, useSite } from '@/world/sites';
import type { ReactNode } from 'react';
import type { LivePageHandle } from '@/ui/live-page';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';

const NONE: string[] = [];

/** The real public pages of a company. Links to its own hosts stay here, others open in the browser of this world. */
export function LiveSite({
  host,
  path,
  navigate,
  hosts,
  theme,
  offline,
  hidden = NONE
}: Pick<SurfaceProps, 'host' | 'path'> & {
  navigate: (path: string) => void;
  hosts: string[];
  theme: 'light' | 'dark';
  offline: ReactNode;
  /** Parts that the site hides in its stylesheet until its own code has run: selectors that each find one of them. */
  hidden?: string[];
}): React.JSX.Element {
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState('');
  const page = useRef<LivePageHandle>(null);
  const url = `https://${host}${path}`;
  const { changes } = useSite(url);
  const own = hosts.join(' ');
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type === 'mirror:loaded') {
        setBroken(!!message.error);
        setLoaded(url);
      }
      if (message.type !== 'mirror:navigate') return;
      const link = new URL(message.url);
      if (own.split(' ').includes(link.host)) navigate(link.pathname + link.search);
      else openUrl(link.href, { newTab: message.newTab });
    },
    [navigate, own, url]
  );
  const asked = editsOf(changes).length;
  useEffect(() => {
    if (loaded !== url || !hidden.length) return;
    const shown = hidden.map((selector) => ({
      selector,
      op: 'style' as const,
      value: 'visibility: visible'
    }));
    page.current?.send({ type: 'mirror:edit', edits: [...editsOf(changes), ...shown] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, url, hidden, asked]);
  if (broken) return <>{offline}</>;
  return (
    <LivePage
      ref={page}
      key={path}
      url={url}
      theme={theme}
      onMessage={onMessage}
      className={`size-full border-0 ${theme === 'dark' ? 'bg-black' : 'bg-white'}`}
    />
  );
}
