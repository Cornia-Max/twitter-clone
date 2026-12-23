import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import { isOnline } from '@/os/connection';
import { WalletMinimal } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { openUrl, useOnScreen } from '@/os/api';
import { EmojiPicker } from '@/ui/emoji-picker';
import { fullDate, timeOfDay } from '@/ui/format';
import { pickFiles } from '@/ui/file-picker';
import { SimMark } from '@/ui/sim-mark';
import { hasPayCards, openShareWallet, PayCards, realNumberIn } from '@/ui/pay';
import { HelperPanel, useHelperOn } from '@/ui/helper';
import { useActor } from '@/world/actors';
import { openGap } from '@/world/helper';
import { makeItTrue } from '@/world/story/open';
import {
  acceptRequest,
  block,
  deleteConversation,
  deleteMessage,
  reactToMessage,
  useConversation,
  useMe,
  useXAccount,
  useXSettings
} from '../../../engine';
import {
  ACCEPT,
  AvatarImage,
  GifPicker,
  GrokIcon,
  Icon,
  IconButton,
  MediaGrid,
  MediaTray,
  NameBadges,
  PostText,
  QuoteCard,
  to,
  toMedia,
  useActions,
  useNav,
  XAvatar,
  XButton,
  XMenu
} from '../../../ui';
import { SimLine } from '../parts';
import { Faces } from './faces';
import { spokenFor, titleOf } from './names';
import type { StoredAccount, StoredMessage } from '../../../engine';
import type { Id, MediaItem, Ms } from '@/contracts/common';

const QUICK = ['❤️', '😂', '😮', '😢', '👍', '🔥'];
const NEAR: Ms = 4 * 60_000;

const dayLine = (at: Ms, now = clock.now()): string => {
  const days = Math.round(
    (new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000
  );
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-US', {
    weekday: days < 7 ? 'long' : undefined,
    month: days < 7 ? undefined : 'short',
    day: days < 7 ? undefined : 'numeric',
    year: days > 300 ? 'numeric' : undefined
  });
};

