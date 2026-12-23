import { memo, useState } from 'react';
import cn from 'clsx';
import { clock, MINUTE } from '@/kernel/clock';
import { copyText } from '@/ui/code-block';
import { EmojiPicker } from '@/ui/emoji-picker';
import { useLongPress } from '@/ui/gestures';
import { hasPayCards, PayCards } from '@/ui/pay';
import { Popover } from '@/ui/popover';
import { findPayables, onlyWallet, saysOnly } from '@/world/pay';
import { makeItTrue } from '@/world/story/open';
import { timeOfDay } from '@/ui/format';
import {
  deleteMessage,
  editMessage,
  markUnread,
  removeEmbeds,
  toggleReaction,
  togglePin
} from '../engine/messages';
import { inviteCodesIn } from '../engine/embeds';
import { preview } from '../engine/notify';
import { nameIn, useUser, userOf } from '../engine/people';
import { threadsOf } from '../engine/servers';
import { messageOf, myId, useMe, useMessages } from '../engine/state';
import { isSameDay } from '../engine/unread';
import { Attachments } from './attachments';
import { EditBox } from './edit-box';
import { EmbedCard, InviteCard } from './embeds';
import {
  BoostIcon,
  DotsIcon,
  PencilIcon,
  PinIcon,
  ReplyIcon,
  SmileIcon,
  ThreadIcon,
  TrashIcon
} from './icons';
import { IconButton, Modal, PointMenu, Tip, useShell } from './kit';
import { AnyEmoji, Markup, OneLine } from './markup';
import { PollCard } from './poll';
import { UserAvatar, UserName, UserTag } from './user-bits';
import type { Channel, Message, Server } from '../engine/types';
import type { Ms } from '@/contracts/common';
import type { MenuEntry } from '@/ui/menu';

