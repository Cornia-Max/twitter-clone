import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { brainAvailable } from '@/brain';
import { secrets } from '@/world/settings';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { openApp, openUrl, toast, useOnScreen } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { useLongPress } from '@/ui/gestures';
import { hasPayCards, PayCards } from '@/ui/pay';
import { Media } from '@/ui/media';
import { Overlay } from '@/os/surface';
import { SimulatedEmergency } from '@/ui/real-help';
import { textHelp } from '@/world/emergency-numbers';
import { makeItTrue } from '@/world/story/open';
import { SimMark } from '@/ui/sim-mark';
import { Popover } from '@/ui/popover';
import { EmojiPicker } from '@/ui/emoji-picker';
import { codeIn, partsOf } from '../../engine/codes';
import { setBlocked } from '../../engine/contacts';
import { kindOfNumber, prettyNumber } from '../../engine/numbers';
import { cancelLater, isTyping, retry, sendLater, sendText } from '../../engine/texting';
import { threadsState } from '../../engine/threads-state';
import {
  changeThread,
  deleteMessages,
  deleteThread,
  isSuspect,
  markRead,
  threadOf
} from '../../engine/threads';
import { clockText, dayAt, dayText, deviceZone } from '../../engine/time';
import { Alert, Btn, confirmThat, Face, Icon, IconBtn, M3, MENU_LOOK, More, SearchField, TAP } from '../kit';
import { MenuItems } from '@/ui/menu';
import { useThreads } from './app';
import { Composer, laterText } from './composer';
import { CopyCode } from './list';
import { WritingHelp } from './writing-help';
import type { SmsMessage } from '@/contracts/comms';
import type { MediaItem } from '@/contracts/common';
import type { SurfaceProps } from '@/contracts/module';

const REACTIONS = ['😍', '👍', '😂', '😮', '😢', '👎'];
/** Messages this close together belong to one bubble group. */
const GROUP = MINUTE;

const sideOf = (m: SmsMessage): 'in' | 'out' => m.direction;

