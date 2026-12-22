import { useMemo } from 'react';
import cn from 'clsx';
import { useMyId } from '../../../engine';
import { Icon, to, useNav, XButton } from '../../../ui';
import { Chat } from './chat';
import { ChatInfo } from './info';
import { Inbox } from './inbox';
import { NewMessage } from './new-message';
import { MessageSettings } from './settings';
import type { MoreScreenProps } from '../../../ui';

/** X Chat: the list, and beside it (or on top of it, on a phone) the open conversation. */
export default function Messages({ path }: MoreScreenProps): React.JSX.Element | null {
  const { layout, navigate } = useNav();
  const me = useMyId();
  const [pathname, search = ''] = path.split('?');
  const [, second, third] = pathname.split('/').filter(Boolean);
  const query = useMemo(() => new URLSearchParams(search), [search]);
  const phone = layout === 'narrow';
  if (!me) return null;

  const requests = second === 'requests';
  const inside =
    second === 'compose' ? (
      <NewMessage
        key={search}
        toHandle={query.get('to') ?? undefined}
        text={query.get('text') ?? undefined}
        postId={query.get('post') ?? undefined}
      />
    ) : second === 'settings' ? (
      <MessageSettings />
    ) : second && !requests ? (
      third === 'info' ? (
        <ChatInfo key={second} id={second} />
      ) : (
        <Chat
          key={second}
          id={second}
          draft={query.get('text') ?? undefined}
          postId={query.get('post') ?? undefined}
        />
      )
    ) : null;

  if (phone) return inside ?? <Inbox requests={requests} />;
  return (
    <div className='flex h-full min-h-0'>
      <div className={cn('h-full min-h-0 w-[38%] max-w-[390px] min-w-[290px] border-r border-(--x-line)')}>
        <Inbox requests={requests} openId={second} />
      </div>
      <div className='h-full min-h-0 min-w-0 flex-1'>
        {inside ?? (
          <div className='grid h-full place-items-center'>
            <div className='flex max-w-[340px] flex-col items-center p-8 text-center'>
              <span className='mb-4 grid size-16 place-items-center rounded-full border border-(--x-line-strong)'>
                <Icon name='mail' size={28} />
              </span>
              <h2 className='text-xl font-bold'>Start a conversation</h2>
              <p className='mt-1 text-(--x-dim)'>
                Choose from your existing conversations, or start a new one.
              </p>
              <XButton className='mt-5' onClick={() => navigate(`${to.messages}/compose`)}>
                New chat
              </XButton>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