/** 'Today at 4:12 PM', 'Yesterday at 9:01 AM', '12/3/26, 8:40 AM'. */
export function stamp(at: Ms, now: Ms = clock.now()): string {
  const time = timeOfDay(at);
  if (isSameDay(at, now)) return time;
  if (isSameDay(at, now - 24 * 60 * MINUTE)) return `Yesterday at ${time}`;
  return `${new Date(at).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' })}, ${time}`;
}
const fullStamp = (at: Ms): string =>
  new Date(at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' });

export interface MessageRowProps {
  message: Message;
  channel: Channel;
  server?: Server;
  /** Has its own avatar and name. */
  first: boolean;
  mentioned: boolean;
  /** What the player may do here. */
  can: { react: boolean; pin: boolean; remove: boolean; thread: boolean; write: boolean };
  editing: boolean;
  highlighted: boolean;
  onEdit: (id: string | null) => void;
  onReply: (message: Message) => void;
  onJump: (id: string) => void;
}

const QUICK = ['👍', '❤️', '😂'];

export const MessageRow = memo(function MessageRow(props: MessageRowProps): React.JSX.Element {
  const { message, channel, server, first, mentioned, can, editing, highlighted, onEdit, onReply, onJump } =
    props;
  const shell = useShell();
  const { density, developer } = useMe();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [sheet, setSheet] = useState(false);
  const [picker, setPicker] = useState<Element | null>(null);
  const press = useLongPress((point) => (shell.narrow ? setSheet(true) : setMenu(point)), {
    contextMenu: true,
    disabled: editing
  });
  const mine = message.authorId === myId();
  const plain = message.kind === 'text' || message.kind === 'app' || message.kind === 'clyde';
  const compact = density === 'compact' && !shell.narrow;

  const actions: MenuEntry[] = [
    plain &&
      can.react &&
      !message.ephemeral && {
        label: 'Add Reaction',
        icon: <SmileIcon size={18} />,
        onSelect: () => setPicker(document.getElementById(`msg-${message.id}`))
      },
    plain &&
      mine &&
      message.kind === 'text' &&
      !message.poll && {
        label: 'Edit Message',
        icon: <PencilIcon size={18} />,
        onSelect: () => onEdit(message.id)
      },
    plain &&
      can.write &&
      !message.ephemeral && {
        label: 'Reply',
        icon: <ReplyIcon size={18} />,
        onSelect: () => onReply(message)
      },
    plain &&
      can.thread &&
      !message.threadId &&
      !message.ephemeral && {
        label: 'Create Thread',
        icon: <ThreadIcon size={18} />,
        onSelect: () => shell.open({ kind: 'thread', channelId: channel.id, messageId: message.id })
      },
    'divider',
    !!message.text &&
      plain && {
        label: 'Copy Text',
        onSelect: () => void copyText(preview(message, server)).then(() => shell.toast('Text copied'))
      },
    mine &&
      plain &&
      !!message.text && {
        label: 'Make It True',
        onSelect: () => makeItTrue(preview(message, server))
      },
    plain &&
      can.pin &&
      !message.ephemeral && {
        label: message.pinnedAt ? 'Unpin Message' : 'Pin Message',
        icon: <PinIcon size={18} />,
        onSelect: () => {
          if (togglePin(channel.id, message.id) === 'full')
            shell.toast('This channel already has 250 pinned messages.');
        }
      },
    !message.ephemeral && { label: 'Mark Unread', onSelect: () => markUnread(message) },
    !message.ephemeral && {
      label: 'Copy Message Link',
      onSelect: () =>
        void copyText(
          `https://discord.com/channels/${channel.serverId ?? '@me'}/${channel.id}/${message.id}`
        ).then(() => shell.toast('Link copied'))
    },
    developer &&
      !message.ephemeral && {
        label: 'Copy Message ID',
        onSelect: () => void copyText(message.id).then(() => shell.toast('Message ID copied'))
      },
    (mine || can.remove || message.ephemeral) && 'divider',
    message.ephemeral
      ? { label: 'Dismiss Message', danger: true, onSelect: () => deleteMessage(channel.id, message.id) }
      : (mine || can.remove) && {
          label: 'Delete Message',
          danger: true,
          icon: <TrashIcon size={18} />,
          onSelect: () => shell.open({ kind: 'delete-message', channelId: channel.id, messageId: message.id })
        }
  ];

  const react = (emoji: string): void => toggleReaction(channel.id, message.id, emoji);
  return (
    <article
      id={`msg-${message.id}`}
      aria-label={`${nameIn(server, message.authorId)}, ${stamp(message.at)}`}
      {...press}
      className={cn(
        'group/msg relative min-h-[1.375rem] py-0.5 pr-12 pl-[72px] break-words select-text @max-[44rem]:pr-4 @max-[44rem]:pl-[68px]',
        first && (compact ? 'mt-2' : 'mt-[1.0625rem]'),
        highlighted
          ? 'bg-[#5865f2]/20 transition-colors duration-700'
          : mentioned
            ? 'bg-[#ca9654]/8 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-[#ca9654] hover:bg-[#ca9654]/12'
            : 'hover:bg-(--d-hover)',
        editing && 'bg-(--d-line-muted)'
      )}
    >
      {plain ? (
        <Plain {...props} compact={compact} onReact={react} onPick={setPicker} onJump={onJump} />
      ) : (
        <System message={message} channel={channel} server={server} onJump={onJump} />
      )}

      {plain && !editing && !message.ephemeral && !shell.narrow && (
        <div className='absolute -top-4 right-3.5 z-10 flex items-center gap-0.5 rounded-lg border border-(--d-line) bg-(--d-high) p-0.5 opacity-0 shadow-[0_1px_3px_rgb(0_0_0/.16)] group-focus-within/msg:opacity-100 group-hover/msg:opacity-100'>
          {can.react &&
            QUICK.map((emoji) => (
              <IconButton key={emoji} label={`React with ${emoji}`} onClick={() => react(emoji)}>
                <AnyEmoji value={emoji} size={20} />
              </IconButton>
            ))}
          {can.react && (
            <IconButton label='Add Reaction' onClick={(event) => setPicker(event.currentTarget)}>
              <SmileIcon size={20} />
            </IconButton>
          )}
          {mine && message.kind === 'text' && !message.poll ? (
            <IconButton label='Edit' onClick={() => onEdit(message.id)}>
              <PencilIcon size={20} />
            </IconButton>
          ) : (
            can.write && (
              <IconButton label='Reply' onClick={() => onReply(message)}>
                <ReplyIcon size={20} />
              </IconButton>
            )
          )}
          <IconButton
            label='More'
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenu({ x: box.left, y: box.bottom + 4 });
            }}
          >
            <DotsIcon size={20} />
          </IconButton>
        </div>
      )}
      <PointMenu at={menu} onClose={() => setMenu(null)} items={actions} label='Message actions'>
        {can.react && plain && (
          <div className='mb-1 flex justify-between gap-1'>
            {[...QUICK, '🔥'].map((emoji) => (
              <button
                key={emoji}
                type='button'
                aria-label={`React with ${emoji}`}
                className='grid size-10 place-items-center rounded-lg bg-(--d-hover) hover:bg-(--d-selected)'
                onClick={() => {
                  react(emoji);
                  setMenu(null);
                }}
              >
                <AnyEmoji value={emoji} size={20} />
              </button>
            ))}
          </div>
        )}
      </PointMenu>
      <Popover
        open={picker !== null}
        anchor={picker}
        onClose={() => setPicker(null)}
        side='left'
        align='center'
        label='Add reaction'
        className='rounded-lg shadow-[0_8px_28px_rgb(0_0_0/.4)]'
      >
        <EmojiPicker
          onPick={(emoji) => {
            react(emoji);
            setPicker(null);
          }}
        />
      </Popover>
      {sheet && (
        <Modal
          open
          placement='sheet'
          onClose={() => setSheet(false)}
          label='Message actions'
          className='rounded-t-2xl bg-(--d-low)!'
        >
          <div className='mx-auto mt-2 h-1 w-9 rounded-full bg-(--d-faint)' />
          <div className='space-y-3 p-4 pb-6'>
            {can.react && plain && (
              <div className='flex justify-between'>
                {[...QUICK, '🔥', '👀'].map((emoji) => (
                  <button
                    key={emoji}
                    type='button'
                    aria-label={`React with ${emoji}`}
                    className='grid size-12 place-items-center rounded-full bg-(--d-active)'
                    onClick={() => {
                      react(emoji);
                      setSheet(false);
                    }}
                  >
                    <AnyEmoji value={emoji} size={24} />
                  </button>
                ))}
                <button
                  type='button'
                  aria-label='More emoji'
                  className='grid size-12 place-items-center rounded-full bg-(--d-active) text-(--d-subtle)'
                  onClick={() => {
                    setSheet(false);
                    setPicker(document.getElementById(`msg-${message.id}`));
                  }}
                >
                  <SmileIcon />
                </button>
              </div>
            )}
            <div className='overflow-hidden rounded-2xl bg-(--d-high)'>
              {actions
                .filter((item) => !!item && item !== 'divider')
                .map((item, i) => (
                  <button
                    key={i}
                    type='button'
                    className={cn(
                      'flex h-[52px] w-full items-center gap-4 border-b border-(--d-line-muted) px-4 text-left text-[16px] font-medium last:border-0 active:bg-(--d-active)',
                      item.danger && 'text-(--d-critical)'
                    )}
                    onClick={() => {
                      setSheet(false);
                      item.onSelect();
                    }}
                  >
                    <span className='grid size-6 place-items-center text-(--d-subtle)'>{item.icon}</span>
                    {item.label}
                  </button>
                ))}
            </div>
          </div>
        </Modal>
      )}
    </article>
  );
});

