import cn from 'clsx';
import { ChevronsLeft, ChevronsRight, Folder, Image, Search, Settings, SquarePen } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { AccountMenu } from '../chat/account-menu';
import { toggleFolded, useApp, useFolded } from '../chat/app';
import { IconButton, Main, Outline, RING } from '../chat/kit';
import { usePlan } from '../chat/money';
import { History, SideRow } from '../chat/side';
import { GrokMark } from '../marks';

const ROW = 'h-9 gap-2.5 rounded-xl px-2.5 text-[14px] font-medium';

export function Side(): React.JSX.Element {
  const { go, open, place, account, drawer, product } = useApp();
  const { plan } = usePlan();
  const folded = useFolded('grok') && !drawer;
  const toggle = (): void => toggleFolded('grok');
  const icon = { size: 18, strokeWidth: 1.6 };
  const rows = [
    { name: 'New chat', Icon: SquarePen, run: () => go('home'), active: false },
    { name: 'Search', Icon: Search, run: () => open({ kind: 'search' }), active: false },
    ...(product.drawsPictures
      ? [{ name: 'Imagine', Icon: Image, run: () => go('images'), active: place.page === 'images' }]
      : []),
    {
      name: 'Projects',
      Icon: Folder,
      run: () => go('projects'),
      active: ['projects', 'project'].includes(place.page)
    }
  ];
  return (
    <>
      <div className={cn('flex h-14 shrink-0 items-center', folded ? 'justify-center' : 'gap-2.5 px-3.5')}>
        <GrokMark size={folded ? 28 : 24} />
        {!folded && <span className='text-[18px] font-semibold'>Grok</span>}
      </div>
      <nav aria-label='Grok' className={cn('grid gap-0.5', folded ? 'px-1.5' : 'px-2')}>
        {rows.map(({ name, Icon, run, active }) =>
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
            <SideRow key={name} icon={<Icon {...icon} />} active={active} onClick={run} className={ROW}>
              {name}
            </SideRow>
          )
        )}
      </nav>
      <div className='thin-scrollbar mt-4 min-h-0 flex-1 overflow-y-auto px-2'>
        {!folded && (
          <History
            grouped
            row='h-9 rounded-xl px-2.5 text-[14px]'
            heading='px-2.5 pt-1 pb-1.5 text-xs text-(--soft)'
          />
        )}
      </div>
      <div className={cn('flex shrink-0 items-center gap-1 p-2', folded && 'justify-center')}>
        {!folded && account && (
          <AccountMenu
            trigger={
              <button
                type='button'
                aria-label='Account menu'
                className={cn(
                  'flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-(--hover)',
                  RING
                )}
              >
                <Avatar name={account.displayName} src={account.avatarUrl} size={30} />
                <span className='min-w-0'>
                  <span className='block truncate leading-4.5 font-medium'>{account.displayName}</span>
                  <span className='block text-xs text-(--soft)'>{plan.name}</span>
                </span>
              </button>
            }
          />
        )}
        {!folded && !account && (
          <span className='flex flex-1 gap-2'>
            <Outline className='flex-1 rounded-full!' onClick={() => go('login')}>
              Sign in
            </Outline>
            <Main className='flex-1 rounded-full!' onClick={() => go('upgrade')}>
              Plans
            </Main>
          </span>
        )}
        {drawer ? (
          <IconButton
            label='Settings'
            className='size-9! rounded-full!'
            onClick={() => open({ kind: 'settings', tab: 'general' })}
          >
            <Settings {...icon} />
          </IconButton>
        ) : (
          <IconButton
            label={folded ? 'Expand sidebar' : 'Collapse sidebar'}
            className='size-9! rounded-full!'
            onClick={toggle}
          >
            {folded ? <ChevronsRight {...icon} /> : <ChevronsLeft {...icon} />}
          </IconButton>
        )}
      </div>
    </>
  );
}
