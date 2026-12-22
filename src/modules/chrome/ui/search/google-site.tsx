import { os } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { toUrl } from '../../engine/address';
import { GoogleHome } from './home';
import { GoogleResults } from './results';
import { MapsTab } from './verticals';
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
    return (
      <div data-page-title='Google Maps' className='h-full overflow-y-auto'>
        <MapsTab
          query={decodeURIComponent(/^\/maps\/(?:search|place)\/([^/@]+)/.exec(pathname)?.[1] ?? '').replace(
            /\+/g,
            ' '
          )}
          onOpen={open}
        />
      </div>
    );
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
