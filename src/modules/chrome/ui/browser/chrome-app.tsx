import { useEffect, useRef } from 'react';
import { useSize } from '@/ui/gestures';
import { activeTab, ensureTab, mountedTabs, tabs } from '../../engine/browser';
import { DesktopChrome } from './desktop';
import { PageView } from './page-view';
import { PhoneChrome } from './phone';

/** From this width on the window has room for a tab strip and a toolbar. */
const WIDE = 720;

export default function ChromeApp(): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const { width } = useSize(root);
  const state = tabs.use((s) => s);
  const tab = activeTab(state);
  const mounted = mountedTabs(state);
  const wide = width >= WIDE;
  const missing = !tab;
  useEffect(() => {
    if (missing) ensureTab();
  }, [missing]);

  // In a stable order, so that a page is not built again because another one came to the front.
  const pages = state.tabs
    .filter(({ id }) => mounted.includes(id))
    .toSorted((a, b) => (a.id < b.id ? -1 : 1))
    .map((one) => <PageView key={one.id} tab={one} active={one.id === tab?.id} wide={wide} />);

  const Shell = wide ? DesktopChrome : PhoneChrome;
  return (
    <div ref={root} className='h-full w-full bg-white dark:bg-[#1f1f1f]'>
      {width > 0 && tab && <Shell tab={tab}>{pages}</Shell>}
    </div>
  );
}
