import { useState } from 'react';
import cn from 'clsx';
import { RelativeTime } from '@/ui/format';
import {
  block,
  deleteConversation,
  setConversation,
  useConversations,
  useMe,
  useRelation
} from '../../../engine';
import { Empty, Icon, IconButton, NameBadges, to, useActions, useNav, PhoneNotice, XMenu } from '../../../ui';
import { Drawer } from '../../../ui';
import { AvatarImage } from '../../../ui';
import { Chip } from '../parts';
import { Faces } from './faces';
import { isGroup, previewOf, spokenFor, titleOf } from './names';
import type { ConversationView } from '../../../engine';

type Filter = 'all' | 'unread' | 'groups';

export function Inbox({ requests, openId }: { requests: boolean; openId?: string }): React.JSX.Element {
  const { navigate, layout } = useNav();
  const me = useMe();
  const { inbox, requests: waiting } = useConversations();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [drawer, setDrawer] = useState(false);
  const wanted = query.trim().toLowerCase();
  const list = (requests ? waiting : inbox).filter(
    (view) =>
      (filter !== 'unread' || view.unread > 0) &&
      (filter !== 'groups' || isGroup(view)) &&
      (!wanted ||
        titleOf(view).toLowerCase().includes(wanted) ||
        view.others.some(({ handle }) => handle.toLowerCase().includes(wanted)) ||
        view.last?.text.toLowerCase().includes(wanted))
  );
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <header className='flex h-[53px] shrink-0 items-center gap-2 px-3'>
        {requests ? (
          <IconButton label='Back' onClick={() => navigate(to.messages)}>
            <Icon name='back' />
          </IconButton>
        ) : (
          layout === 'narrow' && (
            <button type='button' aria-label='Account menu' onClick={() => setDrawer(true)}>
              <AvatarImage account={me} size={32} />
            </button>
          )
        )}
        <h1
          className={cn(
            'min-w-0 flex-1 truncate text-xl font-bold',
            layout === 'narrow' && !requests && 'text-center'
          )}
        >
          {requests ? 'Message requests' : 'Chat'}
        </h1>
        <IconButton label='Message settings' onClick={() => navigate(`${to.messages}/settings`)}>
          <Icon name='gear' />
        </IconButton>
        <IconButton label='New message' onClick={() => navigate(`${to.messages}/compose`)}>
          <Icon name='compose' />
        </IconButton>
      </header>
      {drawer && <Drawer open onClose={() => setDrawer(false)} />}

      {!requests && (
        <div className='shrink-0 px-4 pb-2'>
          <label className='flex h-10 items-center gap-3 rounded-full border border-(--x-line-strong) px-4 focus-within:border-(--x-accent)'>
            <Icon name='search' size={17} className='text-(--x-dim)' />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder='Search'
              aria-label='Search messages'
              className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--x-dim)'
            />
            {query && (
              <button type='button' aria-label='Clear' onClick={() => setQuery('')}>
                <Icon name='close' size={16} />
              </button>
            )}
          </label>
          <div className='mt-3 flex gap-2' role='group' aria-label='Filter'>
            {(['all', 'unread', 'groups'] as const).map((id) => (
              <Chip key={id} on={filter === id} onClick={() => setFilter(id)}>
                {id === 'all' ? 'All' : id === 'unread' ? 'Unread' : 'Groups'}
              </Chip>
            ))}
          </div>
        </div>
      )}

      <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain'>
        <PhoneNotice />
        {requests && (
          <p className='border-b border-(--x-line) px-4 pb-4 text-[13px] leading-4 text-(--x-dim)'>
            Message requests from people you don’t follow live here. To reply to their messages, you need to
            accept the request.
          </p>
        )}
        {!requests && waiting.length > 0 && !wanted && filter === 'all' && (
          <button
            type='button'
            onClick={() => navigate(`${to.messages}/requests`)}
            className='flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-(--x-hover)'
          >
            <span className='grid size-10 place-items-center rounded-full border border-(--x-line-strong)'>
              <Icon name='mail' size={20} />
            </span>
            <span className='flex-1'>
              <b className='block'>Message requests</b>
              <span className='text-(--x-dim)'>
                {waiting.length === 1 ? '1 person you may know' : `${waiting.length} people you may know`}
              </span>
            </span>
            {waiting.some(({ unread }) => unread > 0) && (
              <span className='size-2 rounded-full bg-(--x-accent)' />
            )}
          </button>
        )}
        {list.map((view) => (
          <Row
            key={view.conversation.id}
            view={view}
            open={view.conversation.id === openId}
            meId={me?.id ?? ''}
          />
        ))}
        {!list.length &&
          (wanted || filter !== 'all' ? (
            <p className='px-8 py-10 text-center text-(--x-dim)'>
              {wanted
                ? `No results for “${query.trim()}”`
                : filter === 'unread'
                  ? 'You’re all caught up.'
                  : 'No group chats yet.'}
            </p>
          ) : requests ? (
            <Empty title='Nothing to see here'>
              When people you don’t follow write to you, it shows up here.
            </Empty>
          ) : (
            <Empty
              title='Welcome to your inbox!'
              action={{ label: 'Write a message', run: () => navigate(`${to.messages}/compose`) }}
            >
              Drop a line, share posts and more with private conversations between you and others on X.
            </Empty>
          ))}
      </div>
    </div>
  );
}