/** One open conversation. */
export function Chat({ id, draft, postId }: { id: Id; draft?: string; postId?: Id }): React.JSX.Element {
  const { navigate, close, layout } = useNav();
  const { confirm } = useActions();
  const me = useMe();
  const { view, messages, typing, can, send, markRead } = useConversation(id);
  const [answering, setAnswering] = useState<StoredMessage>();
  const list = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const last = messages.at(-1);

  const onScreen = useOnScreen('x');
  useEffect(() => {
    if (onScreen && last && !view?.conversation.request) markRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onScreen, last?.id, view?.conversation.request]);
  useLayoutEffect(() => {
    if (atEnd.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages.length, typing?.id, last?.reactions.length]);

  if (!view || !me)
    return (
      <div className='p-8 text-(--x-dim)'>
        <p>This conversation doesn’t exist any more.</p>
        <XButton className='mt-4' look='outline' onClick={() => navigate(to.messages, { replace: true })}>
          Back to Chat
        </XButton>
      </div>
    );
  const { conversation, others } = view;
  const group = conversation.memberIds.length > 2;
  const one = group ? undefined : others[0];

  return (
    <div className='flex h-full min-h-0 flex-col'>
      <header className='flex h-[53px] shrink-0 items-center gap-2 px-2'>
        {layout === 'narrow' && (
          <IconButton label='Back' onClick={close} className='ml-1'>
            <Icon name='back' />
          </IconButton>
        )}
        <button
          type='button'
          className='flex min-w-0 flex-1 items-center gap-3 rounded-full py-1 pr-3 pl-1.5 text-left'
          onClick={() => navigate(`${to.conversation(id)}/info`)}
        >
          <Faces people={others} size={32} />
          <span className='min-w-0'>
            <span className='flex items-center gap-0.5 text-[17px] leading-5 font-bold'>
              <span className='truncate'>{titleOf(view)}</span>
              {one && <NameBadges account={one} size={17} provenance={spokenFor(one)} />}
            </span>
            {group && (
              <span className='text-[13px] text-(--x-dim)'>{conversation.memberIds.length} members</span>
            )}
          </span>
        </button>
        <IconButton
          label='Conversation info'
          onClick={() => navigate(`${to.conversation(id)}/info`)}
          className='mr-1'
        >
          <Icon name='more' />
        </IconButton>
      </header>

      <div
        ref={list}
        className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2'
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          atEnd.current = scrollHeight - scrollTop - clientHeight < 80;
        }}
      >
        {one ? (
          <Introduction account={one} />
        ) : (
          <div className='py-6'>
            <SimLine>Everyone else here is played by Claude. Nothing leaves your browser for X.</SimLine>
          </div>
        )}
        {messages.map((message, i) => (
          <Bubble
            key={message.id}
            message={message}
            previous={messages[i - 1]}
            next={messages[i + 1]}
            mine={message.fromId === me.id}
            meId={me.id}
            from={others.find(({ id: who }) => who === message.fromId)}
            group={group}
            answered={message.replyToId ? messages.find((m) => m.id === message.replyToId) : undefined}
            onAnswer={() => setAnswering(message)}
            isLast={message.id === last?.id}
          />
        ))}
        {typing && (
          <div className='mt-2 flex items-end gap-2' role='status' aria-label={`${typing.name} is typing`}>
            <AvatarImage account={typing} size={28} />
            <span className='flex h-9 items-center gap-1 rounded-[18px] bg-(--x-field) px-3.5'>
              {[0, 1, 2].map((n) => (
                <span
                  key={n}
                  className='size-1.5 animate-bounce rounded-full bg-(--x-dim)'
                  style={{ animationDelay: `${n * 140}ms` }}
                />
              ))}
            </span>
          </div>
        )}
      </div>

      {conversation.request ? (
        <div className='shrink-0 border-t border-(--x-line) p-4 text-center'>
          <p className='mb-3 text-(--x-dim)'>
            Do you want to let {one?.name ?? 'them'} message you? They won’t know you’ve seen their message
            until you accept.
          </p>
          <div className='flex justify-center gap-2'>
            <XButton
              look='outline-danger'
              onClick={() =>
                confirm({
                  title: `Block @${one?.handle}?`,
                  text: 'They won’t be able to follow or message you, and this request is deleted.',
                  confirm: 'Block',
                  danger: true,
                  run: () => {
                    if (one) block(one.id);
                    deleteConversation(id);
                    navigate(to.messages, { replace: true });
                  }
                })
              }
            >
              Block
            </XButton>
            <XButton
              look='outline'
              onClick={() => {
                deleteConversation(id);
                navigate(to.messages, { replace: true });
              }}
            >
              Delete
            </XButton>
            <XButton onClick={() => acceptRequest(id)}>Accept</XButton>
          </div>
        </div>
      ) : can.ok ? (
        <Writer
          key={id}
          start={draft}
          startPost={postId}
          answering={answering}
          answeringName={
            answering &&
            (answering.fromId === me.id ? 'yourself' : others.find((o) => o.id === answering.fromId)?.name)
          }
          onDrop={() => setAnswering(undefined)}
          talk={id}
          version={messages.at(-1)?.id}
          send={async (text, media, sharedPostId) => {
            atEnd.current = true;
            await send(text, { media, sharedPostId, replyToId: answering?.id });
            setAnswering(undefined);
          }}
        />
      ) : (
        <p className='shrink-0 border-t border-(--x-line) p-4 text-center text-(--x-dim)'>{can.message}</p>
      )}
    </div>
  );
}

