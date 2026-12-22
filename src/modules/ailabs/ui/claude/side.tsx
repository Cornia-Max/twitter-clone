import cn from 'clsx';
import { ChevronDown, FolderClosed, MessagesSquare, PanelLeft, Plus, Search, Shapes } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { AccountMenu } from '../chat/account-menu';
import { toggleFolded, useApp, useFolded } from '../chat/app';
import { IconButton, RING } from '../chat/kit';
import { usePlan } from '../chat/money';
import { History, SideRow } from '../chat/side';

const ROW = 'h-9 gap-3 rounded-lg px-2.5 text-[14px]';

export function Side(): React.JSX.Element {
  const { go, open, place, account, drawer } = useApp();
  const { plan } = usePlan();
  const folded = useFolded('claude') && !drawer;
  const toggle = (): void => toggleFolded('claude');
  const icon = { size: 18, strokeWidth: 1.6 };
  const rows = [
    {
      name: 'New chat',
      icon: (
        <span className='grid size-5 place-items-center rounded-full bg-(--ink)/10'>
          <Plus size={15} strokeWidth={1.8} />
        </span>
      ),
      run: () => go('home'),
      active: place.page === 'home'
    },
    { name: 'Search', icon: <Search {...icon} />, run: () => open({ kind: 'search' }), active: false },
    {
      name: 'Chats',
      icon: <MessagesSquare {...icon} />,
      run: () => go('recents'),
      active: place.page === 'recents'
    },
    {
      name: 'Projects',
      icon: <FolderClosed {...icon} />,
      run: () => go('projects'),
      active: ['projects', 'project'].includes(place.page)
    },
    {
      name: 'Artifacts',
      icon: <Shapes {...icon} />,
      run: () => go('artifacts'),
      active: place.page === 'artifacts'
    }
  ];
  return (
    <>
      <div
        className={cn(
          'flex h-13 shrink-0 items-center',
          folded ? 'justify-center' : 'justify-between pr-2 pl-4.5'
        )}
      >
        {!folded && (
          <span className='font-(family-name:--serif) text-[22px] leading-7 font-medium tracking-[-0.01em]'>
            Claude
          </span>
        )}
        {!drawer && (
          <IconButton label={folded ? 'Open sidebar' : 'Close sidebar'} onClick={toggle}>
            <PanelLeft {...icon} />
          </IconButton>
        )}
      </div>
      <nav aria-label='Claude' className={cn('grid gap-px', folded ? 'px-1.5' : 'px-2')}>
        {rows.map(({ name, icon: picture, run, active }) =>
          folded ? (
            <IconButton
              key={name}
              label={name}
              onClick={run}
              className={cn('mx-auto size-9! text-(--ink)!', active && 'bg-(--select)')}
            >
              {picture}
            </IconButton>
          ) : (
            <SideRow key={name} icon={picture} active={active} onClick={run} className={ROW}>
              {name}
            </SideRow>
          )
        )}
      </nav>
      <div className='thin-scrollbar mt-4 min-h-0 flex-1 overflow-y-auto px-2'>
        {!folded && (
          <History row='h-8.5 rounded-lg px-2.5 text-[14px]' heading='px-2.5 pb-1.5 text-xs text-(--soft)' />
        )}
      </div>
      <div
        className={cn('shrink-0 border-t border-(--line)', folded ? 'grid place-items-center py-2.5' : 'p-2')}
      >
        <AccountMenu
          trigger={
            <button
              type='button'
              aria-label='Account'
              className={cn(
                'flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg text-left hover:bg-(--hover)',
                RING,
                folded ? 'p-1' : 'w-full p-2'
              )}
            >
              <Avatar name={account?.displayName ?? ''} src={account?.avatarUrl} size={30} />
              {!folded && (
                <>
                  <span className='min-w-0 flex-1'>
                    <span className='block truncate leading-4.5 font-medium'>{account?.displayName}</span>
                    <span className='block text-xs text-(--soft)'>{plan.name} plan</span>
                  </span>
                  <ChevronDown size={15} strokeWidth={1.6} className='text-(--soft)' />
                </>
              )}
            </button>
          }
        />
      </div>
    </>
  );
}