function Row({
  view,
  open,
  meId
}: {
  view: ConversationView;
  open: boolean;
  meId: string;
}): React.JSX.Element {
  const { navigate } = useNav();
  const { confirm, report, attempt } = useActions();
  const { conversation, others, last, unread } = view;
  const { id } = conversation;
  const one = others.length === 1 ? others[0] : undefined;
  const { blocked } = useRelation(one?.id);
  const bold = unread > 0;
  return (
    <div
      className={cn(
        'group relative mx-2 flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-colors duration-150 hover:bg-(--x-hover)',
        open && 'bg-(--x-field)!'
      )}
      onClick={() => navigate(to.conversation(id))}
      data-conversation={id}
    >
      <Faces people={others} size={48} />
      <div className='min-w-0 flex-1'>
        <div className='flex items-center gap-1'>
          <button
            type='button'
            className={cn(
              'flex min-w-0 items-center gap-0.5 text-left',
              bold ? 'font-bold' : 'font-semibold'
            )}
          >
            <span className='truncate'>{titleOf(view)}</span>
            {one && <NameBadges account={one} size={16} provenance={spokenFor(one)} />}
          </button>
          {conversation.muted && <Icon name='mute' size={14} className='shrink-0 text-(--x-dim)' />}
          {conversation.pinned && <Icon name='pinFill' size={13} className='shrink-0 text-(--x-dim)' />}
          <span className='ml-auto shrink-0 pl-2 text-[13px] text-(--x-dim)'>
            {last && <RelativeTime at={last.at} />}
          </span>
        </div>
        <div className='flex items-center gap-2'>
          <p
            className={cn('min-w-0 flex-1 truncate text-[14px]', bold ? 'text-(--x-text)' : 'text-(--x-dim)')}
          >
            {conversation.typingId ? <i>typing…</i> : previewOf(last, meId, others)}
          </p>
          {bold && (
            <span className='grid h-5 min-w-5 place-items-center rounded-full bg-(--x-accent) px-1.5 text-[12px] font-bold text-(--x-on-accent)'>
              {unread}
            </span>
          )}
        </div>
      </div>
      <span
        className='absolute top-1.5 right-1 rounded-full bg-(--x-bg) opacity-0 group-hover:opacity-100 focus-within:opacity-100 pointer-coarse:hidden'
        onClick={(event) => event.stopPropagation()}
      >
        <XMenu
          label='Conversation options'
          sheet={false}
          align='end'
          trigger={
            <IconButton label='More'>
              <Icon name='more' size={18} />
            </IconButton>
          }
          items={[
            {
              label: conversation.pinned ? 'Unpin conversation' : 'Pin conversation',
              icon: <Icon name='pin' size={18} />,
              onSelect: () => setConversation(id, { pinned: !conversation.pinned })
            },
            {
              label: conversation.muted ? 'Unsnooze conversation' : 'Snooze conversation',
              icon: <Icon name='mute' size={18} />,
              onSelect: () => setConversation(id, { muted: !conversation.muted })
            },
            one && {
              label: `Report @${one.handle}`,
              icon: <Icon name='flag' size={18} />,
              onSelect: () => report({ accountId: one.id })
            },
            one && {
              label: `${blocked ? 'Unblock' : 'Block'} @${one.handle}`,
              icon: <Icon name='block' size={18} />,
              onSelect: () => void attempt(() => block(one.id))
            },
            {
              label: 'Delete conversation',
              icon: <Icon name='trash' size={18} />,
              danger: true,
              onSelect: () =>
                confirm({
                  title: 'Leave conversation?',
                  text: 'This conversation will be deleted from your inbox. Other people in the conversation will still be able to see it.',
                  confirm: 'Leave',
                  danger: true,
                  run: () => {
                    deleteConversation(id);
                    if (open) navigate(to.messages, { replace: true });
                  }
                })
            }
          ]}
        />
      </span>
    </div>
  );
}