/** Who this is, above the first message. */
function Introduction({ account: known }: { account: StoredAccount }): React.JSX.Element {
  const account = useXAccount(known.id) ?? known;
  const actor = useActor(account.actorId ?? account.id);
  const real = actor?.real ?? account.provenance !== 'fictional';
  return (
    <div className='mb-4 flex flex-col items-center border-b border-(--x-line) pt-6 pb-8'>
      <XAvatar account={account} size={64} />
      <p className='mt-2 flex items-center gap-0.5 text-[17px] font-bold'>
        {account.name} <NameBadges account={account} />
      </p>
      <p className='text-(--x-dim)'>@{account.handle}</p>
      {account.bio && (
        <p className='mt-2 max-w-[420px] text-center'>
          <PostText text={account.bio} />
        </p>
      )}
      <p className='mt-2 mb-3 text-[13px] text-(--x-dim)'>
        {[
          account.joinedAt > 0 &&
            `Joined ${new Date(account.joinedAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`,
          (account.followers > 0 || !account.unread) &&
            `${account.followers.toLocaleString('en-US')} ${account.followers === 1 ? 'Follower' : 'Followers'}`
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <SimLine>
        {account.isPlayer
          ? 'This is another account of yours.'
          : real
            ? `Answers are written by Claude playing ${account.name}, never by ${account.name}. Nothing is sent to the real X.`
            : `${account.name} exists only in this world and is played by Claude.`}
      </SimLine>
    </div>
  );
}

function Bubble({
  message,
  previous,
  next,
  mine,
  meId,
  from,
  group,
  answered,
  onAnswer,
  isLast
}: {
  message: StoredMessage;
  previous?: StoredMessage;
  next?: StoredMessage;
  mine: boolean;
  meId: Id;
  from?: StoredAccount;
  group: boolean;
  answered?: StoredMessage;
  onAnswer: () => void;
  isLast: boolean;
}): React.JSX.Element {
  const { toast, report } = useActions();
  const { readReceipts } = useXSettings();
  const [details, setDetails] = useState(false);
  const newDay = !previous || new Date(previous.at).toDateString() !== new Date(message.at).toDateString();
  const follows = !newDay && previous?.fromId === message.fromId && message.at - previous.at < NEAR;
  const goesOn = next?.fromId === message.fromId && next.at - message.at < NEAR;
  const reactions = useMemo(() => {
    const count = new Map<string, Id[]>();
    for (const { emoji, byId } of message.reactions) count.set(emoji, [...(count.get(emoji) ?? []), byId]);
    return [...count];
  }, [message.reactions]);
  const react = (emoji: string): void => reactToMessage(message.id, emoji, meId);
  const picture = !!message.media?.length;
  const theirs = from && (from.actorId ?? from.id);

  return (
    <div className={cn(follows ? 'mt-0.5' : 'mt-3')}>
      {newDay && (
        <p className='py-3 text-center text-[13px] font-medium text-(--x-dim)'>{dayLine(message.at)}</p>
      )}
      {group && !mine && !follows && from && (
        <p className='mb-1 ml-10 flex items-center gap-1 text-[13px] text-(--x-dim)'>
          {from.name} <NameBadges account={from} size={14} />
        </p>
      )}
      <div className={cn('group/msg flex items-end gap-2', mine && 'flex-row-reverse')}>
        {!mine && (goesOn ? <span className='w-7 shrink-0' /> : from && <XAvatar account={from} size={28} />)}
        <div className={cn('flex max-w-[75%] min-w-0 flex-col', mine ? 'items-end' : 'items-start')}>
          {answered && (
            <p
              className={cn(
                'mb-0.5 max-w-full truncate rounded-2xl border border-(--x-line) px-3 py-1.5 text-[13px] text-(--x-dim)',
                mine ? 'mr-1' : 'ml-1'
              )}
            >
              {answered.text || 'Attachment'}
            </p>
          )}
          {picture && (
            <div className='mb-0.5 w-[260px] max-w-full overflow-hidden rounded-2xl'>
              <MediaGrid media={message.media ?? []} />
            </div>
          )}
          {message.sharedPostId && (
            <div className='mb-0.5 w-[300px] max-w-full'>
              <QuoteCard id={message.sharedPostId} />
            </div>
          )}
          {message.text && (
            <button
              type='button'
              onClick={() => setDetails(!details)}
              onDoubleClick={() => react('❤️')}
              aria-expanded={details}
              className={cn(
                'rounded-[20px] px-3.5 py-2 text-left whitespace-pre-wrap select-text',
                mine ? 'bg-(--x-accent) text-(--x-on-accent)' : 'bg-(--x-field)',
                mine && (follows ? 'rounded-tr-[6px]' : '') + (goesOn ? ' rounded-br-[6px]' : ''),
                !mine && (follows ? 'rounded-tl-[6px]' : '') + (goesOn ? ' rounded-bl-[6px]' : '')
              )}
            >
              <MessageText text={mine || !from ? message.text : withoutLastWord(message.text)} mine={mine} />
              {/* In the bubble itself: the note on top of the talk is not in every screenshot. The last word keeps it
                  company, so that it never stands in a line of its own. */}
              {!mine && from && (
                <span className='whitespace-nowrap'>
                  {message.text.slice(withoutLastWord(message.text).length)}
                  <SimMark provenance={spokenFor(from)} className='ml-1.5' />
                </span>
              )}
            </button>
          )}
          {hasPayCards(message.text, mine ? undefined : theirs) && (
            <PayCards
              text={message.text}
              authorId={mine ? undefined : theirs}
              at={message.at}
              look='x'
              place={{ app: 'x_dm', ref: message.conversationId }}
              className='mt-1 w-[330px] max-w-full'
            />
          )}
          {reactions.length > 0 && (
            <div className={cn('relative z-1 -mt-1.5 flex gap-1', mine ? 'mr-2' : 'ml-2')}>
              {reactions.map(([emoji, by]) => (
                <button
                  key={emoji}
                  type='button'
                  aria-label={`${emoji} ${by.length}${by.includes(meId) ? ', remove yours' : ''}`}
                  onClick={() => by.includes(meId) && react(emoji)}
                  className='flex h-6 items-center gap-1 rounded-full border-2 border-(--x-bg) bg-(--x-field) px-1.5 text-[13px]'
                >
                  {emoji}
                  {by.length > 1 && <span className='text-[12px]'>{by.length}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className='flex shrink-0 items-center opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-60'>
          <EmojiPicker
            side='top'
            onPick={react}
            trigger={
              <IconButton label='React' className='size-7!'>
                <Icon name='emoji' size={17} className='text-(--x-dim)' />
              </IconButton>
            }
          />
          <XMenu
            label='Message options'
            align={mine ? 'end' : 'start'}
            trigger={
              <IconButton label='More about this message' className='size-7!'>
                <Icon name='more' size={17} className='text-(--x-dim)' />
              </IconButton>
            }
            items={[
              { label: 'Reply', icon: <Icon name='reply' size={18} />, onSelect: onAnswer },
              ...QUICK.slice(0, 3).map((emoji) => ({
                label: `React with ${emoji}`,
                onSelect: () => react(emoji)
              })),
              !!message.text && {
                label: 'Copy message',
                icon: <Icon name='copy' size={18} />,
                onSelect: () =>
                  void navigator.clipboard
                    .writeText(message.text)
                    .then(() => toast('Copied to clipboard'))
                    .catch(() => toast('Your browser did not allow copying.'))
              },
              mine &&
                !!message.text && {
                  label: 'Make it true',
                  icon: <Icon name='check' size={18} />,
                  onSelect: () => makeItTrue(message.text)
                },
              !mine &&
                !!from && {
                  label: 'Report message',
                  icon: <Icon name='flag' size={18} />,
                  onSelect: () => report({ accountId: from.id })
                },
              {
                label: 'Delete for you',
                icon: <Icon name='trash' size={18} />,
                danger: true,
                onSelect: () => deleteMessage(message.id)
              }
            ]}
          />
        </div>
      </div>
      {(details || (isLast && mine)) && (
        <p className={cn('mt-1 text-[12px] text-(--x-dim)', mine ? 'text-right' : 'ml-10')}>
          {details ? fullDate(message.at) : timeOfDay(message.at)}
          {mine && (message.seenAt && readReceipts ? ' · Seen' : ' · Sent')}
        </p>
      )}
    </div>
  );
}

/** All but the last word. A link or something very long is no word: it stays whole and may break where it has to. */
const withoutLastWord = (text: string): string => {
  const last = /\S+\s*$/.exec(text)?.[0] ?? '';
  return last.length > 24 || last.includes('://') ? text : text.slice(0, text.length - last.length);
};

/** Links stay links inside a coloured bubble. */
function MessageText({ text, mine }: { text: string; mine: boolean }): React.JSX.Element {
  return (
    <>
      {text.split(/(https?:\/\/\S+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <span
            key={i}
            role='link'
            tabIndex={0}
            className={cn('underline', !mine && 'text-(--x-accent)')}
            onClick={(event) => {
              event.stopPropagation();
              openUrl(part);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') openUrl(part);
            }}
          >
            {part}
          </span>
        ) : (
          part
        )
      )}
    </>
  );
}

function Writer({
  start = '',
  startPost,
  answering,
  answeringName,
  onDrop,
  send,
  talk,
  version
}: {
  start?: string;
  startPost?: Id;
  answering?: StoredMessage;
  answeringName?: string;
  onDrop: () => void;
  send: (text: string, media?: MediaItem[], sharedPostId?: Id) => Promise<void>;
  talk: Id;
  version?: Id;
}): React.JSX.Element {
  const { toast } = useActions();
  const [text, setText] = useState(start);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [post, setPost] = useState(startPost);
  const [gifs, setGifs] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const helps = useHelperOn();
  const [assisting, setAssisting] = useState(false);
  const ready = !!text.trim() || media.length > 0 || !!post;

  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = '0';
    element.style.height = `${Math.min(140, element.scrollHeight)}px`;
  }, [text]);
  useEffect(() => {
    if (answering) field.current?.focus();
  }, [answering]);

  const go = (): void => {
    if (!ready) return;
    const real = realNumberIn(text) || openGap(text);
    if (real) return toast(real);
    if (!isOnline()) return toast('You’re offline. Your message was not sent.');
    const what = [text, media.length ? media : undefined, post] as const;
    setText('');
    setMedia([]);
    setPost(undefined);
    send(...what).catch((error: unknown) => {
      setText(what[0]);
      toast(error instanceof Error ? error.message : 'Your message couldn’t be sent.');
    });
  };
  return (
    <div className='shrink-0 px-3 pt-1 pb-3'>
      {answering && (
        <div className='mb-1 flex items-center gap-2 rounded-xl bg-(--x-field) py-1.5 pr-1 pl-3 text-[13px]'>
          <span className='min-w-0 flex-1'>
            <b className='block'>Replying to {answeringName}</b>
            <span className='block truncate text-(--x-dim)'>{answering.text || 'Attachment'}</span>
          </span>
          <IconButton label='Cancel reply' onClick={onDrop}>
            <Icon name='close' size={16} />
          </IconButton>
        </div>
      )}
      {post && (
        <div className='relative mb-2 max-w-[340px]'>
          <QuoteCard id={post} still />
          <IconButton
            label='Remove post'
            tone='dark'
            className='absolute top-1 right-1 size-7!'
            onClick={() => setPost(undefined)}
          >
            <Icon name='close' size={15} />
          </IconButton>
        </div>
      )}
      {media.length > 0 && (
        <div className='mb-2 max-w-[280px]'>
          <MediaTray media={media} onChange={setMedia} />
        </div>
      )}
      {assisting && helps && (
        <HelperPanel
          app='x_dm'
          talk={talk}
          version={version}
          tone='[--ai:var(--x-accent)] [--ai-on:var(--x-on-accent)]'
          text={text}
          write={setText}
          onClose={() => setAssisting(false)}
          className='px-1 pt-2 pb-3'
        />
      )}
      <div className='flex items-end gap-1 rounded-[22px] bg-(--x-field) p-1'>
        <IconButton
          label='Add photos or video'
          onClick={() =>
            void pickFiles({ accept: ACCEPT, multiple: true }).then(async (files) => {
              const { media: found, refused } = await toMedia(files.slice(0, 4 - media.length));
              if (refused) toast(refused);
              setMedia((all) => [...all, ...found].slice(0, 4));
            })
          }
        >
          <Icon name='image' />
        </IconButton>
        <IconButton label='Add a GIF' onClick={() => setGifs(true)}>
          <Icon name='gif' />
        </IconButton>
        <IconButton
          label='Share wallet'
          onClick={() =>
            void openShareWallet({ audience: 'Only the people in this chat will see it' }).then(
              (url) => url && setText((now) => (now.trim() ? `${now.trimEnd()} ${url}` : url))
            )
          }
        >
          <WalletMinimal className='size-5' strokeWidth={1.9} />
        </IconButton>
        {helps && (
          <IconButton label='Write with Grok' onClick={() => setAssisting(!assisting)}>
            <GrokIcon size={19} />
          </IconButton>
        )}
        <textarea
          ref={field}
          rows={1}
          value={text}
          aria-label='Message'
          placeholder='Message'
          maxLength={10_000}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              go();
            }
          }}
          className='max-h-[140px] min-w-0 flex-1 resize-none bg-transparent px-1 py-[7px] outline-none placeholder:text-(--x-dim)'
        />
        <EmojiPicker
          onPick={(emoji) => setText((now) => now + emoji)}
          keepOpen
          trigger={
            <IconButton label='Emoji'>
              <Icon name='emoji' />
            </IconButton>
          }
        />
        <IconButton
          label='Send'
          disabled={!ready}
          onClick={go}
          className={cn(ready && 'bg-(--x-accent)! text-(--x-on-accent)!')}
        >
          <Icon name='up' size={18} />
        </IconButton>
      </div>
      {gifs && (
        <GifPicker
          onClose={() => setGifs(false)}
          onPick={(item) => {
            setMedia([item]);
            setGifs(false);
          }}
        />
      )}
    </div>
  );
}