type PlainProps = MessageRowProps & {
  compact: boolean;
  onReact: (emoji: string) => void;
  onPick: (anchor: Element) => void;
};
function Plain({
  message,
  channel,
  server,
  first,
  editing,
  compact,
  can,
  onEdit,
  onJump,
  onReact,
  onPick
}: PlainProps): React.JSX.Element {
  const shell = useShell();
  const author = useUser(message.authorId);
  const invites = inviteCodesIn(message.text);
  const payable = hasPayCards(message.text, author.isPlayer ? undefined : message.authorId);
  // The card already says all of it.
  const cardOnly =
    payable &&
    (onlyWallet(message.text) ||
      (!author.isPlayer && saysOnly(message.text, findPayables(message.text, message.authorId))));
  const edited = message.editedAt && (
    <Tip text={fullStamp(message.editedAt)}>
      <span className='ml-1 text-[10px] text-(--d-muted) select-none'>(edited)</span>
    </Tip>
  );
  const peek = (event: React.MouseEvent): void => {
    if (!author.isApp) shell.peek(message.authorId, event.currentTarget, server?.id);
  };
  const openMenu = (event: React.MouseEvent): void => {
    if (author.isApp || shell.narrow) return;
    event.preventDefault();
    event.stopPropagation();
    shell.menu(message.authorId, { x: event.clientX, y: event.clientY }, server?.id);
  };
  const { app } = message;
  return (
    <>
      {app?.command && (
        <ReplyLine>
          <UserAvatar id={app.byId ?? myId()} size={16} />
          <UserName id={app.byId ?? myId()} server={server} className='shrink-0 font-medium' />
          <span>used</span>
          <span className='rounded-[3px] bg-[#5865f2]/24 px-1 text-(--d-mention)'>/{app.command}</span>
        </ReplyLine>
      )}
      {message.replyToId && <Quoted message={message} channel={channel} server={server} onJump={onJump} />}
      {first && !compact && (
        <button
          type='button'
          aria-label={`Profile of ${author.name}`}
          className={cn(
            'absolute left-4 rounded-full active:translate-y-px',
            message.replyToId || app?.command ? 'top-[26px]' : 'top-0.5'
          )}
          onClick={peek}
          onContextMenu={openMenu}
        >
          <UserAvatar id={message.authorId} size={40} />
        </button>
      )}
      {!first && (
        <time
          className='absolute left-0 w-[72px] pr-2 text-center text-[11px] leading-[1.375rem] text-(--d-muted) opacity-0 select-none group-hover/msg:opacity-100 @max-[44rem]:hidden'
          dateTime={new Date(message.at).toISOString()}
        >
          {timeOfDay(message.at)}
        </time>
      )}
      {first && (
        <h3 className='flex items-baseline gap-x-1 leading-[1.375rem] text-(--d-strong)'>
          <button
            type='button'
            className='min-w-0 truncate text-left text-[16px] font-medium hover:underline'
            onClick={peek}
            onContextMenu={openMenu}
          >
            <UserName id={message.authorId} server={server} />
          </button>
          <UserTag
            id={message.authorId}
            mirrored={message.provenance === 'mirrored'}
            className='self-center'
          />
          <Tip text={fullStamp(message.at)}>
            <time
              className='ml-1 shrink-0 text-[12px] font-normal text-(--d-muted)'
              dateTime={new Date(message.at).toISOString()}
            >
              {stamp(message.at)}
            </time>
          </Tip>
        </h3>
      )}
      {editing ? (
        <EditBox
          message={message}
          channel={channel}
          server={server}
          onDone={(text) => {
            if (text !== undefined) {
              if (text.trim()) editMessage(channel.id, message.id, text);
              else shell.open({ kind: 'delete-message', channelId: channel.id, messageId: message.id });
            }
            onEdit(null);
          }}
        />
      ) : (
        message.text &&
        !cardOnly && (
          <div className='text-[16px] leading-[1.375rem]'>
            <Markup text={message.text} server={server} tail={edited} />
          </div>
        )
      )}
      {(message.attachments || message.embeds?.length || message.poll || invites.length > 0 || payable) && (
        <div className='mt-1 mb-0.5 grid justify-items-start gap-1.5'>
          {message.attachments && <Attachments items={message.attachments} />}
          {message.poll && <PollCard message={message} poll={message.poll} />}
          {invites.slice(0, 3).map((code) => (
            <InviteCard key={code} code={code} sentByMe={author.isPlayer} />
          ))}
          {payable && (
            <PayCards
              text={message.text}
              authorId={author.isPlayer ? undefined : message.authorId}
              at={message.at}
              look='discord'
              place={{ app: 'discord', ref: channel.id }}
            />
          )}
          {message.embeds?.map((embed, i) => (
            <EmbedCard
              key={i}
              embed={embed}
              server={server}
              onRemove={
                i === 0 && (author.isPlayer || can.remove) && message.kind === 'text'
                  ? () => removeEmbeds(channel.id, message.id)
                  : undefined
              }
            />
          ))}
        </div>
      )}
      {!!message.reactions?.length && (
        <div className='mt-1 flex flex-wrap items-center gap-1'>
          {message.reactions.map(({ emoji, by }) => {
            const mineToo = by.includes(myId());
            const names = by.slice(0, 3).map((id) => nameIn(server, id));
            return (
              <Tip
                key={emoji}
                text={`${names.join(', ')}${by.length > 3 ? ` and ${by.length - 3} others` : ''} reacted`}
              >
                <button
                  type='button'
                  aria-pressed={mineToo}
                  aria-label={`${emoji}, ${by.length} reactions`}
                  disabled={!can.react && !mineToo}
                  onClick={() => onReact(emoji)}
                  className={cn(
                    'flex h-[26px] items-center gap-1.5 rounded-lg border px-1.5 text-[14px] font-medium transition-colors',
                    mineToo
                      ? 'border-[#5865f2] bg-[#5865f2]/20 text-(--d-mention)'
                      : 'border-transparent bg-(--d-active) text-(--d-subtle) hover:border-(--d-line-normal)'
                  )}
                >
                  <AnyEmoji value={emoji} size={17} />
                  <span className='min-w-2 text-center tabular-nums'>{by.length}</span>
                </button>
              </Tip>
            );
          })}
          {can.react && (
            <button
              type='button'
              aria-label='Add Reaction'
              className='grid h-[26px] w-8 place-items-center rounded-lg text-(--d-muted) opacity-0 group-hover/msg:opacity-100 hover:text-(--d-strong) focus-visible:opacity-100 @max-[44rem]:opacity-100'
              onClick={(event) => onPick(event.currentTarget)}
            >
              <SmileIcon size={18} />
            </button>
          )}
        </div>
      )}
      {message.threadId && <ThreadChip threadId={message.threadId} parentId={channel.id} server={server} />}
      {message.ephemeral && (
        <div className='mt-1 text-[12px] text-(--d-muted)'>
          Only you can see this ·{' '}
          <button
            type='button'
            className='text-(--d-link) hover:underline'
            onClick={() => deleteMessage(channel.id, message.id)}
          >
            Dismiss message
          </button>
        </div>
      )}
    </>
  );
}

