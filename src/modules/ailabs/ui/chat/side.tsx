import cn from 'clsx';
import { Pin } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { ageGroup, listed, live } from '../../engine/chat/store';
import { useApp } from './app';
import { ChatMenu } from './chat-menu';
import { RING } from './kit';
import css from './look.module.css';
import type { ReactNode } from 'react';
import type { Chat } from '../../engine/chat/store';

export const SideRow = ({
  icon,
  children,
  active,
  onClick,
  className
}: {
  icon?: ReactNode;
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
  className?: string;
}): React.JSX.Element => (
  <button
    type='button'
    aria-current={active ? 'page' : undefined}
    onClick={onClick}
    className={cn(
      'flex w-full shrink-0 cursor-pointer items-center text-left',
      RING,
      active ? 'bg-(--select)' : 'hover:bg-(--hover)',
      className
    )}
  >
    {icon && <span className='grid size-5 shrink-0 place-items-center'>{icon}</span>}
    <span className='min-w-0 flex-1 truncate'>{children}</span>
  </button>
);

function ChatRow({ chat, className }: { chat: Chat; className: string }): React.JSX.Element {
  const { place, go } = useApp();
  const busy = live.use((s) => Boolean(s.byChat[chat.id]));
  const active = 'id' in place && place.id === chat.id;
  return (
    <li className='group/row relative'>
      <SideRow active={active} onClick={() => go('chat', chat.id)} className={cn(className, 'pr-9!')}>
        <span className={cn(busy && css.shimmer)}>{chat.title}</span>
      </SideRow>
      <span
        className={cn(
          'absolute inset-y-0 right-1 flex items-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100',
          active && 'opacity-100'
        )}
      >
        {chat.pinned && <Pin size={13} className='text-(--soft)' />}
        <ChatMenu chat={chat} />
      </span>
    </li>
  );
}

/** The history in a side bar, in groups by age or as one list. */
export function History({
  row,
  heading,
  grouped,
  most = 60
}: {
  row: string;
  heading: string;
  grouped?: boolean;
  most?: number;
}): React.JSX.Element {
  const { desk, skin, account } = useApp();
  const chats = listed(desk);
  const pinned = chats.filter((chat) => chat.pinned);
  const rest = chats.filter((chat) => !chat.pinned).slice(0, most);
  const groups: [string, Chat[]][] = [
    ...(pinned.length ? [['Pinned', pinned] as [string, Chat[]]] : []),
    ...(grouped
      ? Object.entries(Object.groupBy(rest, (chat) => ageGroup(chat.updatedAt, clock.now()))).map(
          ([name, list = []]) => [name, list] as [string, Chat[]]
        )
      : rest.length
        ? [[skin.words.recents, rest] as [string, Chat[]]]
        : [])
  ];
  if (!groups.length)
    return (
      <p className={cn(heading, 'leading-5')}>
        {account ? 'Your chats will appear here.' : 'Sign in to keep your chats.'}
      </p>
    );
  return (
    <>
      {groups.map(([name, list]) => (
        <section key={name} className='mb-3'>
          <h2 className={heading}>{name}</h2>
          <ul>
            {list.map((chat) => (
              <ChatRow key={chat.id} chat={chat} className={row} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
