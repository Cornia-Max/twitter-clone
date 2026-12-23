import { createElement, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Lock, X } from 'lucide-react';
import { tryService } from '@/kernel/services';
import { trapTab, useFocusReturn } from '@/ui/focus';
import { closeSheet, onPageBack, os } from './api';
import { useMetrics } from './shell/metrics';
import { OverlayHost } from './surface';

const LivePage = lazy(() => import('@/ui/live-page').then((all) => ({ default: all.LivePage })));

const BUTTON =
  'grid h-11 w-11 shrink-0 place-items-center rounded-full outline-(--accent) hover:bg-current/8 focus-visible:outline-2';

/**
 * A web page over whatever is open, as Android shows a link that leads out of an app and back into it. For links on
 * something that lies on top of the phone itself (the first start, a sheet): Chrome would open where nobody sees it.
 */
export function TabOnTop({ id, url }: { id: string; url: string }): React.JSX.Element {
  const panel = useRef<HTMLDivElement>(null);
  const [visited, setVisited] = useState([url]);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const theme = os.use((s) => s.theme);
  const { statusBar, navBar } = useMetrics();
  useFocusReturn(panel);
  const now = visited[visited.length - 1];
  const host = new URL(now).host.replace(/^www\./, '');
  const deep = visited.length > 1;
  // What a company keeps about the player exists only in this world: the real website knows nothing of it.
  const area = tryService('customerArea');
  useEffect(() => onPageBack(() => (deep ? (setVisited((all) => all.slice(0, -1)), true) : false)), [deep]);
  return (
    <div
      ref={panel}
      role='dialog'
      aria-modal
      aria-label={titles[now] || host}
      tabIndex={-1}
      className='absolute inset-x-0 bottom-0 z-[70] flex flex-col bg-white font-google text-neutral-900 outline-none dark:bg-[#1e1f24] dark:text-neutral-100'
      // The time and the battery stay visible.
      style={{ top: statusBar, paddingBottom: navBar }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          closeSheet(id);
        }
        trapTab(event, panel.current);
      }}
    >
      <OverlayHost>
        <div className='flex h-14 shrink-0 items-center gap-1 border-b border-current/10 px-1.5'>
          <button type='button' aria-label='Close' className={BUTTON} onClick={() => closeSheet(id)}>
            <X size={24} />
          </button>
          {deep && (
            <button
              type='button'
              aria-label='Back'
              className={BUTTON}
              onClick={() => setVisited(visited.slice(0, -1))}
            >
              <ArrowLeft size={24} />
            </button>
          )}
          <div className='min-w-0 flex-1 px-1.5'>
            <p className='truncate text-[15px] leading-5 font-medium'>{titles[now] || host}</p>
            <p className='flex items-center gap-1 truncate text-[12px] leading-4 opacity-70'>
              <Lock size={11} aria-hidden /> {host}
            </p>
          </div>
        </div>
        <Suspense fallback={<div className='flex-1' />}>
          {area?.at(now) ? (
            <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto'>
              {createElement(area.view, {
                key: now,
                url: now,
                onTitle: (text) => setTitles((all) => (all[now] === text ? all : { ...all, [now]: text })),
                onNavigate: (to) => setVisited((all) => [...all, to])
              })}
            </div>
          ) : (
            <LivePage
              key={now}
              url={now}
              theme={theme}
              className='min-h-0 flex-1'
              onMessage={(message) => {
                if (message.type === 'mirror:loaded') setTitles((all) => ({ ...all, [now]: message.title }));
                if (message.type === 'mirror:navigate') setVisited((all) => [...all, message.url]);
              }}
            />
          )}
        </Suspense>
      </OverlayHost>
    </div>
  );
}
