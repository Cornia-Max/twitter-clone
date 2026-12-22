import { useEffect } from 'react';
import { os } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { toUrl } from '../../engine/address';
import { GoogleHome } from './home';
import { GoogleResults } from './results';
import type { SurfaceProps } from '@/contracts/module';

/** google.com: search and its home page. Every other address there is the real page. */
export default function GoogleSite({ host, path, navigate }: SurfaceProps): React.JSX.Element {
  const url = new URL(path, `https://${host}`);
  const { theme } = os.use((s) => ({ theme: s.theme }));
  const open = (to: string): void => navigate(toUrl(to) ?? to);
  const { pathname, searchParams } = url;
  if (pathname === '/search' && searchParams.get('q')?.trim())
    return <GoogleResults params={searchParams} onOpen={open} />;
  if (pathname === '/maps' || pathname.startsWith('/maps/'))
    return <Forward go={navigate} to={`https://maps.google.com${pathname}${url.search}`} />;
  if (pathname.replace(/\/$/, '') === '/alerts')
    return <Forward go={navigate} to='https://myaccount.google.com/alerts' />;
  if (['/', '/webhp', '/search', '/imghp'].includes(pathname))
    return (
      <div className='h-full overflow-y-auto bg-white dark:bg-[#1f1f1f]' style={{ containerType: 'size' }}>
        <GoogleHome onOpen={open} images={pathname === '/imghp'} />
      </div>
    );
  return (
    <LivePage
      url={url.href}
      theme={theme}
      className='h-full'
      onMessage={(message) => {
        if (message.type === 'mirror:navigate') open(message.url);
      }}
    />
  );
}

/** What Google keeps under an address of its own: the map, and the alerts of the account. */
function Forward({ to, go }: { to: string; go: SurfaceProps['navigate'] }): React.JSX.Element {
  useEffect(() => go(to, { replace: true }), [go, to]);
  return <div className='h-full bg-white dark:bg-[#131314]' />;
}