/** The hook that leads from the avatar up to what is being answered. */
const ReplyLine = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div className='relative mb-1 flex h-[18px] min-w-0 items-center gap-1 text-[14px] leading-[18px] text-(--d-subtle) before:absolute before:top-1/2 before:right-full before:-bottom-1 before:mr-1 before:w-[33px] before:rounded-tl-[6px] before:border-t-2 before:border-l-2 before:border-(--d-faint)'>
    {children}
  </div>
);
function Quoted({
  message,
  channel,
  server,
  onJump
}: Pick<MessageRowProps, 'message' | 'channel' | 'server' | 'onJump'>): React.JSX.Element {
  useMessages(channel.id);
  const target = messageOf(channel.id, message.replyToId);
  if (!target)
    return (
      <ReplyLine>
        <ReplyIcon size={12} className='text-(--d-muted)' />
        <em className='truncate'>Original message was deleted</em>
      </ReplyLine>
    );
  return (
    <ReplyLine>
      <UserAvatar id={target.authorId} size={16} />
      <UserTag id={target.authorId} />
      <span className='shrink-0 font-medium' style={{ opacity: 0.9 }}>
        {message.pingReply !== false && '@'}
        <UserName id={target.authorId} server={server} />
      </span>
      <button
        type='button'
        className='min-w-0 truncate text-left hover:text-(--d-strong)'
        onClick={() => onJump(target.id)}
      >
        {DEEDS[target.kind] ? (
          <em>{DEEDS[target.kind]}</em>
        ) : target.text ? (
          <OneLine text={target.text.slice(0, 240)} server={server} />
        ) : (
          <em>{preview(target, server) || 'Click to see attachment'}</em>
        )}
      </button>
    </ReplyLine>
  );
}

