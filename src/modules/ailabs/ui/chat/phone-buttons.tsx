import cn from 'clsx';
import { Ellipsis, SquarePen } from 'lucide-react';
import { useApp } from './app';
import { ChatMenu } from './chat-menu';
import { IconButton } from './kit';

/** Android menu button of all of these apps: a long line and a short one. */
export const MenuButton = ({ className }: { className?: string }): React.JSX.Element => {
  const { setDrawer } = useApp();
  return (
    <IconButton
      label='Open menu'
      className={cn('size-11! rounded-full! text-(--ink)! @3xl/app:hidden', className)}
      onClick={() => setDrawer(true)}
    >
      <svg
        width={20}
        height={20}
        viewBox='0 0 20 20'
        fill='none'
        stroke='currentColor'
        strokeWidth={1.6}
        strokeLinecap='round'
        aria-hidden
      >
        <path d='M3 7h14M3 13h9' />
      </svg>
    </IconButton>
  );
};

/** New chat and the options of this one, in one pill. */
export const PhonePill = ({ className }: { className?: string }): React.JSX.Element => {
  const { chat, go } = useApp();
  return (
    <div className={cn('flex h-11 items-center rounded-full px-1 @3xl/app:hidden', className)}>
      <IconButton
        label='New chat'
        className='size-10! rounded-full! text-(--ink)!'
        onClick={() => go('home')}
      >
        <SquarePen size={19} strokeWidth={1.7} />
      </IconButton>
      {chat && (
        <ChatMenu
          chat={chat}
          share={!chat.temporary}
          trigger={
            <IconButton label='Chat options' className='size-10! rounded-full! text-(--ink)!'>
              <Ellipsis size={20} />
            </IconButton>
          }
        />
      )}
    </div>
  );
};
