import { useRef } from 'react';
import { useSize } from '@/ui/gestures';
import { useMaterial } from '../shared/theme';
import { Home } from './home';
import { NavContext } from './kit';
import { ActivityPage } from './pages/activity';
import { AppInfoPage, AppsPage } from './pages/apps';
import { BatteryPage } from './pages/battery';
import { CashPage } from './pages/cash';
import { ClaudePage } from './pages/claude';
import { DataPage } from './pages/data';
import { DisplayPage, WallpaperPage } from './pages/display';
import { AccountsPage, GooglePage } from './pages/google';
import { ConnectedPage, NetworkPage } from './pages/network';
import { DndPage, HistoryPage, NotificationsPage } from './pages/notifications';
import { MemoryPage } from './pages/memory';
import { ServicesPage } from './pages/services';
import { AutopilotSettingsPage } from './pages/autopilot';
import { HelperPage } from './pages/helper';
import { LocationPage } from './pages/location';
import { SecurityPage } from './pages/security';
import { SoundPage } from './pages/sound';
import { StoragePage, VolumePage } from './pages/storage';
import { AboutPage, CreditsPage, SafetyPage, SystemPage } from './pages/system';
import { TimePage } from './pages/time';
import { SystemUpdatePage, WhatsNewPage } from './pages/update';
import type { SurfaceProps } from '@/contracts/module';

const PAGES: Record<string, () => React.JSX.Element> = {
  '/claude': ClaudePage,
  '/time': TimePage,
  '/helper': HelperPage,
  '/autopilot': AutopilotSettingsPage,
  '/activity': ActivityPage,
  '/cash': CashPage,
  '/data': DataPage,
  '/network': NetworkPage,
  '/devices': ConnectedPage,
  '/apps': AppsPage,
  '/notifications': NotificationsPage,
  '/notifications/history': HistoryPage,
  '/dnd': DndPage,
  '/battery': BatteryPage,
  '/storage': StoragePage,
  '/sound': SoundPage,
  '/display': DisplayPage,
  '/wallpaper': WallpaperPage,
  '/location': LocationPage,
  '/security': SecurityPage,
  '/google': GooglePage,
  '/accounts': AccountsPage,
  '/system': SystemPage,
  '/system/update': SystemUpdatePage,
  '/system/whats-new': WhatsNewPage,
  '/about': AboutPage,
  '/about/credits': CreditsPage,
  '/about/safety': SafetyPage,
  '/about/services': ServicesPage,
  '/memory': MemoryPage
};

/** Pages that are opened from another page, not from the list. */
const DEEPER = /^\/(activity|cash|memory|data|\w+\/.+)$/;

function Route({ path }: { path: string }): React.JSX.Element {
  const [, app] = /^\/apps\/([^/]+)$/.exec(path) ?? [];
  if (app) return <AppInfoPage id={decodeURIComponent(app)} />;
  const [, volume] = /^\/storage\/([^/]+)$/.exec(path) ?? [];
  if (volume) return <VolumePage id={decodeURIComponent(volume)} />;
  const Page = PAGES[path] ?? ClaudePage;
  return <Page />;
}

export default function SettingsApp({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const vars = useMaterial();
  const wide = width >= 760;
  const route = path.split('?')[0].replace(/(.)\/$/, '$1');
  const home = route === '/' || route === '/search';

  return (
    <NavContext.Provider value={{ navigate, back, wide, top: wide && !DEEPER.test(route) }}>
      <div
        ref={root}
        className='flex h-full bg-(--m-bg) font-google text-(--m-text) selection:bg-(--m-accent) selection:text-(--m-on-accent)'
        style={vars}
      >
        {width > 0 && (
          <>
            {(wide || home) && (
              <div className={wide ? 'h-full w-[380px] shrink-0' : 'h-full w-full'}>
                <Home route={route} />
              </div>
            )}
            {(wide || !home) && (
              <div key={route} className='h-full min-w-0 flex-1'>
                <Route path={home ? '/claude' : route} />
              </div>
            )}
          </>
        )}
      </div>
    </NavContext.Provider>
  );
}
