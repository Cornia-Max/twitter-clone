import cn from 'clsx';
import { Image, Info, PanelLeft, Search, Settings, Sparkle, SquarePen, Tag } from 'lucide-react';
import { openUrl } from '@/os/api';
import { toggleFolded, useApp, useFolded } from '../chat/app';
import { IconButton, Main } from '../chat/kit';
import { History, SideRow } from '../chat/side';
import { GeminiMark } from '../marks';

const ROW = 'h-8 gap-3 rounded-full px-2 text-[13px] leading-4';

export function Side(): React.JSX.Element {
  const { go, open, place, account, drawer, product } = useApp();
  const folded = useFolded('gemini') && !drawer;
  const toggle = (): void => toggleFolded('gemini');
  const icon = { size: 18, strokeWidth: 1.5 };
  const top = [
    { name: 'New chat', Icon: SquarePen, run: () => go('home'), active: place.page === 'home' },
    { name: 'Search chats', Icon: Search, run: () => open({ kind: 'search' }), active: false },
    ...(product.drawsPictures
      ? [{ name: 'Images', Icon: Image, run: () => go('images'), active: place.page === 'images' }]
      : [])
  ];
  const bottom = [
    {
      name: 'About Gemini',
      Icon: Sparkle,
      run: () => openUrl('https://gemini.google/about/'),
      active: false
    },
    { name: 'Subscriptions', Icon: Tag, run: () => go('upgrade'), active: false },
    { name: 'Settings', Icon: Settings, run: () => open({ kind: 'settings', tab: 'general' }), active: false }
  ];
  const list = (rows: typeof top): React.JSX.Element[] =>
    rows.map(({ name, Icon, run, active }) =>
      folded ? (
        <IconButton
          key={name}
          label={name}
          onClick={run}
          className={cn('mx-auto size-9! rounded-full! text-(--ink)!', active && 'bg-(--select)')}
        >
          <Icon {...icon} />
        </IconButton>
      ) : (
        <SideRow
          key={name}
          icon={<Icon {...icon} />}
          active={active}
          onClick={run}
          className={cn(ROW, active && 'font-semibold')}
        >
          {name}
        </SideRow>
      )
    );
  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center', folded ? 'justify-center' : 'gap-2 pr-2 pl-3.5')}>
        {!folded && (
          <>
            <GeminiMark size={24} />
            <span className='flex-1 text-[17px] leading-6 font-medium'>Gemini</span>
          </>
        )}
        {!drawer && (
          <IconButton
            label={folded ? 'Expand menu' : 'Collapse menu'}
            className='size-9! rounded-full!'
            onClick={toggle}
          >
            <PanelLeft size={17} strokeWidth={1.5} />
          </IconButton>
        )}
      </div>
      <nav aria-label='Gemini' className={cn('grid gap-px', folded ? 'px-1.5' : 'px-2')}>
        {list(top)}
      </nav>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pt-3'>
        {!folded &&
          (account ? (
            <History
              row='h-8 rounded-full px-3 text-[13px]'
              heading='px-3 pb-1.5 text-[13px] font-medium text-(--soft)'
            />
          ) : (
            <p className='flex items-center gap-3 px-2 text-[13px]'>
              <Info size={18} strokeWidth={1.5} />
              <span>
                <button
                  type='button'
                  className='cursor-pointer underline decoration-dotted underline-offset-3'
                  onClick={() => go('login')}
                >
                  Sign in
                </button>{' '}
                to save activity
              </span>
            </p>
          ))}
      </div>
      <nav aria-label='More' className={cn('grid shrink-0 gap-px pb-3', folded ? 'px-1.5' : 'px-2')}>
        {list(bottom)}
        {!account && !folded && (
          <Main className='mx-1.5 mt-3 rounded-full! text-[15px]! font-normal!' onClick={() => go('login')}>
            Sign in
          </Main>
        )}
      </nav>
    </>
  );
}
