import { useState } from 'react';
import cn from 'clsx';
import { useAccount } from '@/world/accounts';
import { playerName, usePlayer } from '@/world/player';
import { clock, DAY, MINUTE, useNow } from '@/kernel/clock';
import { copyText } from '@/os/share-sheet';
import { toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { SimMark } from '@/ui/sim-mark';
import { useLongPress, useSwipe } from '@/ui/gestures';
import { codeIn } from '../../engine/codes';
import { setBlocked } from '../../engine/contacts';
import { isTyping } from '../../engine/texting';
import { changeThread, deleteThread, folderOf, isSuspect, markRead } from '../../engine/threads';
import { clockText, dayAt, dayText, deviceZone } from '../../engine/time';
import { confirmThat, Empty, Fab, Face, Icon, IconBtn, More, TAP, useScrolled } from '../kit';
import type { Folder, Thread } from '../../engine/threads';
import type { SurfaceProps } from '@/contracts/module';

export function shortTime(at: number, now: number): string {
  const ago = now - at;
  if (ago < MINUTE) return 'Now';
  if (ago < 60 * MINUTE) return `${Math.floor(ago / MINUTE)} min`;
  const zone = deviceZone();
  const day = dayAt(at, zone);
  if (day === dayAt(now, zone)) return clockText(at, zone);
  if (ago < 6 * DAY) return dayText(day, { weekday: 'short' });
  return dayText(day, {
    month: 'short',
    day: 'numeric',
    ...(day.slice(0, 4) !== dayAt(now, zone).slice(0, 4) && { year: 'numeric' })
  });
}

const TITLE: Record<Folder, string> = { inbox: 'Messages', archived: 'Archived', spam: 'Spam & blocked' };

export function ThreadList({
  threads,
  folder,
  open,
  navigate,
  back,
  web
}: {
  threads: Thread[];
  folder: Folder;
  open?: string;
  navigate: SurfaceProps['navigate'];
  back: () => void;
  web: boolean;
}): React.JSX.Element {
  const [picked, setPicked] = useState<string[]>([]);
  const [scrolled, onScroll] = useScrolled();
  const now = useNow(MINUTE / 4);
  const me = usePlayer();
  const google = useAccount('google');
  const shown = threads.filter((t) => folderOf(t) === folder);
  const chosen = shown.filter(({ key }) => picked.includes(key));
  const each = (act: (thread: Thread) => void): void => {
    chosen.forEach(act);
    setPicked([]);
  };

  const archive = (list: Thread[], archived: boolean): void => {
    for (const { key } of list) changeThread(key, (meta) => void (meta.archived = archived || undefined));
    setPicked([]);
    toast(
      `${list.length === 1 ? 'Conversation' : `${list.length} conversations`} ${archived ? 'archived' : 'unarchived'}`,
      {
        label: 'Undo',
        run: () => {
          for (const { key } of list)
            changeThread(key, (meta) => void (meta.archived = !archived || undefined));
        }
      }
    );
  };
  const askDelete = async (): Promise<void> => {
    const n = chosen.length;
    if (
      await confirmThat({
        title: n === 1 ? 'Delete conversation?' : `Delete ${n} conversations?`,
        text: 'This is permanent and can’t be undone',
        yes: 'Delete'
      })
    )
      each(({ key }) => deleteThread(key));
  };

  return (
    <section className='relative flex h-full flex-col'>
      {chosen.length ? (
        <header className='flex h-16 shrink-0 items-center bg-(--highest) px-1'>
          <IconBtn icon='close' label='Close selection' onClick={() => setPicked([])} />
          <span className='flex-1 px-2 text-[22px]'>{chosen.length}</span>
          {folder === 'inbox' && (
            <IconBtn
              icon={chosen.every((t) => t.meta.pinned) ? 'keep_off' : 'keep'}
              label={chosen.every((t) => t.meta.pinned) ? 'Unpin' : 'Pin'}
              onClick={() => {
                const pin = !chosen.every((t) => t.meta.pinned);
                each(({ key }) => changeThread(key, (meta) => void (meta.pinned = pin || undefined)));
              }}
            />
          )}
          {folder !== 'spam' && (
            <IconBtn
              icon={folder === 'archived' ? 'unarchive' : 'archive'}
              label={folder === 'archived' ? 'Unarchive' : 'Archive'}
              onClick={() => archive(chosen, folder !== 'archived')}
            />
          )}
          <IconBtn icon='delete' label='Delete' onClick={() => void askDelete()} />
          <More
            items={[
              {
                label: chosen.some((t) => t.unread) ? 'Mark as read' : 'Mark as unread',
                onSelect: () => {
                  const read = chosen.some((t) => t.unread);
                  each(({ key }) => markRead(key, read));
                }
              },
              {
                label: chosen.every((t) => t.meta.muted) ? 'Unmute' : 'Mute notifications',
                onSelect: () => {
                  const mute = !chosen.every((t) => t.meta.muted);
                  each(({ key }) => changeThread(key, (meta) => void (meta.muted = mute || undefined)));
                }
              },
              folder === 'spam'
                ? {
                    label: 'Not spam',
                    onSelect: () =>
                      each(({ key, address }) => {
                        setBlocked(address, false);
                        changeThread(key, (meta) => {
                          delete meta.spam;
                          meta.trusted = true;
                        });
                      })
                  }
                : {
                    label: 'Block & report spam',
                    onSelect: () =>
                      each(({ key, address }) => {
                        setBlocked(address, true);
                        changeThread(key, (meta) => void (meta.spam = true));
                      })
                  },
              { label: 'Select all', onSelect: () => setPicked(shown.map(({ key }) => key)) }
            ]}
          />
        </header>
      ) : (
        <header className='flex h-16 shrink-0 items-center px-1'>
          {folder === 'inbox' ? (
            <span className='pl-3'>{web && <BrandLogo brand='messages' size={28} />}</span>
          ) : (
            <IconBtn icon='arrow_back' label='Back' onClick={() => (folder ? back() : navigate('/'))} />
          )}
          <h1 className='min-w-0 flex-1 truncate px-2 text-[22px]'>{TITLE[folder]}</h1>
          <IconBtn icon='search' label='Search' onClick={() => navigate('/search')} />
          <More
            trigger={
              folder === 'inbox' ? (
                <button
                  type='button'
                  aria-label='Account and settings'
                  className='grid size-12 place-items-center rounded-full'
                >
                  <Face
                    name={google?.displayName ?? playerName()}
                    src={google?.avatarUrl ?? me?.avatarUrl}
                    own
                    size={32}
                  />
                </button>
              ) : undefined
            }
            items={[
              {
                label: 'Mark all as read',
                icon: <Icon name='mark_chat_read' />,
                onSelect: () => shown.forEach(({ key }) => markRead(key))
              },
              folder !== 'archived' && {
                label: 'Archived',
                icon: <Icon name='archive' />,
                onSelect: () => navigate('/archived')
              },
              folder !== 'spam' && {
                label: 'Spam & blocked',
                icon: <Icon name='report' />,
                onSelect: () => navigate('/spam')
              },
              { label: 'Starred', icon: <Icon name='star' />, onSelect: () => navigate('/starred') },
              'divider',
              {
                label: 'Messages settings',
                icon: <Icon name='settings' />,
                onSelect: () => navigate('/settings')
              }
            ]}
          />
        </header>
      )}
      <div onScroll={onScroll} className='min-h-0 flex-1 overflow-y-auto px-2 pb-28'>
        {shown.length ? (
          <ul>
            {shown.map((thread) => (
              <Row
                key={thread.key}
                thread={thread}
                now={now}
                open={open === thread.key}
                picked={picked.includes(thread.key)}
                picking={!!picked.length}
                onPick={() =>
                  setPicked((all) =>
                    all.includes(thread.key) ? all.filter((k) => k !== thread.key) : [...all, thread.key]
                  )
                }
                onOpen={() => navigate(`/thread/${encodeURIComponent(thread.address)}`, { replace: !!open })}
                onArchive={folder === 'spam' ? undefined : () => archive([thread], folder !== 'archived')}
              />
            ))}
          </ul>
        ) : folder === 'inbox' ? (
          <Empty
            icon='chat'
            title='No conversations'
            text='Once you start a new conversation, you’ll see it listed here'
          />
        ) : folder === 'archived' ? (
          <Empty
            icon='archive'
            title='No archived conversations'
            text='Archived conversations stay here until a new message arrives'
          />
        ) : (
          <Empty
            icon='shield'
            title='No spam'
            text='Messages from blocked numbers and reported senders land here'
          />
        )}
      </div>
      {folder === 'inbox' && !picked.length && (
        <Fab
          icon='chat'
          label='Start chat'
          extended={!scrolled}
          onClick={() => navigate('/new')}
          className='absolute right-4 bottom-6'
        />
      )}
    </section>
  );
}

function Row({
  thread,
  now,
  open,
  picked,
  picking,
  onPick,
  onOpen,
  onArchive
}: {
  thread: Thread;
  now: number;
  open: boolean;
  picked: boolean;
  picking: boolean;
  onPick: () => void;
  onOpen: () => void;
  onArchive?: () => void;
}): React.JSX.Element {
  const { shown, last, waiting, unread, meta, key } = thread;
  const [drag, setDrag] = useState(0);
  const press = useLongPress(onPick);
  const swipe = useSwipe({
    onLeft: onArchive,
    onRight: onArchive,
    onMove: (delta) => setDrag(delta?.dx ?? 0),
    threshold: 110,
    disabled: picking || !onArchive
  });
  const typing = isTyping(key, now) && now - clock.now() < 1000;
  const failed = waiting?.state === 'failed';
  const suspect = isSuspect(thread);
  const code = unread && last?.direction === 'in' && now - last.at < 30 * MINUTE ? codeIn(last.body) : null;
  const text = typing
    ? 'typing…'
    : meta.draft
      ? meta.draft
      : failed
        ? 'Not sent. Tap to try again.'
        : last
          ? `${last.direction === 'out' ? 'You: ' : ''}${last.body || 'Photo'}`
          : waiting
            ? `Scheduled: ${waiting.body}`
            : '';
  return (
    <li className='relative overflow-hidden rounded-2xl'>
      {!!drag && (
        <span
          className={cn(
            'absolute inset-0 flex items-center bg-(--green) px-6 text-(--on-green)',
            drag < 0 && 'justify-end'
          )}
        >
          <Icon name={meta.archived ? 'unarchive' : 'archive'} />
        </span>
      )}
      <div
        {...swipe}
        onPointerDown={(event) => {
          press.onPointerDown(event);
          swipe.onPointerDown(event);
        }}
        onPointerMove={(event) => {
          press.onPointerMove(event);
          swipe.onPointerMove(event);
        }}
        onPointerUp={(event) => {
          press.onPointerUp();
          swipe.onPointerUp(event);
        }}
        onPointerCancel={(event) => {
          press.onPointerCancel();
          swipe.onPointerCancel(event);
        }}
        onPointerLeave={press.onPointerLeave}
        onContextMenu={press.onContextMenu}
        onClickCapture={(event) => {
          press.onClickCapture(event);
          swipe.onClickCapture(event);
        }}
        style={{ ...swipe.style, transform: drag ? `translateX(${drag}px)` : undefined }}
        className={cn('rounded-2xl', picked || open ? 'bg-(--tint) dark:bg-(--active)' : 'bg-(--page)')}
      >
        <button
          type='button'
          onClick={picking ? onPick : onOpen}
          className={cn('flex min-h-[76px] w-full items-center gap-4 rounded-2xl px-3 py-2.5 text-left', TAP)}
        >
          {picked ? (
            <span className='grid size-12 shrink-0 place-items-center rounded-full bg-(--primary) text-(--on-primary)'>
              <Icon name='check' />
            </span>
          ) : (
            <Face
              name={shown.name}
              src={shown.avatarUrl}
              size={48}
              unknown={!shown.known}
              business={shown.business || (shown.known && !shown.actorId && !shown.contactId)}
              spam={suspect || !!meta.spam}
            />
          )}
          <span className='min-w-0 flex-1'>
            <span className={cn('flex items-center gap-1.5 text-base leading-6', unread && 'font-bold')}>
              <span className='truncate'>{shown.name}</span>
              {shown.simulated && <SimMark provenance='simulated' />}
              {meta.muted && <Icon name='notifications_off' size={16} className='text-(--sub)' />}
            </span>
            <span
              className={cn(
                'block truncate text-sm leading-5',
                unread ? 'font-bold' : 'text-(--sub)',
                failed && !meta.draft && 'text-(--error)!',
                typing && 'text-(--primary)!'
              )}
            >
              {meta.draft && !typing && <span className='text-(--primary) italic'>Draft: </span>}
              {suspect && !meta.draft && <span className='text-(--error)'>Suspected spam · </span>}
              {text}
            </span>
          </span>
          <span className='flex shrink-0 flex-col items-end gap-2 self-start pt-1'>
            <span className={cn('text-xs leading-5', unread ? 'font-bold' : 'text-(--sub)')}>
              {last || waiting ? shortTime(last?.at ?? waiting?.at ?? now, now) : ''}
            </span>
            <span className='flex items-center gap-1.5'>
              {meta.pinned && <Icon name='keep_fill' size={16} className='text-(--sub)' />}
              {!!unread && (
                <span aria-label={`${unread} unread`} className='size-2.5 rounded-full bg-(--primary)' />
              )}
            </span>
          </span>
        </button>
        {code && !picking && (
          <div className='-mt-1 pb-3 pl-19'>
            <CopyCode code={code} />
          </div>
        )}
      </div>
    </li>
  );
}

export function CopyCode({ code }: { code: string }): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <button
      type='button'
      onClick={() => {
        void copyText(code).then((ok) => {
          setDone(ok);
          toast(ok ? 'Code copied' : 'Copying is not allowed in this browser');
        });
      }}
      className={cn(
        'inline-flex h-8 items-center gap-2 rounded-full border border-(--line) bg-(--surface) px-3 text-sm font-medium text-(--primary)',
        TAP
      )}
    >
      <Icon name={done ? 'check' : 'content_copy'} size={18} />
      Copy “{code}”
    </button>
  );
}
