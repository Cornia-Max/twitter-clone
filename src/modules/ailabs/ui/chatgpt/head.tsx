import cn from 'clsx';
import { Ellipsis, MessageCircleDashed, Share } from 'lucide-react';
import { useApp } from '../chat/app';
import { ChatMenu } from '../chat/chat-menu';
import { IconButton, Main, Outline } from '../chat/kit';
import { MenuButton, PhonePill } from '../chat/phone-buttons';

const FLOATING = 'pointer-events-auto bg-(--box) shadow-[0_2px_14px_rgb(0_0_0/0.10)]';

export function Head(): React.JSX.Element {
  const { chat, place, go, open, account } = useApp();
  const home = place.page === 'home';
  const temporary = chat?.temporary || (home && place.temporary);
  return (
    <>
      <div className='pointer-events-none absolute inset-x-0 top-0 z-10 flex bg-linear-to-b from-(--page) from-35% to-transparent pb-5! items-center justify-between p-3 @3xl/app:hidden'>
        <MenuButton className={FLOATING} />
        <span className='flex items-center gap-2'>
          {!account && (
            <Main className='pointer-events-auto rounded-full!' onClick={() => go('login')}>
              Log in
            </Main>
          )}
          <PhonePill className={FLOATING} />
        </span>
      </div>
      <header
        className={cn(
          'hidden h-13 shrink-0 items-center gap-2 px-4 @3xl/app:flex',
          !chat && !home && 'absolute top-0 right-0'
        )}
      >
        {(chat || home) && <span className='text-[18px] leading-7 font-medium'>ChatGPT</span>}
        {temporary && (
          <span className='rounded-full bg-(--hover) px-2.5 py-1 text-[13px] text-(--soft)'>
            Temporary chat
          </span>
        )}
        <span className='flex-1' />
        {chat && !chat.temporary && (
          <Outline
            className='h-9! rounded-full! border-0!'
            onClick={() => open({ kind: 'share', chatId: chat.id })}
          >
            <Share size={17} strokeWidth={1.7} /> Share
          </Outline>
        )}
        {chat && (
          <ChatMenu
            chat={chat}
            share={false}
            trigger={
              <IconButton label='Chat options' className='size-9! rounded-full! text-(--ink)!'>
                <Ellipsis size={19} />
              </IconButton>
            }
          />
        )}
        {home && account && (
          <IconButton
            label={temporary ? 'Turn off temporary chat' : 'Turn on temporary chat'}
            aria-pressed={Boolean(temporary)}
            className={cn('size-9! rounded-full! text-(--ink)!', temporary && 'bg-(--accent)/12!')}
            onClick={() => go('home', '', { query: temporary ? '' : '?temporary-chat=true' })}
          >
            <MessageCircleDashed size={19} strokeWidth={1.7} />
          </IconButton>
        )}
        {!account && (
          <>
            <Main className='rounded-full!' onClick={() => go('login')}>
              Log in
            </Main>
            <Outline className='rounded-full!' onClick={() => go('login')}>
              Sign up for free
            </Outline>
          </>
        )}
      </header>
    </>
  );
}
