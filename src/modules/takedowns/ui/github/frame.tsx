import { Bell, Search } from 'lucide-react';
import { useState } from 'react';
import { useAccount } from '@/world/accounts';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { Go } from '../link';
import type { ReactNode } from 'react';

export const LINK = 'text-[#0969da] hover:underline dark:text-[#4493f8]';
export const MUTED = 'text-[#59636e] dark:text-[#9198a1]';
export const LINE = 'border-[#d1d9e0] dark:border-[#3d444d]';
export const SUNKEN = 'bg-[#f6f8fa] dark:bg-[#151b23]';
export const BUTTON =
  'inline-flex h-8 items-center gap-2 rounded-md border border-[#d1d9e0] bg-[#f6f8fa] px-3 text-sm font-medium hover:bg-[#eff2f5] dark:border-[#3d444d] dark:bg-[#212830] dark:hover:bg-[#262c36]';

export function Frame({
  crumb,
  navigate,
  below,
  children
}: {
  crumb?: ReactNode;
  navigate: (to: string) => void;
  below?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  const me = useAccount('github');
  const [text, setText] = useState('');
  return (
    <div className='@container flex h-full flex-col overflow-x-hidden overflow-y-auto bg-white font-[-apple-system,"Segoe_UI","Noto_Sans",Helvetica,Arial,sans-serif] text-sm leading-[21px] text-[#1f2328] dark:bg-[#0d1117] dark:text-[#f0f6fc] dark:[color-scheme:dark]'>
      <header className={`shrink-0 border-b bg-[#f6f8fa] dark:bg-[#010409] ${LINE}`}>
        <div className='flex h-16 items-center gap-3 px-4'>
          <Go to='/' navigate={navigate} label='Homepage'>
            <BrandLogo brand='github' size={32} mono title='GitHub' />
          </Go>
          <div className='min-w-0 flex-1 truncate'>{crumb}</div>
          <form
            role='search'
            className={`hidden h-8 w-64 items-center gap-2 rounded-md border px-2.5 @3xl:flex ${LINE} ${MUTED}`}
            onSubmit={(event) => {
              event.preventDefault();
              if (text.trim()) navigate(`/search?q=${encodeURIComponent(text.trim())}`);
            }}
          >
            <Search className='size-4' />
            <input
              value={text}
              onChange={(event) => setText(event.target.value)}
              aria-label='Search GitHub'
              placeholder='Search or jump to…'
              className='w-full bg-transparent outline-none'
            />
          </form>
          {me ? (
            <>
              <Go
                to='/notifications'
                label='Notifications'
                navigate={navigate}
                className={`grid size-8 place-items-center rounded-md border ${LINE}`}
              >
                <Bell className={`size-4 ${MUTED}`} />
              </Go>
              <Go to={`/${me.username ?? ''}`} navigate={navigate}>
                <Avatar name={me.displayName} src={me.avatarUrl} size={32} />
              </Go>
            </>
          ) : (
            <Go to='/login' navigate={navigate} className={BUTTON}>
              Sign in
            </Go>
          )}
        </div>
        {below}
      </header>
      {children}
    </div>
  );
}
