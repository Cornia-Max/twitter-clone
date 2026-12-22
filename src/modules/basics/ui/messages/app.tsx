import { useEffect } from 'react';
import cn from 'clsx';
import { contactsState } from '../../engine/contacts-state';
import { threadKey } from '../../engine/numbers';
import { threadsState } from '../../engine/threads-state';
import { allThreads } from '../../engine/threads';
import { sms } from '@/world/comms';
import { actors } from '@/world/actors';
import { Icon, routeOf } from '../kit';
import { Root } from '../root';
import { Conversation } from './conversation';
import { Details } from './details';
import { ThreadList } from './list';
import { NewMessage } from './new-message';
import { SearchMessages, StarredMessages } from './search';
import { MessageSettings } from './settings';
import type { SurfaceProps } from '@/contracts/module';
import type { Thread } from '../../engine/threads';

export function useThreads(): Thread[] {
  sms.use();
  threadsState.use();
  contactsState.use();
  // A new name or picture changes the list; a new memory does not.
  actors.use((s) => Object.keys(s.byId).length);
  return allThreads();
}

export default function Messages({ path, navigate, back, surface }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page = 'inbox', id, sub] = parts;
  const threads = useThreads();
  const open = page === 'thread' && id ? threadKey(id) : undefined;
  const folder = page === 'archived' || page === 'spam' ? page : 'inbox';

  // On a wide screen the newest conversation is open beside the list, as on a tablet.
  useEffect(() => {
    if (page === 'compose') navigate(`/new?${query}`, { replace: true });
  }, [page, query, navigate]);

  const detail =
    page === 'thread' && id ? (
      sub === 'details' ? (
        <Details key={open} threadId={id} navigate={navigate} back={back} />
      ) : (
        <Conversation
          key={open}
          address={id}
          navigate={navigate}
          back={back}
          focus={query.get('message') ?? undefined}
        />
      )
    ) : page === 'new' ? (
      <NewMessage
        key={path}
        to={query.get('to') ?? query.get('address') ?? ''}
        body={query.get('body') ?? ''}
        media={query.get('media') ?? undefined}
        navigate={navigate}
        back={back}
      />
    ) : page === 'search' ? (
      <SearchMessages threads={threads} navigate={navigate} back={back} />
    ) : page === 'starred' ? (
      <StarredMessages navigate={navigate} back={back} />
    ) : page === 'settings' ? (
      <MessageSettings navigate={navigate} back={back} />
    ) : null;

  return (
    <Root className='bg-(--page)'>
      <div
        className={cn(
          'h-full min-w-0 flex-1 @min-[50rem]:max-w-[25rem] @min-[50rem]:min-w-80',
          detail && 'hidden @min-[50rem]:block'
        )}
      >
        <ThreadList
          threads={threads}
          folder={folder}
          open={open}
          navigate={navigate}
          back={back}
          web={surface === 'web'}
        />
      </div>
      <div className={cn('h-full min-w-0 flex-1', !detail && 'hidden @min-[50rem]:block')}>
        {detail ?? (
          <div className='grid h-full place-items-center p-8'>
            <div className='max-w-96 text-center text-(--sub)'>
              <span className='mx-auto mb-6 grid size-28 place-items-center rounded-full bg-(--tint) text-(--on-tint)'>
                <Icon name='chat' size={52} />
              </span>
              <h2 className='text-2xl text-(--text)'>Google Messages</h2>
              <p className='mt-2 text-sm leading-5'>Choose a conversation on the left, or start a new one.</p>
            </div>
          </div>
        )}
      </div>
    </Root>
  );
}
