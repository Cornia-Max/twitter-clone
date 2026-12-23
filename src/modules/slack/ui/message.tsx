import { useState } from 'react';
import cn from 'clsx';
import { Bookmark, Check, Headphones, MessageCircle, MoreVertical, Pin, SmilePlus, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl, toast } from '@/os/api';
import { copyText } from '@/os/share-sheet';
import { EmojiPicker } from '@/ui/emoji-picker';
import { duration, plural, timeAgo, timeOfDay } from '@/ui/format';
import { useLongPress } from '@/ui/gestures';
import { Media } from '@/ui/media';
import { usd } from '@/world/money';
import { makeItTrue } from '@/world/story/open';
import { decide } from '../engine/acts';
import { plain, resolve } from '../engine/markup';
import { change, markUnread, react, togglePin, toggleSaved } from '../engine/messages';
import { nameOf } from '../engine/notify';
import { useUser, userOf } from '../engine/people';
import { editWs, follows, messagesIn, pathOf, repliesOf } from '../engine/state';
import { ME } from '../engine/types';
import { Body } from './body';
import { Drop, Face, IconButton, PointMenu, useShell, styles } from './kit';
import type { MenuEntry } from '@/ui/menu';
import type { Message as Msg } from '../engine/types';

const QUICK = ['✅', '👀', '🙌', '👍', '❤️', '😂'];

/** What one can do with a message, for the menu behind a long press, a right click and the three dots. */
function useActions(message: Msg, onEdit: () => void): MenuEntry[] {
  const { ws, open, to } = useShell();
  const channel = ws.channels[message.channelId];
  const mine = message.by === ME;
  const saved = ws.saved.some((s) => s.messageId === message.id);
  const pinned = channel?.pins.includes(message.id);
  if (!channel) return [];
  const list = messagesIn(channel.id);
  const root = message.thread ?? message.id;
  const following = follows(ws, list, list.find((m) => m.id === root) ?? message);
  return [
    { label: 'Reply in thread', onSelect: () => to(`/${channel.id}/thread/${root}`) },
    {
      label: saved ? 'Remove from Later' : 'Save for later',
      onSelect: () => toggleSaved(channel.id, message.id)
    },
    { label: 'Remind me', onSelect: () => open({ kind: 'remind', message }) },
    { label: 'Mark unread', onSelect: () => markUnread(channel.id, message.id) },
    {
      label: following ? 'Turn off notifications for replies' : 'Get notified about new replies',
      onSelect: () => void editWs(ws.id, (w) => void (w.follows[root] = !following))
    },
    'divider',
    {
      label: 'Copy text',
      onSelect: () => void copyText(plain(message.text, ws))
    },
    ...(mine && message.text
      ? [{ label: 'Make it true', onSelect: () => makeItTrue(plain(message.text, ws)) }]
      : []),
    {
      label: 'Copy link',
      onSelect: () =>
        void copyText(
          `https://app.slack.com${pathOf(channel, message.thread ? message.thread : undefined)}?m=${message.id}`
        )
    },
    {
      label: pinned ? 'Unpin from conversation' : 'Pin to conversation',
      onSelect: () => togglePin(channel.id, message.id)
    },
    ...((mine
      ? [
          'divider',
          message.kind === 'text' && { label: 'Edit message', onSelect: onEdit },
          { label: 'Delete message', danger: true, onSelect: () => open({ kind: 'delete', message }) }
        ]
      : [
          'divider',
          // Who runs the workspace may take anything down.
          { label: 'Delete message', danger: true, onSelect: () => open({ kind: 'delete', message }) }
        ]) as MenuEntry[])
  ];
}

function Files({ message }: { message: Msg }): React.JSX.Element | null {
  const { open } = useShell();
  if (!message.files?.length) return null;
  return (
    <div className='mt-1 flex flex-wrap gap-2'>
      {message.files.map((file, index) => {
        const picture = file.kind === 'image' || file.kind === 'gif' || file.kind === 'svg';
        return (
          <div key={file.id} className='max-w-full'>
            {picture && (
              <p className='mb-1 truncate text-[13px] text-[var(--s-dim)]'>{file.name ?? 'Image'}</p>
            )}
            <Media
              item={file}
              controls
              onClick={
                picture
                  ? () => open({ kind: 'picture', message, index })
                  : file.kind === 'file'
                    ? () => openFile(file.url)
                    : undefined
              }
              className={cn(
                'max-w-full',
                picture &&
                  'max-h-72 w-auto cursor-zoom-in rounded-lg border border-[var(--s-line)] object-contain',
                file.kind === 'video' && 'max-h-72 rounded-lg',
                file.kind === 'file' && 'w-72 rounded-xl!'
              )}
            />
          </div>
        );
      })}
    </div>
  );
}
function openFile(url: string): void {
  const match = /^vfs:phone:(\/.*)\/[^/]+$/s.exec(url);
  if (match) openApp('files', `/?volume=phone&path=${encodeURIComponent(match[1])}`);
  else
    void fetch(url).then(
      (r) => r.ok && openUrl(url),
      () => toast('This file could not be opened.')
    );
}