function ThreadChip({
  threadId,
  parentId,
  server
}: {
  threadId: string;
  parentId: string;
  server?: Server;
}): React.JSX.Element | null {
  const shell = useShell();
  const list = useMessages(threadId);
  const thread = threadsOf(parentId).find(({ id }) => id === threadId);
  if (!thread) return null;
  const last = list.at(-1);
  return (
    <button
      type='button'
      className='mt-1.5 flex w-full max-w-[480px] flex-col gap-1 rounded-lg border border-(--d-line-muted) bg-(--d-high) p-2 text-left hover:bg-(--d-active)'
      onClick={() => shell.go(`/channels/${thread.serverId}/${thread.id}`)}
    >
      <span className='flex items-center gap-2 text-[14px]'>
        <span className='truncate font-semibold text-(--d-strong)'>{thread.name}</span>
        <span className='shrink-0 font-semibold text-(--d-link)'>
          {list.length === 1 ? '1 Message' : `${list.length} Messages`} ›
        </span>
      </span>
      {last ? (
        <span className='flex min-w-0 items-center gap-1.5 text-[14px] text-(--d-subtle)'>
          <UserAvatar id={last.authorId} size={16} />
          <UserName id={last.authorId} server={server} className='shrink-0 font-medium' />
          <span className='min-w-0 flex-1 truncate'>{preview(last, server)}</span>
          <span className='shrink-0 text-[12px] text-(--d-muted)'>{stamp(last.at)}</span>
        </span>
      ) : (
        <span className='text-[14px] text-(--d-muted)'>There are no recent messages in this thread.</span>
      )}
    </button>
  );
}

