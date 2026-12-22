import cn from 'clsx';
import { Ellipsis, MessageCircleDashed, Share } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { AccountMenu } from '../chat/account-menu';
import { useApp } from '../chat/app';
import { ChatMenu } from '../chat/chat-menu';
import { IconButton, Main, RING } from '../chat/kit';
import { usePlan } from '../chat/money';
import { MenuButton, PhonePill } from '../chat/phone-buttons';
import { ModelButton } from './composer';

export function Head(): React.JSX.Element {
  const { chat, place, go, open, account } = useApp();
  const { plan } = usePlan();
  const home = place.page === 'home';
  const temporary = chat?.temporary || (home && place.temporary);
  return (
    <header className='relative z-10 flex h-14 shrink-0 items-center gap-1 px-2 @3xl/app:h-16 @3xl/app:gap-2 @3xl/app:px-3'>
      <MenuButton />
      <span className='flex min-w-0 items-center text-[17px] leading-6 font-medium @3xl/app:hidden'>
        Gemini
        <ModelButton side='bottom' className='text-(--soft)' />
      </span>
      {chat && (
        <span className='hidden min-w-0 truncate px-2 text-[15px] @3xl/app:block'>
          {chat.temporary ? 'Temporary chat' : chat.title}
        </span>
      )}
      <span className='flex-1' />
      {chat && !chat.temporary && (
        <IconButton
          label='Share'
          className='hidden size-9! rounded-full! @3xl/app:grid'
          onClick={() => open({ kind: 'share', chatId: chat.id })}
        >
          <Share size={18} strokeWidth={1.6} />
        </IconButton>
      )}
      {chat && (
        <span className='hidden @3xl/app:block'>
          <ChatMenu
            chat={chat}
            share={false}
            trigger={
              <IconButton label='Chat options' className='size-9! rounded-full!'>
                <Ellipsis size={19} />
              </IconButton>
            }
          />
        </span>
      )}
      {home && account && (
        <IconButton
          label={temporary ? 'Leave temporary chat' : 'Temporary chat'}
          aria-pressed={Boolean(temporary)}
          className={cn('size-9! rounded-full!', temporary && 'bg-(--select)!')}
          onClick={() => go('home', '', { query: temporary ? '' : '?temporary-chat=true' })}
        >
          <MessageCircleDashed size={19} strokeWidth={1.6} />
        </IconButton>
      )}
      {account && plan.monthlyCents === 0 && (
        <Main
          className='hidden! rounded-full! bg-(--select)! text-(--ink)! @3xl/app:inline-flex!'
          onClick={() => go('upgrade')}
        >
          Upgrade
        </Main>
      )}
      {!home && <PhonePill />}
      {account ? (
        <AccountMenu
          side='bottom'
          trigger={
            <button
              type='button'
              aria-label='Account'
              className={cn('ml-1 cursor-pointer rounded-full', RING)}
            >
              <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
            </button>
          }
        />
      ) : (
        <Main className='rounded-full! px-3! text-[15px]! font-normal!' onClick={() => go('login')}>
          Sign in
        </Main>
      )}
    </header>
  );
}