export function Conversation({
  address,
  navigate,
  back,
  focus
}: {
  address: string;
  navigate: SurfaceProps['navigate'];
  back: () => void;
  focus?: string;
}): React.JSX.Element {
  useThreads();
  secrets.use();
  const { reactions, seen, undelivered, media, starred, pending } = threadsState.use();
  const now = useNow(SECOND);
  const thread = threadOf(address);
  const { key, shown, messages, meta, rcs } = thread;
  const [draft, setDraft] = useState(meta.draft ?? '');
  const [told, setTold] = useState<string | null>(focus ?? null);
  const [menu, setMenu] = useState<{ message: SmsMessage; at: { x: number; y: number } } | null>(null);
  const [info, setInfo] = useState<SmsMessage | null>(null);
  const [picture, setPicture] = useState<MediaItem | null>(null);
  const [search, setSearch] = useState<string | null>(null);
  const [away, setAway] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const zone = deviceZone();
  const kind = kindOfNumber(thread.address);
  const suspect = isSuspect(thread);
  const typing = isTyping(key, now);
  const waiting = pending.filter((p) => p.thread === thread.address);

  const onScreen = useOnScreen('messages');
  useEffect(() => {
    if (thread.unread && onScreen) markRead(key);
  }, [key, thread.unread, onScreen]);

  const latestDraft = useRef(draft);
  useEffect(() => void (latestDraft.current = draft), [draft]);
  useEffect(
    () => () => {
      const text = latestDraft.current.trim();
      changeThread(key, (m) => {
        if (text) m.draft = text;
        else delete m.draft;
      });
    },
    [key]
  );

  const count = messages.length + waiting.length + Number(typing);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (box && !focus) box.scrollTop = box.scrollHeight;
  }, [count, focus]);
  useEffect(() => {
    if (focus) document.getElementById(`sms-${focus}`)?.scrollIntoView({ block: 'center' });
  }, [focus]);

  const hits = search?.trim()
    ? messages.filter((m) => m.body.toLowerCase().includes(search.trim().toLowerCase()))
    : [];
  const [hit, setHit] = useState(0);
  const current = hits.at(-1 - (hit % Math.max(1, hits.length)));
  useEffect(() => {
    if (current) document.getElementById(`sms-${current.id}`)?.scrollIntoView({ block: 'center' });
  }, [current]);

  const lastOut = messages.findLast((m) => m.direction === 'out');
  const statusOf = (m: SmsMessage): string => {
    if (undelivered.includes(m.id)) return 'Not delivered. This number is not in service.';
    if (!rcs) return 'Sent';
    const seenAt = seen[m.id];
    return seenAt && seenAt <= now ? 'Read' : now - m.at > 2 * SECOND ? 'Delivered' : 'Sending…';
  };
  const answersAlone = kind === 'short' || !/\d/.test(thread.address);
  const silent = !answersAlone && kind === 'line' && !brainAvailable('react');

  const report = (): void => {
    setBlocked(thread.address, true);
    changeThread(key, (m) => void (m.spam = true));
    toast('Blocked and reported as spam', {
      label: 'Undo',
      run: () => {
        setBlocked(thread.address, false);
        changeThread(key, (m) => void delete m.spam);
      }
    });
    back();
  };

  const call = (): void => openApp('phone', `/dial?number=${encodeURIComponent(thread.address)}`);
  const react = (message: SmsMessage, emoji: string): void =>
    threadsState.set((s) => {
      const old = s.reactions[message.id];
      s.reactions[message.id] = { ...old, mine: old?.mine === emoji ? undefined : emoji };
    });

  return (
    <section className='relative flex h-full flex-col bg-(--page)'>
      {search === null ? (
        <header className='flex h-16 shrink-0 items-center px-1'>
          <span className='@min-[50rem]:hidden'>
            <IconBtn icon='arrow_back' label='Back' onClick={back} />
          </span>
          <button
            type='button'
            onClick={() => navigate(`/thread/${encodeURIComponent(thread.address)}/details`)}
            className={cn(
              'flex min-w-0 flex-1 items-center gap-3 rounded-full py-1 pr-2 pl-1 text-left @min-[50rem]:ml-3',
              TAP
            )}
          >
            <Face
              name={shown.name}
              src={shown.avatarUrl}
              unknown={!shown.known}
              business={shown.business || (shown.known && !shown.actorId && !shown.contactId)}
              spam={suspect || !!meta.spam}
            />
            <span className='flex min-w-0 items-center gap-2 text-[19px] leading-6'>
              <span className='truncate'>{shown.name}</span>
              {shown.simulated && <SimMark provenance='simulated' />}
            </span>
          </button>
          {kind === 'line' && (
            <IconBtn icon='call_fill' label='Call' onClick={call} className='text-(--sub)' />
          )}
          <More
            items={[
              {
                label: 'Details',
                onSelect: () => navigate(`/thread/${encodeURIComponent(thread.address)}/details`)
              },
              !shown.known &&
                kind === 'line' && {
                  label: 'Add contact',
                  onSelect: () => openApp('contacts', `/new?phone=${encodeURIComponent(thread.address)}`)
                },
              { label: 'Search', onSelect: () => setSearch('') },
              {
                label: meta.archived ? 'Unarchive' : 'Archive',
                onSelect: () => {
                  changeThread(key, (m) => void (m.archived = !m.archived || undefined));
                  back();
                }
              },
              {
                label: meta.muted ? 'Unmute' : 'Mute',
                onSelect: () => changeThread(key, (m) => void (m.muted = !m.muted || undefined))
              },
              {
                label: 'Delete',
                onSelect: () =>
                  void confirmThat({
                    title: 'Delete conversation?',
                    text: 'This is permanent and can’t be undone',
                    yes: 'Delete'
                  }).then((yes) => {
                    if (!yes) return;
                    back();
                    deleteThread(key);
                  })
              },
              thread.blocked || meta.spam
                ? {
                    label: 'Unblock',
                    onSelect: () => {
                      setBlocked(thread.address, false);
                      changeThread(key, (m) => void delete m.spam);
                    }
                  }
                : { label: 'Block & report spam', onSelect: report }
            ]}
          />
        </header>
      ) : (
        <div className='flex items-center'>
          <SearchField
            className='flex-1'
            placeholder='Search this conversation'
            value={search}
            onChange={(value) => {
              setSearch(value);
              setHit(0);
            }}
            onClose={() => setSearch(null)}
          />
          {!!search && (
            <span className='flex items-center pr-1 text-sm text-(--sub)'>
              {hits.length ? `${(hit % hits.length) + 1}/${hits.length}` : 'No results'}
              <IconBtn
                icon='expand_less'
                label='Older'
                size={40}
                disabled={!hits.length}
                onClick={() => setHit(hit + 1)}
              />
              <IconBtn
                icon='expand_more'
                label='Newer'
                size={40}
                disabled={!hits.length}
                onClick={() => setHit(hit + hits.length - 1)}
              />
            </span>
          )}
        </div>
      )}

      <div className='relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[28px] bg-(--surface) @min-[50rem]:mr-3 @min-[50rem]:mb-3 @min-[50rem]:rounded-[28px]'>
        {suspect && (
          <div className='mx-3 mt-3 rounded-2xl border border-[#A8C7FA] p-4 dark:border-(--line)'>
            <div className='flex gap-4'>
              <Icon name='report' className='text-(--error)' />
              <div className='flex-1'>
                <p className='text-base'>Suspected spam</p>
                <p className='mt-1 text-sm leading-5 text-(--sub)'>
                  Help stop incoming spam by reporting this message
                </p>
              </div>
            </div>
            <div className='mt-2 flex justify-end'>
              <Btn onClick={() => changeThread(key, (m) => void (m.trusted = true))}>Not spam</Btn>
              <Btn onClick={report}>Report spam</Btn>
            </div>
          </div>
        )}
        <div
          ref={scroller}
          onScroll={({ currentTarget: box }) =>
            setAway(box.scrollHeight - box.scrollTop - box.clientHeight > 300)
          }
          className='min-h-0 flex-1 overflow-y-auto px-3 pt-4'
        >
          <div className='mx-auto flex min-h-full max-w-[52rem] flex-col justify-end pb-3'>
            <p className='mx-auto mb-6 flex items-center gap-2 text-sm text-(--sub)'>
              {rcs ? <Icon name='lock' size={16} /> : null}
              {answersAlone
                ? `Texting with ${prettyNumber(thread.address)} (SMS/MMS)`
                : rcs
                  ? `RCS chat with ${shown.known ? shown.name.split(' ')[0] : prettyNumber(thread.address)}`
                  : `Texting with ${prettyNumber(thread.address)} (SMS/MMS)`}
            </p>
            {messages.map((message, i) => {
              const before = messages[i - 1];
              const after = messages[i + 1];
              const day = dayAt(message.at, zone);
              const newDay = !before || dayAt(before.at, zone) !== day;
              const pause = newDay || message.at - before.at > 60 * MINUTE;
              const joinsUp =
                !pause && before.direction === message.direction && message.at - before.at < GROUP;
              const joinsDown =
                !!after &&
                after.direction === message.direction &&
                after.at - message.at < GROUP &&
                dayAt(after.at, zone) === day;
              const code =
                message.direction === 'in' && i > messages.length - 4 ? codeIn(message.body) : null;
              return (
                <Fragment key={message.id}>
                  {pause && (
                    <p className='mt-5 mb-3 text-center text-xs font-medium text-(--sub)'>
                      {newDay && dayText(day, { weekday: 'long', month: 'short', day: 'numeric' })}
                      {newDay && ' • '}
                      {clockText(message.at, zone)}
                    </p>
                  )}
                  <Bubble
                    message={message}
                    media={media[message.id]}
                    reaction={reactions[message.id]}
                    starred={starred.includes(message.id)}
                    joinsUp={joinsUp}
                    joinsDown={joinsDown}
                    face={
                      message.direction === 'in' && !joinsDown ? (
                        <Face
                          name={shown.name}
                          src={shown.avatarUrl}
                          size={32}
                          unknown={!shown.known}
                          business={shown.business || (shown.known && !shown.actorId && !shown.contactId)}
                          spam={suspect || !!meta.spam}
                        />
                      ) : null
                    }
                    mark={current?.id === message.id || focus === message.id ? (search ?? '') : undefined}
                    failed={undelivered.includes(message.id)}
                    onTap={() => setTold(told === message.id ? null : message.id)}
                    onHold={(at) => setMenu({ message, at })}
                    onPicture={setPicture}
                    calm={suspect}
                  />
                  {code && (
                    <div className='mt-2 ml-11'>
                      <CopyCode code={code} />
                    </div>
                  )}
                  {(told === message.id ||
                    (message === lastOut && message === messages.at(-1) && !waiting.length)) && (
                    <p
                      className={cn(
                        'mt-1 mb-1 flex items-center gap-1 text-xs text-(--sub)',
                        message.direction === 'out' ? 'justify-end pr-1' : 'pl-12',
                        undelivered.includes(message.id) && 'text-(--error)'
                      )}
                    >
                      {told === message.id || now - message.at > MINUTE ? clockText(message.at, zone) : 'Now'}
                      {message.direction === 'out' && ` • ${statusOf(message)}`}
                      {rcs && message.direction === 'out' && !undelivered.includes(message.id) && (
                        <Icon name='lock' size={13} />
                      )}
                    </p>
                  )}
                </Fragment>
              );
            })}
            {waiting.map((item) => (
              <div key={item.id} className='mt-2 flex flex-col items-end'>
                <button
                  type='button'
                  onClick={() => {
                    if (item.state === 'failed') return retry(item.id);
                    void confirmThat({
                      title: 'Scheduled message',
                      text: `“${item.body || 'Photo'}” will be sent ${laterText(item.at)}.`,
                      yes: 'Cancel sending',
                      no: 'Keep'
                    }).then((yes) => {
                      if (!yes) return;
                      cancelLater(item.id);
                      setDraft(item.body);
                    });
                  }}
                  className='max-w-[78%] rounded-[20px] bg-(--tint) px-4 py-2.5 text-left text-[17px] leading-6 break-words whitespace-pre-wrap text-(--on-tint)'
                >
                  {item.media && <Media item={item.media} className='mb-2 max-h-60 rounded-xl' />}
                  {item.body}
                </button>
                <span
                  className={cn(
                    'mt-1 flex items-center gap-1 pr-1 text-xs',
                    item.state === 'failed' ? 'text-(--error)' : 'text-(--sub)'
                  )}
                >
                  <Icon name={item.state === 'failed' ? 'error' : 'schedule'} size={14} />
                  {item.state === 'failed'
                    ? 'Not sent. Tap to try again.'
                    : `Scheduled ${laterText(item.at)}`}
                </span>
              </div>
            ))}
            {typing && (
              <div className='mt-3 flex items-center gap-3'>
                <Face
                  name={shown.name}
                  src={shown.avatarUrl}
                  size={32}
                  unknown={!shown.known}
                  business={shown.business}
                />
                <span
                  aria-label={`${shown.name} is typing`}
                  className='flex h-10 items-center gap-1 rounded-[20px] bg-(--page) px-4 dark:bg-(--high)'
                >
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className='size-2 animate-bounce rounded-full bg-(--primary)'
                      style={{ animationDelay: `${i * 0.15}s`, animationDuration: '1s' }}
                    />
                  ))}
                </span>
              </div>
            )}
          </div>
        </div>
        {away && (
          <IconBtn
            icon='expand_more'
            label='Jump to the newest message'
            onClick={() =>
              scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
            }
            size={40}
            className='absolute! right-4 bottom-24 bg-(--surface) text-(--primary) shadow-md dark:bg-(--highest)'
          />
        )}
        {silent && (
          <p className='mx-4 mb-1 flex items-center gap-3 rounded-2xl bg-(--page) px-4 py-2.5 text-xs leading-4 text-(--sub) dark:bg-(--high)'>
            <Icon name='info' size={18} />
            <span className='flex-1'>
              {secrets.get().anthropicKey
                ? 'Today\u2019s Claude budget is used up. Answers come tomorrow, or when you raise it.'
                : 'Messages arrive, but nobody can answer until Claude is connected.'}
            </span>
            <button
              type='button'
              className='font-medium text-(--primary)'
              onClick={() => openApp('settings', '/claude')}
            >
              {secrets.get().anthropicKey ? 'Budget' : 'Connect'}
            </button>
          </p>
        )}
        {thread.blocked || meta.spam ? (
          <div className='flex items-center justify-center gap-2 border-t border-(--hair) p-4 text-sm text-(--sub)'>
            {thread.blocked ? 'This number is blocked.' : 'You reported this sender.'}
            <Btn
              onClick={() => {
                setBlocked(thread.address, false);
                changeThread(key, (m) => void delete m.spam);
              }}
            >
              Unblock
            </Btn>
          </div>
        ) : !/\d/.test(thread.address) || meta.stopped ? (
          <div className='p-4 text-center text-sm text-(--sub)'>
            {meta.stopped ? (
              <span className='flex items-center justify-center gap-2'>
                You unsubscribed from this sender.
                <Btn onClick={() => sendText(thread.address, 'START')}>Resubscribe</Btn>
              </span>
            ) : (
              'You can’t reply to this sender'
            )}
          </div>
        ) : (
          <>
            {kind === 'emergency' && (
              <SimulatedEmergency what='texts' about={textHelp(thread.address)} className='px-3 pb-2' />
            )}
            <Composer
              placeholder={rcs ? 'RCS message' : 'Text message'}
              value={draft}
              onChange={setDraft}
              onSend={(text, item) => sendText(thread.address, text, item)}
              onLater={(text, at, item) => sendLater(thread.address, text, at, item)}
              autoFocus={matchMedia('(pointer: fine)').matches}
              help={<WritingHelp talk={key} version={messages.at(-1)?.id} text={draft} write={setDraft} />}
            />
          </>
        )}
      </div>

      <Popover
        open={!!menu}
        anchor={menu?.at ?? null}
        onClose={() => setMenu(null)}
        label='Message options'
        className={cn(M3, 'w-72')}
        side='bottom'
      >
        {menu && (
          <>
            <div className='mb-2 flex items-center rounded-full bg-(--surface) p-1.5 shadow-lg dark:bg-(--highest)'>
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type='button'
                  aria-label={`React with ${emoji}`}
                  onClick={() => {
                    react(menu.message, emoji);
                    setMenu(null);
                  }}
                  className={cn(
                    'grid size-9 flex-1 place-items-center rounded-full text-[22px] transition-transform hover:scale-120',
                    reactions[menu.message.id]?.mine === emoji && 'bg-(--tint)'
                  )}
                >
                  {emoji}
                </button>
              ))}
              <EmojiPicker
                onPick={(emoji) => {
                  react(menu.message, emoji);
                  setMenu(null);
                }}
                trigger={<IconBtn icon='add' label='More emoji' size={36} />}
              />
            </div>
            <div className={cn(MENU_LOOK.className, 'w-52')}>
              <MenuItems
                close={() => setMenu(null)}
                itemClassName={MENU_LOOK.itemClassName}
                items={[
                  {
                    label: 'Copy',
                    icon: <Icon name='content_copy' size={20} />,
                    disabled: !menu.message.body,
                    onSelect: () =>
                      void copyText(menu.message.body).then((ok) =>
                        toast(ok ? 'Message copied' : 'Copying is not allowed in this browser')
                      )
                  },
                  {
                    label: 'Forward',
                    icon: <Icon name='forward_to_inbox' size={20} />,
                    onSelect: () =>
                      navigate(
                        `/new?body=${encodeURIComponent(menu.message.body)}${media[menu.message.id] ? `&media=${encodeURIComponent(media[menu.message.id].url)}` : ''}`
                      )
                  },
                  menu.message.direction === 'out' &&
                    !!menu.message.body && {
                      label: 'Make it true',
                      icon: <Icon name='check' size={20} />,
                      onSelect: () => makeItTrue(menu.message.body)
                    },
                  {
                    label: starred.includes(menu.message.id) ? 'Unstar' : 'Star',
                    icon: <Icon name='star' size={20} />,
                    onSelect: () =>
                      threadsState.set((s) => {
                        const { id } = menu.message;
                        s.starred = s.starred.includes(id)
                          ? s.starred.filter((x) => x !== id)
                          : [...s.starred, id];
                      })
                  },
                  {
                    label: 'View details',
                    icon: <Icon name='info' size={20} />,
                    onSelect: () => setInfo(menu.message)
                  },
                  {
                    label: 'Delete',
                    icon: <Icon name='delete' size={20} />,
                    onSelect: () => {
                      const { id } = menu.message;
                      void confirmThat({
                        title: 'Delete message?',
                        text: 'It will be deleted for you only.',
                        yes: 'Delete'
                      }).then((yes) => yes && deleteMessages([id]));
                    }
                  }
                ]}
              />
            </div>
          </>
        )}
      </Popover>
      <Alert
        open={!!info}
        title='Message details'
        onClose={() => setInfo(null)}
        actions={<Btn onClick={() => setInfo(null)}>OK</Btn>}
      >
        {info && (
          <dl className='space-y-2'>
            {(
              [
                ['Type', rcs ? 'RCS message' : 'Text message'],
                [info.direction === 'in' ? 'From' : 'To', prettyNumber(info.thread)],
                [
                  info.direction === 'in' ? 'Received' : 'Sent',
                  `${dayText(dayAt(info.at, zone), { month: 'short', day: 'numeric', year: 'numeric' })}, ${clockText(info.at, zone)}`
                ],
                info.direction === 'out' && ['Status', statusOf(info)]
              ] as ([string, string] | false)[]
            ).map(
              (row) =>
                row && (
                  <div key={row[0]}>
                    <dt className='inline font-medium text-(--text)'>{row[0]}: </dt>
                    <dd className='inline'>{row[1]}</dd>
                  </div>
                )
            )}
          </dl>
        )}
      </Alert>
      {picture && (
        <Overlay>
          <div
            role='dialog'
            aria-label='Photo'
            tabIndex={-1}
            ref={(node) => node?.focus()}
            onKeyDown={(event) =>
              event.key === 'Escape' && (event.preventDefault(), event.stopPropagation(), setPicture(null))
            }
            className='absolute inset-0 flex flex-col bg-black text-white outline-none'
          >
            <div className='p-1'>
              <IconBtn icon='arrow_back' label='Back' onClick={() => setPicture(null)} />
            </div>
            <div className='grid min-h-0 flex-1 place-items-center'>
              <Media item={picture} controls eager className='max-h-full max-w-full object-contain' />
            </div>
          </div>
        </Overlay>
      )}
    </section>
  );
}