/** Discord greets with one of a set of lines, chosen by the message. These are its own words. */
/** What stands in a quote of a system message, after the name. */
const DEEDS: Partial<Record<Message['kind'], string>> = {
  join: 'joined the server',
  boost: 'boosted the server',
  pin: 'pinned a message',
  thread: 'started a thread',
  rename: 'changed the name',
  add: 'added somebody',
  leave: 'left',
  call: 'started a call'
};
const WELCOME: [string, string][] = [
  ['', ' joined the party.'],
  ['', ' is here.'],
  ['Welcome, ', '. We hope you brought pizza.'],
  ['A wild ', ' appeared.'],
  ['', ' just landed.'],
  ['', ' just slid into the server.'],
  ['', ' just showed up!'],
  ['Welcome ', '. Say hi!'],
  ['', ' hopped into the server.'],
  ['Everyone welcome ', '!'],
  ["Glad you're here, ", '.'],
  ['Good to see you, ', '.'],
  ['Yay you made it, ', '!']
];

function System({
  message,
  channel,
  server,
  onJump
}: Pick<MessageRowProps, 'message' | 'channel' | 'server' | 'onJump'>): React.JSX.Element {
  const shell = useShell();
  const who = (id: string): React.JSX.Element => (
    <button
      type='button'
      className='font-medium text-(--d-strong) hover:underline'
      onClick={(event) => shell.peek(id, event.currentTarget, server?.id)}
    >
      <UserName id={id} server={server} />
    </button>
  );
  const { kind, authorId, text } = message;
  const [before, ending] = WELCOME[Math.floor(message.at) % WELCOME.length];
  const after = userOf(authorId).name.endsWith('.') ? ending.replace(/^\./, '') : ending;
  const thread = kind === 'thread' ? threadsOf(channel.id).find(({ id }) => id === text) : undefined;
  const body = {
    join: (
      <>
        {before}
        {who(authorId)}
        {after}
      </>
    ),
    boost: <>{who(authorId)} just boosted the server!</>,
    pin: (
      <>
        {who(authorId)} pinned{' '}
        <button
          type='button'
          className='font-medium text-(--d-strong) hover:underline'
          onClick={() => onJump(text)}
        >
          a message
        </button>{' '}
        to this channel.
      </>
    ),
    thread: (
      <>
        {who(authorId)} started a thread:{' '}
        <button
          type='button'
          className='font-medium text-(--d-strong) hover:underline'
          onClick={() => thread && shell.go(`/channels/${thread.serverId}/${thread.id}`)}
        >
          {thread?.name ?? 'a deleted thread'}
        </button>
        .
      </>
    ),
    rename: text ? (
      <>
        {who(authorId)} changed the group name: <b className='font-medium text-(--d-strong)'>{text}</b>
      </>
    ) : (
      <>{who(authorId)} removed the group name.</>
    ),
    add: (
      <>
        {who(authorId)} added {who(text)} to the group.
      </>
    ),
    leave: text ? (
      <>
        {who(authorId)} removed {who(text)} from the group.
      </>
    ) : (
      <>{who(authorId)} left the group.</>
    ),
    call: text ? (
      <>
        {who(authorId)} started a call that lasted {text}.
      </>
    ) : (
      <>{who(authorId)} started a call. Nobody answered.</>
    )
  }[kind as 'join'];
  const icon =
    kind === 'boost' ? (
      <BoostIcon size={18} className='text-[#ff73fa]' />
    ) : kind === 'pin' ? (
      <PinIcon size={16} />
    ) : kind === 'thread' ? (
      <ThreadIcon size={18} />
    ) : kind === 'rename' ? (
      <PencilIcon size={16} />
    ) : (
      <svg
        viewBox='0 0 18 18'
        width={18}
        height={18}
        aria-hidden
        className={
          kind === 'leave' || (kind === 'call' && !text) ? 'text-(--d-critical)' : 'text-(--d-positive)'
        }
      >
        <path
          fill='currentColor'
          d={
            kind === 'leave'
              ? 'M9.700 4.100 4.800 9l4.900 4.900 1.400-1.400L8.600 10H15V8H8.600l2.500-2.500-1.400-1.400z'
              : 'M8.300 4.100 6.900 5.500 9.400 8H3v2h6.400l-2.500 2.500 1.400 1.400L13.200 9 8.300 4.100z'
          }
        />
      </svg>
    );
  return (
    <div className='text-[16px] leading-[1.375rem] text-(--d-subtle)'>
      <span className='absolute top-1.5 left-[27px]'>{icon}</span>
      {body}
      <time className='ml-1.5 text-[12px] text-(--d-muted)'>{stamp(message.at)}</time>
    </div>
  );
}
