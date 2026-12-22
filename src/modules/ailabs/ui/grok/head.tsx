import cn from 'clsx';
import { Ellipsis, Ghost, Settings, Share } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { AccountMenu } from '../chat/account-menu';
import { useApp } from '../chat/app';
import { ChatMenu } from '../chat/chat-menu';
import { IconButton, Main, Outline, RING } from '../chat/kit';
import { MenuButton, PhonePill } from '../chat/phone-buttons';

export function Head(): React.JSX.Element {
  const { chat, place, go, open, account, product } = useApp();
  const home = place.page === 'home';
  const temporary = chat?.temporary || (home && place.temporary);
  const tabs = [
    { name: 'Ask', active: home || place.page === 'chat', run: () => go('home') },
    ...(product.drawsPictures
      ? [{ name: 'Imagine', active: place.page === 'images', run: () => go('images') }]
      : [])
  ];
  return (
    <header className='relative z-10 flex h-14 shrink-0 items-center gap-2 px-3'>
      <MenuButton className='bg-(--hover)' />
      <div className='absolute left-1/2 flex -translate-x-1/2 gap-5 @3xl/app:hidden'>
        {tabs.map(({ name, active, run }) => (
          <button
            key={name}
            type='button'
            aria-current={active ? 'page' : undefined}
            onClick={run}
            className={cn(
              'relative cursor-pointer py-2 text-[16px]',
              active ? 'font-semibold' : 'text-(--soft)'
            )}
          >
            {name}
            {active && (
              <span className='absolute bottom-0.5 left-1/2 h-0.5 w-5 -translate-x-1/2 rounded-full bg-(--faint)' />
            )}
          </button>
        ))}
      </div>
      {chat && (
        <span className='hidden min-w-0 truncate px-2 text-[15px] @3xl/app:block'>
          {chat.temporary ? 'Private chat' : chat.title}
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
      {home && (
        <IconButton
          label={temporary ? 'Leave private chat' : 'Private chat'}
          aria-pressed={Boolean(temporary)}
          className={cn('size-9! rounded-full!', temporary && 'bg-(--ink)! text-(--page)!')}
          onClick={() => go('home', '', { query: temporary ? '' : '?temporary-chat=true' })}
        >
          <Ghost size={18} strokeWidth={1.6} />
        </IconButton>
      )}
      <IconButton
        label='Settings'
        className='hidden size-9! rounded-full! @3xl/app:grid'
        onClick={() => open({ kind: 'settings', tab: 'general' })}
      >
        <Settings size={18} strokeWidth={1.6} />
      </IconButton>
      {!home && <PhonePill />}
      {account ? (
        <span className='hidden @3xl/app:block'>
          <AccountMenu
            side='bottom'
            trigger={
              <button
                type='button'
                aria-label='Account'
                className={cn('ml-1 block cursor-pointer rounded-full', RING)}
              >
                <Avatar name={account.displayName} src={account.avatarUrl} size={32} />
              </button>
            }
          />
        </span>
      ) : (
        <>
          <Outline className='hidden! rounded-full! @3xl/app:inline-flex!' onClick={() => go('login')}>
            Sign in
          </Outline>
          <Main
            className={cn('rounded-full! @max-3xl/app:px-3!', !home && '@max-3xl/app:hidden!')}
            onClick={() => go('login')}
          >
            Sign up
          </Main>
        </>
      )}
    </header>
  );
}
