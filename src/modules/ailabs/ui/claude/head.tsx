import cn from 'clsx';
import { ChevronDown, Ghost, Share } from 'lucide-react';
import { useApp } from '../chat/app';
import { ChatMenu } from '../chat/chat-menu';
import { IconButton, Outline, RING } from '../chat/kit';
import { MenuButton, PhonePill } from '../chat/phone-buttons';

const FLOATING = 'pointer-events-auto rounded-full bg-(--box) shadow-[0_2px_14px_rgb(0_0_0/0.10)]';

const PhoneBar = (): React.JSX.Element => (
  <div className='pointer-events-none absolute inset-x-0 top-0 z-10 flex bg-linear-to-b from-(--page) from-35% to-transparent pb-5! items-start justify-between p-3 @3xl/app:hidden'>
    <MenuButton className={FLOATING} />
    <PhonePill className={FLOATING} />
  </div>
);

export function Head(): React.JSX.Element {
  const { chat, place, go, open } = useApp();
  const home = place.page === 'home';
  const temporary = home && place.temporary;
  return (
    <>
      <PhoneBar />
      {chat ? (
        <header className='hidden h-12 shrink-0 items-center justify-between gap-3 px-4 @3xl/app:flex'>
          {chat.temporary ? (
            <span className='flex items-center gap-2 text-(--soft)'>
              <Ghost size={17} strokeWidth={1.6} /> Incognito chat
            </span>
          ) : (
            <ChatMenu
              chat={chat}
              share={false}
              trigger={
                <button
                  type='button'
                  className={cn(
                    'flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-(--hover)',
                    RING
                  )}
                >
                  <span className='truncate'>{chat.title}</span>
                  <ChevronDown size={15} strokeWidth={1.6} className='shrink-0' />
                </button>
              }
            />
          )}
          {!chat.temporary && (
            <Outline className='h-8!' onClick={() => open({ kind: 'share', chatId: chat.id })}>
              <Share size={15} strokeWidth={1.7} /> Share
            </Outline>
          )}
        </header>
      ) : (
        home && (
          <div className='absolute top-3 right-4 z-10 hidden @3xl/app:block'>
            <IconButton
              label={temporary ? 'Leave incognito chat' : 'Incognito chat'}
              aria-pressed={temporary}
              className={cn(temporary && 'bg-(--ink)! text-(--page)!')}
              onClick={() => go('home', '', { query: temporary ? '' : '?temporary-chat=true' })}
            >
              <Ghost size={19} strokeWidth={1.6} />
            </IconButton>
          </div>
        )
      )}
    </>
  );
}
