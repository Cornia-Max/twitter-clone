import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { motion, useTransform } from 'framer-motion';
import { Search, X } from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { allApps, openApp, openUrl, os, osUi } from '../../api';
import { useMetrics } from '../metrics';
import { usePan } from '../pan';
import { drawerPanel, usePanel } from '../panels';
import { stage } from '../stage';
import { AppIcon } from './app-icon';
import type { AppManifest } from '@/contracts/module';
import type { IconPress } from './app-icon';

const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Apps whose name has a word starting with the query, then those merely containing it. */
export function searchApps(apps: AppManifest[], query: string): AppManifest[] {
  const wanted = fold(query.trim());
  if (!wanted) return apps;
  const rank = ({ name }: AppManifest): number => {
    const plain = fold(name);
    if (plain.startsWith(wanted)) return 0;
    if (plain.split(/[\s.-]+/).some((word) => word.startsWith(wanted))) return 1;
    return plain.includes(wanted) ? 2 : 3;
  };
  return apps
    .map((app) => ({ app, score: rank(app) }))
    .filter(({ score }) => score < 3)
    .sort((a, b) => a.score - b.score || a.app.name.localeCompare(b.app.name))
    .map(({ app }) => app);
}

/** All apps, alphabetical, with search. Pull it down (or press Back) to close. */
export function Drawer({
  onHold
}: {
  onHold: (press: IconPress, fromDrawer: boolean) => void;
}): React.JSX.Element | null {
  const open = osUi.use((s) => s.drawer);
  const showing = usePanel(drawerPanel, open);
  const { statusBar, navBar } = useMetrics();
  const { theme, installed, installing } = os.use((s) => ({
    theme: s.theme,
    installed: s.installed,
    installing: s.installing
  }));
  const recent = os.use((s) => s.tasks.slice(0, 5).map((t) => t.appId));
  const [query, setQuery] = useState('');
  const [atTop, setAtTop] = useState(true);
  const search = useRef<HTMLInputElement>(null);
  const y = useTransform(drawerPanel.progress, (p) => (1 - p) * stage.height * 0.45);
  const opacity = useTransform(drawerPanel.progress, [0, 0.35, 1], [0, 0.9, 1]);
  const deferred = useDeferredValue(query);

  const apps = useMemo(
    () =>
      allApps()
        .filter((app) => !app.hidden && (installed.includes(app.id) || installing[app.id]))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [installed, installing]
  );
  const found = useMemo(() => searchApps(apps, deferred), [apps, deferred]);
  const suggested = recent.filter((id) => apps.some((app) => app.id === id));

  useEffect(() => {
    if (open && matchMedia('(pointer: fine)').matches) search.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!showing) setQuery('');
  }, [showing]);

  const pan = usePan({
    onStart: ({ axis, dy }, event) =>
      axis === 'y' && dy > 0 && (atTop || Boolean((event.target as Element).closest('[data-grip]'))),
    onMove: ({ dy }) => drawerPanel.pull(1, -dy),
    onEnd: ({ vy }) => drawerPanel.release(-vy)
  });
  if (!showing && !open) return null;

  const term = query.trim();
  const google = (): void => openUrl(`https://www.google.com/search?q=${encodeURIComponent(term)}`);
  const grid = 'grid grid-cols-5 gap-x-1 gap-y-6 @2xl:grid-cols-7 @4xl:grid-cols-9';
  return (
    <motion.section
      {...pan}
      aria-label='All apps'
      className={cn('@container absolute inset-0 z-[52] flex flex-col font-google', theme)}
      style={{ y, opacity }}
    >
      <div className='absolute inset-0 bg-[#eef0f6]/90 backdrop-blur-2xl dark:bg-[#14161b]/88' />
      <div
        data-grip
        className='relative mx-auto w-full max-w-[900px] shrink-0 touch-none px-5 pb-3'
        style={{ paddingTop: `calc(${statusBar} + 10px)` }}
      >
        <label className='flex h-[52px] items-center gap-3 rounded-full bg-white px-4 text-neutral-900 shadow-sm transition-colors dark:bg-white/12 dark:text-white dark:focus-within:bg-white/18'>
          <Search size={20} className='shrink-0 opacity-70' aria-hidden />
          <input
            ref={search}
            type='text'
            role='searchbox'
            value={query}
            placeholder='Search apps and web'
            aria-label='Search apps and web'
            autoComplete='off'
            spellCheck={false}
            className='min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-neutral-500 dark:placeholder:text-neutral-400'
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !term) return;
              const [best] = searchApps(apps, term);
              if (best) openApp(best.id);
              else google();
            }}
          />
          {query && (
            <button
              type='button'
              aria-label='Clear'
              className='rounded-full p-1'
              onClick={() => setQuery('')}
            >
              <X size={18} />
            </button>
          )}
        </label>
      </div>
      <div
        className={cn(
          'thin-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-2',
          atTop ? '[touch-action:pan-down]' : 'touch-pan-y'
        )}
        style={{ paddingBottom: `calc(${navBar} + 72px)` }}
        onScroll={(event) => setAtTop(event.currentTarget.scrollTop <= 0)}
        onWheel={(event) =>
          event.deltaY < -40 && event.currentTarget.scrollTop <= 0 && osUi.set((s) => void (s.drawer = false))
        }
      >
        <div className='mx-auto max-w-[900px] text-neutral-800 dark:text-neutral-100'>
          {!term && suggested.length > 0 && (
            <div
              className={cn(grid, 'mb-4 border-b border-neutral-500/25 pb-5')}
              aria-label='Suggested apps'
              role='group'
            >
              {suggested.map((id) => (
                <AppIcon key={id} id={id} onHold={(press) => onHold(press, true)} />
              ))}
            </div>
          )}
          <div className={grid}>
            {found.map(({ id }) => (
              <AppIcon key={id} id={id} onHold={(press) => onHold(press, true)} />
            ))}
          </div>
          {term && (
            <button
              className='mx-2 mt-6 flex w-[calc(100%-16px)] items-center gap-4 rounded-2xl px-3 py-3 text-left text-[15px] hover:bg-neutral-500/15'
              onClick={google}
            >
              <BrandLogo brand='google' size={22} />
              <span className='truncate'>Search Google for “{term}”</span>
            </button>
          )}
        </div>
      </div>
    </motion.section>
  );
}