function Bubble({
  message,
  media,
  reaction,
  starred,
  joinsUp,
  joinsDown,
  face,
  mark,
  failed,
  onTap,
  onHold,
  onPicture,
  calm
}: {
  message: SmsMessage;
  media?: MediaItem;
  reaction?: { mine?: string; theirs?: string };
  starred: boolean;
  joinsUp: boolean;
  joinsDown: boolean;
  face: React.ReactNode;
  /** Found by the search: the words, or '' for the whole message. */
  mark?: string;
  failed: boolean;
  onTap: () => void;
  onHold: (at: { x: number; y: number }) => void;
  onPicture: (item: MediaItem) => void;
  /** Links from suspected spam are not opened by a tap. */
  calm: boolean;
}): React.JSX.Element {
  const press = useLongPress(onHold);
  const mine = sideOf(message) === 'out';
  const onlyEmoji =
    !media &&
    /^(?:\p{Extended_Pictographic}(?:️|‍|\p{Extended_Pictographic}|\p{Emoji_Modifier})*\s*){1,3}$/u.test(
      message.body
    );
  const emojis = [reaction?.theirs, reaction?.mine].filter(Boolean);
  const corner = mine
    ? cn(joinsUp && 'rounded-tr-md', joinsDown && 'rounded-br-md')
    : cn(joinsUp && 'rounded-tl-md', joinsDown && 'rounded-bl-md');
  return (
    <div
      id={`sms-${message.id}`}
      className={cn(
        'flex items-end gap-3',
        mine ? 'justify-end' : '',
        joinsUp ? 'mt-0.5' : 'mt-3',
        emojis.length && 'mb-4'
      )}
    >
      {!mine && <span className='w-8 shrink-0'>{face}</span>}
      <div className={cn('relative flex max-w-[78%] flex-col gap-0.5', mine && 'items-end')} {...press}>
        {media && (
          <Media
            item={media}
            onClick={() => onPicture(media)}
            className={cn('max-h-72 max-w-full cursor-pointer rounded-[20px] object-cover', corner)}
          />
        )}
        {message.body && (
          <div
            role='button'
            tabIndex={0}
            onClick={onTap}
            onKeyDown={(event) => event.key === 'Enter' && onTap()}
            className={cn(
              // A long link has no place to break: without this the bubble leaves the screen.
              'max-w-full cursor-default wrap-anywhere whitespace-pre-wrap outline-none',
              onlyEmoji
                ? 'py-1 text-[44px] leading-13'
                : cn(
                    'rounded-[20px] px-4 py-2.5 text-[17px] leading-6',
                    corner,
                    mine
                      ? failed
                        ? 'bg-(--error-tint) text-(--text)'
                        : 'bg-[#0B57D0] text-white'
                      : 'bg-(--page) dark:bg-(--high)'
                  ),
              mark !== undefined && 'ring-3 ring-[#FBBC04]'
            )}
          >
            {partsOf(message.body).map((part, i) =>
              part.url || part.phone ? (
                <a
                  key={i}
                  href={part.url ?? `tel:${part.phone}`}
                  className='underline underline-offset-2'
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const open = (): void =>
                      part.url
                        ? openUrl(part.url)
                        : openApp('phone', `/dial?number=${encodeURIComponent(part.phone ?? '')}`);
                    if (!calm) return open();
                    void confirmThat({
                      title: 'Open this link?',
                      text: 'Messages thinks this could be spam. Links like this are often used to steal passwords or money.',
                      yes: 'Open anyway',
                      danger: true
                    }).then((yes) => yes && open());
                  }}
                >
                  {part.text}
                </a>
              ) : (
                <Marked key={i} text={part.text} words={mark} />
              )
            )}
          </div>
        )}
        {hasPayCards(message.body, mine ? undefined : message.actorId) && (
          <PayCards
            text={message.body}
            authorId={mine ? undefined : message.actorId}
            at={message.at}
            look='sms'
            place={{ app: 'sms', ref: message.thread }}
          />
        )}
        {!!emojis.length && (
          <span
            className={cn(
              'absolute -bottom-4 flex h-6 items-center rounded-full bg-(--surface) px-1.5 text-sm shadow-[0_1px_4px_rgb(0_0_0/0.35)] dark:bg-(--highest)',
              mine ? 'left-1' : 'right-1'
            )}
          >
            {[...new Set(emojis)].join('')}
          </span>
        )}
        {starred && (
          <Icon
            name='star_fill'
            size={14}
            className={cn('absolute -top-1 text-[#FBBC04]', mine ? '-left-4' : '-right-4')}
          />
        )}
      </div>
    </div>
  );
}

function Marked({ text, words }: { text: string; words?: string }): React.JSX.Element {
  const at = words?.trim() ? text.toLowerCase().indexOf(words.trim().toLowerCase()) : -1;
  if (!words || at < 0) return <>{text}</>;
  const end = at + words.trim().length;
  return (
    <>
      {text.slice(0, at)}
      <mark className='bg-[#FDE293] text-black'>{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  );
}
