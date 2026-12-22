import { useCallback, useState } from 'react';
import { openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import type { ReactNode } from 'react';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';

/** The real public pages of a company. Links to its own hosts stay here, others open in the browser of this world. */
export function LiveSite({
  host,
  path,
  navigate,
  hosts,
  theme,
  offline
}: Pick<SurfaceProps, 'host' | 'path'> & {
  navigate: (path: string) => void;
  hosts: string[];
  theme: 'light' | 'dark';
  offline: ReactNode;
}): React.JSX.Element {
  const [broken, setBroken] = useState(false);
  const url = `https://${host}${path}`;
  const own = hosts.join(' ');
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type === 'mirror:loaded') setBroken(!!message.error);
      if (message.type !== 'mirror:navigate') return;
      const link = new URL(message.url);
      if (own.split(' ').includes(link.host)) navigate(link.pathname + link.search);
      else openUrl(link.href, { newTab: message.newTab });
    },
    [navigate, own]
  );
  if (broken) return <>{offline}</>;
  return (
    <LivePage
      key={path}
      url={url}
      theme={theme}
      onMessage={onMessage}
      className={`size-full border-0 ${theme === 'dark' ? 'bg-black' : 'bg-white'}`}
    />
  );
}