function CardView({ card }: { card: NonNullable<Msg['card']> }): React.JSX.Element {
  const host =
    card.url && URL.canParse(card.url) ? new URL(card.url).hostname.replace(/^www\./, '') : undefined;
  return (
    <div className='mt-1 max-w-xl border-l-4 pl-3' style={{ borderColor: card.color ?? 'var(--s-line)' }}>
      {(card.app ?? host) && <p className='text-[13px] text-[var(--s-dim)]'>{card.app ?? host}</p>}
      {card.url ? (
        <button
          type='button'
          onClick={() => openUrl(card.url!, { preferApp: true })}
          className='text-left text-[15px] leading-[21px] font-bold text-[var(--s-link)] hover:underline'
        >
          {card.title}
        </button>
      ) : (
        <p className='text-[15px] leading-[21px] font-bold'>{card.title}</p>
      )}
      {card.text && <p className='text-[15px] leading-[21px] whitespace-pre-line'>{card.text}</p>}
    </div>
  );
}

const STAGE: Record<string, string> = {
  running: 'Approved. Being worked on.',
  done: 'Done.',
  dropped: 'Declined.',
  refused: 'Refused.',
  failed: 'Not done.',
  talking: 'Being talked about.'
};
/** A plan with two buttons. What it says is what the console says at this moment. */
function RequestCard({ message }: { message: Msg }): React.JSX.Element | null {
  const { ws } = useShell();
  const [, again] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const request = tryService('hq')
    ?.requests(ws.id)
    .find(({ id }) => id === message.request);
  if (!request) return <p className='text-[15px] text-[var(--s-dim)]'>This plan no longer exists.</p>;
  const answer = (yes: boolean): void => {
    setProblem(decide(ws, message, yes));
    again((n) => n + 1);
  };
  return (
    <div className='mt-1 max-w-xl rounded-xl border border-[var(--s-line)] p-3'>
      <p className='text-[13px] text-[var(--s-dim)]'>Needs your decision</p>
      <p className='text-[15px] leading-[21px] font-black'>{request.title}</p>
      {request.plan && (
        <>
          <p className='mt-1 text-[15px] leading-[21px]'>{request.plan.text}</p>
          <dl className='mt-2 flex gap-6 text-[13px]'>
            <div>
              <dt className='text-[var(--s-dim)]'>Cost</dt>
              <dd className='text-[15px] font-bold'>
                {request.plan.cents ? usd(request.plan.cents, { compact: true }) : 'None'}
              </dd>
            </div>
            <div>
              <dt className='text-[var(--s-dim)]'>Takes</dt>
              <dd className='text-[15px] font-bold'>
                {plural(Math.max(1, Math.round(request.plan.days)), 'day')}
              </dd>
            </div>
          </dl>
        </>
      )}
      {request.stage === 'proposed' ? (
        <div className='mt-3 flex gap-2'>
          <button
            type='button'
            onClick={() => answer(true)}
            className='min-h-10 rounded-lg bg-[var(--s-green)] px-4 text-[15px] font-bold text-white'
          >
            Approve
          </button>
          <button
            type='button'
            onClick={() => answer(false)}
            className='min-h-10 rounded-lg border border-[var(--s-line)] px-4 text-[15px] font-bold text-[var(--s-red)]'
          >
            Decline
          </button>
        </div>
      ) : (
        <p className='mt-2 flex items-center gap-1.5 text-[14px] font-bold text-[var(--s-dim)]'>
          {['dropped', 'refused', 'failed'].includes(request.stage) ? <X size={15} /> : <Check size={15} />}
          {STAGE[request.stage]} {(request.stage === 'done' || request.stage === 'failed') && request.result}
        </p>
      )}
      {problem && (
        <p role='alert' className='mt-2 text-[14px] text-[var(--s-red)]'>
          {problem}
        </p>
      )}
    </div>
  );
}

