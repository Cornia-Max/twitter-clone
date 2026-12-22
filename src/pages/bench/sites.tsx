import { useCallback, useState } from 'react';
import { Bench } from '@/os/bench';
import { announcePage } from '@/modules/sites/engine/announce';
import { dissect } from '@/modules/sites/engine/article';
import { changeSite, tryOut } from '@/modules/sites/engine/change';
import { PageView } from '@/modules/sites/engine/dom';
import { outlineOf } from '@/modules/sites/engine/outline';
import { openStudio } from '@/modules/sites/engine/studio';
import { newsroomOf } from '@/modules/sites/engine/templates';
import sites from '@/modules/sites/module';
import * as worldActors from '@/world/actors';
import * as worldOrgs from '@/world/orgs';
import * as worldSites from '@/world/sites';
import { LivePage } from '@/ui/live-page';
import { BENCH } from '@/os/dev';
import type { ModuleDef, SurfaceProps } from '@/contracts/module';
import type { PageMessage } from '@/contracts/mirror';

/** Just enough of a browser: an address, back, and the page. /bench/sites?path=/deepseek.com/ */
function Address({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const url = `https:/${path === '/' ? '/deepseek.com/' : path}`;
  const [typed, setTyped] = useState<string>();
  const [title, setTitle] = useState('');
  const go = useCallback((to: string) => navigate(`/${to.replace(/^\w+:\/\//, '')}`), [navigate]);
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type === 'mirror:loaded') setTitle(message.error ?? message.title);
      if (message.type === 'mirror:navigate') go(message.url);
    },
    [go]
  );
  return (
    <div className='flex h-full flex-col bg-white pt-[var(--status-bar,0px)] dark:bg-[#1f1f1f]'>
      <form
        className='flex h-12 shrink-0 items-center gap-2 px-2 font-google text-sm'
        onSubmit={(event) => {
          event.preventDefault();
          if (typed) go(typed);
          setTyped(undefined);
        }}
      >
        <button type='button' onClick={back} className='h-8 px-2'>
          Back
        </button>
        <input
          aria-label='Address'
          value={typed ?? url}
          onChange={(event) => setTyped(event.target.value)}
          className='h-9 min-w-0 flex-1 rounded-full bg-black/5 px-4 outline-none dark:bg-white/10'
        />
        <output className='max-w-[30%] truncate pr-2 text-xs opacity-60'>{title}</output>
      </form>
      <LivePage url={url} theme='light' onMessage={onMessage} className='min-h-0 flex-1 bg-white' />
    </div>
  );
}

const browser: ModuleDef = {
  id: 'sites-bench',
  apps: [{ id: 'sites-bench', name: 'Sites', brand: 'chrome', component: Address, preinstalled: true }]
};
const modules = [sites, browser];

if (typeof window !== 'undefined' && BENCH)
  Object.assign(window, {
    __sites: {
      ...worldActors,
      ...worldOrgs,
      ...worldSites,
      dissect,
      announcePage,
      changeSite,
      PageView,
      newsroomOf,
      outlineOf,
      openStudio,
      tryOut
    }
  });

export default function Page(): React.JSX.Element {
  return <Bench modules={modules} />;
}
