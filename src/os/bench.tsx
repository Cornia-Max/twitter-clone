import { useEffect, useState } from 'react';
import cn from 'clsx';
import * as brainApi from '@/brain';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { service, tryService } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { bootWorld, fastForward } from '@/kernel/world';
import * as money from '@/world/money';
import { seedDemoWorld } from '@/world/seed';
import * as osApi from './api';
import { SystemOverlays } from './overlays';
import { AppSurface, SiteSurface } from './surface';
import type { ModuleDef } from '@/contracts/module';

interface BenchProps {
  modules: ModuleDef[];
  /** Extra state for this bench, run once after the demo world exists. */
  seed?: () => void | Promise<void>;
}

/** Handles for Playwright and the dev console: `await __world.fastForward(3600e3)`, `__world.service('ml').jobs()`. */
export const devHandle = {
  ...osApi,
  ...money,
  ...brainApi,
  bus,
  clock,
  service,
  tryService,
  slices,
  vfs,
  fastForward
};

/** `__bench.show({ app: 'gmail', path: '/' })` or `({ url })`: the screen as if it had just been opened. */
interface BenchHandle {
  show: (target: { app?: string; path?: string; url?: string }) => void;
}

/**
 * Development only: one module (plus whatever it needs) on a bare screen with a ready-made player, so it can be built
 * and tested alone.
 *   /bench/gmail?app=gmail&path=/compose            as an app, 412x915
 *   /bench/gmail?url=https://mail.google.com/&w=1280&h=800   as a web page in a wide window
 * Options: app, path, url, w, h, theme=light|dark
 */
export function Bench({ modules, seed }: BenchProps): React.JSX.Element | null {
  const [ready, setReady] = useState(false);
  const [web, setWeb] = useState<string[]>([]);
  const [visit, setVisit] = useState(0);
  const { front, tasks } = osApi.os.use((s) => ({ front: s.front, tasks: s.tasks }));
  const [query, setQuery] = useState<URLSearchParams>();

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    void (async () => {
      const params = new URLSearchParams(location.search);
      osApi.registerModules(modules);
      await bootWorld(modules, { steal: true });
      await seedDemoWorld();
      await seed?.();
      osApi.os.set((s) => void (s.theme = params.get('theme') === 'light' ? 'light' : 'dark'));
      const show: BenchHandle['show'] = ({ app = osApi.allApps()[0]?.id, path, url }) => {
        for (const sheet of osApi.osUi.get().sheets) osApi.closeSheet(sheet.id);
        osApi.osUi.set((s) => void (s.toasts = []));
        setWeb(url ? [url] : []);
        if (!url && app) {
          osApi.closeTask(app);
          osApi.openApp(app, path);
        }
        setVisit((n) => n + 1);
      };
      Object.assign(window, { __world: devHandle, __bench: { show } satisfies BenchHandle });
      show({
        app: params.get('app') ?? undefined,
        path: params.get('path') ?? undefined,
        url: params.get('url') ?? undefined
      });
      setQuery(params);
      setReady(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (process.env.NODE_ENV === 'production' || !ready || !query) return null;

  const address = web.at(-1);
  const url = address ? new URL(address) : null;
  const site = url ? osApi.findSite(url.host)?.site : undefined;
  const theme = query.get('theme') === 'light' ? 'light' : 'dark';
  return (
    <div
      className={cn('relative overflow-hidden bg-black', theme)}
      style={{ width: Number(query.get('w') ?? 412), height: Number(query.get('h') ?? 915) }}
      data-bench={
        address ?? (front && `app:${front}${tasks.find((t) => t.appId === front)?.stack.at(-1) ?? ''}`) ?? ''
      }
    >
      {url && site ? (
        <SiteSurface
          key={visit}
          site={site}
          host={url.host}
          path={url.pathname + url.search}
          navigate={(to, options) =>
            setWeb((stack) => [...(options?.replace ? stack.slice(0, -1) : stack), new URL(to, address).href])
          }
          back={() => setWeb((stack) => (stack.length > 1 ? stack.slice(0, -1) : stack))}
        />
      ) : front ? (
        <AppSurface key={visit} appId={front} />
      ) : (
        <p className='p-6 text-white'>{url ? `No site registered for ${url.host}` : 'Launcher'}</p>
      )}
      <SystemOverlays />
    </div>
  );
}