function Reactions({ message }: { message: Msg }): React.JSX.Element | null {
  const { ws, open } = useShell();
  if (!message.reactions?.length) return null;
  return (
    <div className='mt-1 flex flex-wrap gap-1'>
      {message.reactions.map(({ emoji, by }) => {
        const mine = by.includes(ME);
        const names = by.map((id) => userOf(ws, id).name).join(', ');
        return (
          <button
            key={emoji}
            type='button'
            title={`${names} reacted with ${emoji}`}
            aria-label={`${emoji} ${by.length}, ${names}`}
            aria-pressed={mine}
            onClick={() => react(message.channelId, message.id, emoji, ME)}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              open({ kind: 'reactions', message });
            }}
            className={cn(
              'flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[13px]',
              mine
                ? 'border-[var(--s-link)] bg-[var(--s-mention)] font-bold text-[var(--s-link)]'
                : 'border-transparent bg-[var(--s-soft)] text-[var(--s-text)]'
            )}
          >
            <span className='text-[15px]'>{emoji}</span>
            {by.length}
          </button>
        );
      })}
      <EmojiPicker
        onPick={(emoji) => react(message.channelId, message.id, emoji, ME, 'add')}
        trigger={
          <button
            type='button'
            aria-label='Add reaction'
            className='grid h-7 w-9 place-items-center rounded-full bg-[var(--s-soft)] text-[var(--s-dim)]'
          >
            <SmilePlus size={16} />
          </button>
        }
      />
    </div>
  );
}

function ThreadRow({ message, list }: { message: Msg; list: Msg[] }): React.JSX.Element | null {
  const { ws, to } = useShell();
  const replies = repliesOf(list, message.id);
  if (!replies.length) return null;
  const people = [...new Set(replies.map(({ by }) => by))].slice(0, 4);
  return (
    <button
      type='button'
      onClick={() => to(`/${message.channelId}/thread/${message.id}`)}
      className='mt-1.5 -ml-1 flex max-w-full items-center gap-1.5 rounded-lg border border-transparent p-1 text-left hover:border-[var(--s-line)] hover:bg-[var(--s-bg)]'
    >
      {people.map((id) => (
        <Face key={id} user={userOf(ws, id)} size={22} />
      ))}
      <span className='ml-1 text-[13px] font-bold whitespace-nowrap text-[var(--s-link)]'>
        {plural(replies.length, 'reply', 'replies')}
      </span>
      <span className='truncate text-[13px] text-[var(--s-dim)]'>
        {timeAgo(replies.at(-1)!.at, { style: 'long' })}
      </span>
    </button>
  );
}

export function EditBox({ message, onDone }: { message: Msg; onDone: () => void }): React.JSX.Element {
  const { ws } = useShell();
  const [text, setText] = useState(() => plain(message.text, ws, true));
  const save = (): void => {
    if (text.trim())
      change(message.channelId, message.id, (m) => {
        const next = resolve(text.trim(), ws);
        if (next === m.text) return;
        m.text = next;
        m.editedAt = clock.now();
      });
    onDone();
  };
  return (
    <div className='mt-1 rounded-xl border border-[var(--s-line)] bg-[var(--s-bg)] p-2'>
      <textarea
        autoFocus
        aria-label='Edit message'
        value={text}
        rows={Math.min(8, text.split('\n').length + 1)}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onDone();
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            save();
          }
        }}
        className='w-full resize-none bg-transparent text-[16px] leading-[22px] outline-none'
      />
      <div className='flex justify-end gap-2'>
        <button
          type='button'
          onClick={onDone}
          className='min-h-9 rounded-lg border border-[var(--s-line)] px-3 text-[14px] font-bold'
        >
          Cancel
        </button>
        <button
          type='button'
          onClick={save}
          disabled={!text.trim()}
          className='min-h-9 rounded-lg bg-[var(--s-green)] px-3 text-[14px] font-bold text-white disabled:opacity-40'
        >
          Save
        </button>
      </div>
    </div>
  );
}

