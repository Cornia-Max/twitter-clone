import { lazy } from 'react';
import { allSites } from '@/os/api';
import type { SurfaceComponent, SurfaceProps } from '@/contracts/module';

const LivePage = lazy(() => import('@/ui/live-page').then((m) => ({ default: m.LivePage })));

/**
 * The few pages of a big site that belong to this module. Everything else on the same host is shown by whoever builds
 * the site, or as the real page when nobody does.
 */
export function front(
  host: string,
  owns: (path: string) => boolean,
  Own: SurfaceComponent
): (props: SurfaceProps) => React.JSX.Element {
  return function Front(props: SurfaceProps) {
    const path = props.path.split(/[?#]/)[0];
    if (owns(path)) return <Own key={props.path} {...props} />;
    const rest = allSites().find(
      ({ moduleId, site }) => moduleId !== 'takedowns' && site.hosts.includes(host)
    );
    if (rest) return <rest.site.component {...props} />;
    return <LivePage url={`https://${host}${props.path}`} className='h-full' />;
  };
}
