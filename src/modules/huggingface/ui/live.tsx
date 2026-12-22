import { useRef, useState } from 'react';
import cn from 'clsx';
import { LivePage } from '@/ui/live-page';
import { isOnline, os } from '@/os/api';
import { insidePath, Offline, useFollow, useNav } from './kit';
import type { LivePageHandle } from '@/ui/live-page';
import type { PageMessage } from '@/contracts/mirror';

/** Height of the header every page of the real site starts with. Ours, which knows the player, takes its place. */
const HEADER = 65;

/** HuggingChat is an app of its own without that header. */
const headed = (url: string): boolean => {
  const { hostname, pathname } = new URL(url);
  return hostname === 'huggingface.co' && !/^\/chat(\/|$)/.test(pathname);
};

/** Docs keep their contents list in view while scrolling, so nothing may be cut off once the header has passed. */
const pinned = (url: string): boolean => /^\/docs\/.+/.test(new URL(url).pathname);

/** Docs, blog, pricing and everything else we do not rebuild: the real page, read through the mirror. */
export function Live({ url }: { url: string }): React.JSX.Element {
  const theme = os.use((s) => s.theme);
  const follow = useFollow();
  const { navigate } = useNav();
  const page = useRef<LivePageHandle>(null);
  const [cut, setCut] = useState<{ url: string; on: boolean }>();
  if (!isOnline()) return <Offline reload={() => navigate(insidePath(url) ?? '/', { replace: true })} />;
  const on = cut?.url === url && cut.on;
  const hear = (message: PageMessage): void => {
    if (message.type === 'mirror:navigate') follow(message.url);
    if (message.type === 'mirror:loaded') setCut({ url, on: !message.error && headed(message.url) });
    if (message.type !== 'mirror:scroll' || cut?.url !== url || !headed(url) || !pinned(url)) return;
    const { y } = message;
    if (on ? y <= 0 : y > HEADER) return;
    setCut({ url, on: !on });
    page.current?.send({ type: 'mirror:scrollTo', y: Math.max(0, on ? y + HEADER : y - HEADER) });
  };
  return (
    <div className='h-full overflow-hidden'>
      <LivePage
        ref={page}
        url={url}
        theme={theme}
        className={cn('w-full', on ? '-mt-[65px] h-[calc(100%+65px)]' : 'h-full')}
        onMessage={hear}
      />
    </div>
  );
}