export function MessageRow({
  message,
  list,
  joined,
  others = 0,
  inThread,
  flash,
  where
}: {
  message: Msg;
  /** The conversation it stands in, for its thread. */
  list: Msg[];
  /** Right after another one of the same person: no face, no name. */
  joined?: boolean;
  /** How many more did the same at the same time (a grey line). */
  others?: number;
  inThread?: boolean;
  flash?: boolean;
  /** Names the channel above it, in lists of messages from everywhere. */
  where?: boolean;
}): React.JSX.Element {
  const { ws, to, narrow } = useShell();
  const user = useUser(ws.id, message.by);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const actions = useActions(message, () => setEditing(true));
  const press = useLongPress(({ x, y }) => setMenu({ x, y }), { disabled: editing || message.onlyMe });
  const channel = ws.channels[message.channelId];
  const time = timeOfDay(message.at);
  const saved = ws.saved.find((s) => s.messageId === message.id && !s.done);
  const pinned = channel?.pins.includes(message.id);
  const showUser = (): void => {
    if (!user.isMe && !user.isTool) to(`/user/${encodeURIComponent(user.id)}`);
  };

  if (message.kind === 'event')
    return (
      <div id={`m-${message.id}`} className='flex items-start gap-2 px-4 py-1.5'>
        <span className='flex w-9 shrink-0 justify-end pt-0.5'>
          <Face user={user} size={20} />
        </span>
        <p className='min-w-0 text-[14px] leading-[20px] text-[var(--s-dim)]'>
          <button type='button' onClick={showUser} className='font-bold text-[var(--s-text)]'>
            {user.name}
          </button>
          {others > 0 && ` and ${others === 1 ? 'one other' : `${others} others`}`}{' '}
          <Inline text={message.text} /> <span className='text-[12px]'>{time}</span>
        </p>
      </div>
    );
  const compact = joined && !pinned && !saved && message.kind === 'text' && !message.broadcast;
  return (
    <div
      id={`m-${message.id}`}
      {...press}
      className={cn(
        'group/m relative flex gap-2 px-4 select-text',
        compact ? 'py-0.5' : 'pt-2 pb-1',
        !narrow && 'hover:bg-[var(--s-hover)]',
        (saved ?? pinned) && 'bg-[var(--s-mine)]',
        menu && 'bg-[var(--s-hover)]',
        flash && styles.flash
      )}
    >
      {compact ? (
        <span className='w-9 shrink-0 pt-1 text-right text-[10px] whitespace-nowrap text-[var(--s-dim)] opacity-0 group-hover/m:opacity-100'>
          {time.replace(/ [AP]M/, '')}
        </span>
      ) : (
        <button
          type='button'
          aria-label={user.name}
          tabIndex={-1}
          onClick={showUser}
          className='mt-0.5 h-9 shrink-0'
        >
          <Face user={user} />
        </button>
      )}
      <div className='min-w-0 flex-1'>
        {(pinned ?? saved) && !compact && (
          <p className='mb-0.5 flex items-center gap-1 text-[12px] text-[var(--s-dim)]'>
            {pinned ? <Pin size={12} /> : <Bookmark size={12} />}
            {pinned ? 'Pinned' : 'Saved for later'}
          </p>
        )}
        {message.broadcast && !inThread && (
          <button
            type='button'
            onClick={() => to(`/${message.channelId}/thread/${message.thread}`)}
            className='block max-w-full truncate text-[13px] text-[var(--s-dim)]'
          >
            replied to a thread:{' '}
            <span className='text-[var(--s-link)]'>
              {plain(list.find((m) => m.id === message.thread)?.text ?? 'plan', ws).slice(0, 60) || 'plan'}
            </span>
          </button>
        )}
        {!compact && (
          <p className='flex min-w-0 items-baseline gap-1.5 leading-[20px]'>
            <button
              type='button'
              onClick={showUser}
              className='truncate text-[15px] font-black hover:underline'
            >
              {user.name}
            </button>
            {user.isTool && (
              <span className='rounded-[3px] bg-[var(--s-soft)] px-1 text-[10px] font-bold text-[var(--s-dim)]'>
                APP
              </span>
            )}
            {user.profile.status && <span title={user.profile.status.text}>{user.profile.status.emoji}</span>}
            <span className='shrink-0 text-[12px] text-[var(--s-dim)]'>{time}</span>
            {where && channel && (
              <span className='truncate text-[12px] text-[var(--s-dim)]'>
                {channel.kind === 'channel' ? `#${channel.name}` : nameOf(ws, channel)}
              </span>
            )}
          </p>
        )}
        {message.onlyMe && <p className='text-[12px] text-[var(--s-dim)]'>Only visible to you</p>}
        {editing ? (
          <EditBox message={message} onDone={() => setEditing(false)} />
        ) : message.kind === 'huddle' ? (
          <HuddleCard message={message} />
        ) : (
          message.text && <Body text={message.text} />
        )}
        {message.editedAt && !editing && <span className='text-[12px] text-[var(--s-dim)]'>(edited)</span>}
        {message.card && <CardView card={message.card} />}
        {message.request && <RequestCard message={message} />}
        <Files message={message} />
        <Reactions message={message} />
        {!inThread && !message.thread && <ThreadRow message={message} list={list} />}
      </div>
      {!narrow && !editing && !message.onlyMe && (
        <div className='absolute -top-4 right-4 z-10 hidden rounded-lg border border-[var(--s-line)] bg-[var(--s-raised)] p-0.5 shadow-sm group-focus-within/m:flex group-hover/m:flex'>
          {QUICK.slice(0, 3).map((emoji) => (
            <button
              key={emoji}
              type='button'
              aria-label={`React with ${emoji}`}
              onClick={() => react(message.channelId, message.id, emoji, ME)}
              className='grid size-8 place-items-center rounded-md text-[16px] hover:bg-[var(--s-soft)]'
            >
              {emoji}
            </button>
          ))}
          <EmojiPicker
            onPick={(emoji) => react(message.channelId, message.id, emoji, ME, 'add')}
            trigger={
              <button
                type='button'
                aria-label='Find another reaction'
                className='grid size-8 place-items-center rounded-md text-[var(--s-dim)] hover:bg-[var(--s-soft)]'
              >
                <SmilePlus size={18} />
              </button>
            }
          />
          {!inThread && (
            <IconButton
              label='Reply in thread'
              className='size-8'
              onClick={() => to(`/${message.channelId}/thread/${message.thread ?? message.id}`)}
            >
              <MessageCircle size={18} />
            </IconButton>
          )}
          <IconButton
            label='Save for later'
            className='size-8'
            onClick={() => toggleSaved(message.channelId, message.id)}
          >
            <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
          </IconButton>
          <Drop
            items={actions}
            trigger={
              <IconButton label='More actions' className='size-8'>
                <MoreVertical size={18} />
              </IconButton>
            }
          />
        </div>
      )}
      <PointMenu at={menu} onClose={() => setMenu(null)}>
        {(close) => (
          <>
            <div className='mb-1 flex justify-between gap-1 px-3'>
              {QUICK.map((emoji) => (
                <button
                  key={emoji}
                  type='button'
                  aria-label={`React with ${emoji}`}
                  onClick={() => {
                    react(message.channelId, message.id, emoji, ME);
                    close();
                  }}
                  className='grid size-10 place-items-center rounded-full bg-[var(--s-soft)] text-[20px]'
                >
                  {emoji}
                </button>
              ))}
            </div>
            <ActionList items={actions} close={close} />
          </>
        )}
      </PointMenu>
    </div>
  );
}

const ActionList = ({ items, close }: { items: MenuEntry[]; close: () => void }): React.JSX.Element => (
  <>
    {items.map((item, i) =>
      item === 'divider' ? (
        <div key={i} className='my-1.5 h-px bg-[var(--s-line)]' />
      ) : item ? (
        <button
          key={i}
          type='button'
          role='menuitem'
          onClick={() => {
            close();
            item.onSelect();
          }}
          className={cn(
            'block w-full px-5 py-2 text-left hover:bg-[var(--s-hover)]',
            item.danger && 'text-[var(--s-red)]'
          )}
        >
          {item.label}
        </button>
      ) : null
    )}
  </>
);

/** Text inside a line of its own words. */
const Inline = ({ text }: { text: string }): React.JSX.Element => {
  const { ws } = useShell();
  return <>{plain(text, ws)}</>;
};

function HuddleCard({ message }: { message: Msg }): React.JSX.Element {
  const { ws } = useShell();
  const [open, setOpen] = useState(false);
  const { people = [], endedAt } = message.huddle ?? {};
  return (
    <div className='mt-1 max-w-md rounded-xl border border-[var(--s-line)] p-3'>
      <p className='flex items-center gap-2 text-[15px] font-bold'>
        <Headphones size={17} />
        {endedAt ? 'A huddle happened' : 'Huddle'}
      </p>
      <p className='text-[14px] text-[var(--s-dim)]'>
        {people.map((id) => userOf(ws, id).name.split(' ')[0]).join(', ')}
        {endedAt ? `, ${duration(Math.max(1000, endedAt - message.at), 'long')}` : ' in it now'}
      </p>
      {message.text && (
        <>
          <button
            type='button'
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            className='mt-1 text-[13px] font-bold text-[var(--s-link)]'
          >
            {open ? 'Hide transcript' : 'View transcript'}
          </button>
          {open && <p className='mt-1 text-[14px] leading-[20px] whitespace-pre-line'>{message.text}</p>}
        </>
      )}
    </div>
  );
}
