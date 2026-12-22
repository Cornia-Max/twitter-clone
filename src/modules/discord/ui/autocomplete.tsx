import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { loadEmoji, searchEmoji } from '@/ui/emoji-data';
import { APPS } from '../engine/apps';
import { othersIn } from '../engine/dms';
import { permissionsIn } from '../engine/permissions';
import { isAround, nameIn, userOf } from '../engine/people';
import { canSee, channelsOf } from '../engine/servers';
import { messagesIn, myId } from '../engine/state';
import { BrandLogo } from '@/ui/brand-logo';
import { useMediaUrl } from '@/ui/media-url';
import { ChannelIcon } from './icons';
import { AnyEmoji } from './markup';
import { SCROLL } from './kit';
import { StatusDot, statusOf, UserAvatar } from './user-bits';
import type { EmojiGroup } from '@/ui/emoji-data';
import type { Command } from '../engine/commands';
import type { Channel, Server } from '../engine/types';

export interface Trigger {
  kind: '@' | '#' | ':' | '/';
  query: string;
  /** Where the word starts. */
  from: number;
}
/** What the word before the cursor asks for. */
export function triggerAt(text: string, cursor: number): Trigger | null {
  const before = text.slice(0, cursor);
  const command = /^\/(\w*)$/.exec(before);
  if (command) return { kind: '/', query: command[1], from: 0 };
  const word = /(^|[\s(])([@#])([^\s@#]*)$/.exec(before) ?? /(^|[\s(])(:)(\w{2,})$/.exec(before);
  if (!word) return null;
  return {
    kind: word[2] as Trigger['kind'],
    query: word[3].toLowerCase(),
    from: before.length - word[3].length - 1
  };
}

export interface Suggestion {
  key: string;
  /** Replaces the word. */
  insert: string;
  command?: Command;
  node: React.ReactNode;
  hint?: React.ReactNode;
}

const rank = (text: string, query: string): number => {
  const at = text.toLowerCase().indexOf(query);
  return at < 0 ? 99 : at === 0 ? 0 : 1;
};

function people(server: Server | undefined, channel: Channel, query: string): Suggestion[] {
  const recent = messagesIn(channel.id)
    .slice(-60)
    .map(({ authorId }) => authorId)
    .reverse();
  const ids = server ? Object.keys(server.members) : [...othersIn(channel), myId()];
  const found = ids
    .map((id) => ({
      id,
      user: userOf(id),
      score: Math.min(rank(nameIn(server, id), query), rank(userOf(id).username, query))
    }))
    .filter(({ score }) => score < 99)
    .sort((a, b) => {
      const spoke = (id: string): number => (recent.includes(id) ? recent.indexOf(id) : 100);
      return (
        a.score - b.score ||
        Number(a.id === myId()) - Number(b.id === myId()) ||
        spoke(a.id) - spoke(b.id) ||
        Number(isAround(b.id)) - Number(isAround(a.id)) ||
        a.user.name.localeCompare(b.user.name)
      );
    })
    .slice(0, 8)
    .map(({ id, user }): Suggestion => ({
      key: id,
      insert: `@${user.username} `,
      node: (
        <>
          <UserAvatar id={id} size={24} />
          <span className='truncate'>{nameIn(server, id)}</span>
          <StatusDot status={statusOf(id)} size={8} />
        </>
      ),
      hint: user.username
    }));
  if (!server) return found;
  const mine = permissionsIn(server, myId(), channel);
  const roles = server.roles
    .filter(
      (role) =>
        role.id !== server.id &&
        (role.mentionable || mine.has('mention_everyone')) &&
        rank(role.name, query) < 99
    )
    .slice(0, 5)
    .map((role): Suggestion => ({
      key: role.id,
      insert: `@${role.name} `,
      node: <span style={{ color: role.color ?? undefined }}>@{role.name}</span>,
      hint: 'Notify users with this role who have permission to view this channel.'
    }));
  const all = mine.has('mention_everyone')
    ? (['everyone', 'here'] as const)
        .filter((word) => word.startsWith(query))
        .map((word): Suggestion => ({
          key: word,
          insert: `@${word} `,
          node: `@${word}`,
          hint:
            word === 'everyone'
              ? 'Notify everyone who has permission to view this channel.'
              : 'Notify everyone online who has permission to view this channel.'
        }))
    : [];
  return [...found, ...all, ...roles].slice(0, 12);
}

function AppIcon({ id }: { id?: string }): React.JSX.Element {
  const url = useMediaUrl(id && APPS[id]?.iconUrl);
  return url ? (
    <img src={url} alt='' className='size-6 rounded-full' />
  ) : (
    <span className='grid size-6 place-items-center rounded-full bg-[#5865f2] text-white'>
      <BrandLogo brand='discord' mono size={14} />
    </span>
  );
}

/** The server's own emoji come first and need no loading. */
function emojiFor(groups: EmojiGroup[], server: Server | undefined, wanted: string): Suggestion[] {
  const own = (server?.emojis ?? [])
    .filter(({ name }) => rank(name, wanted) < 99)
    .map((e): Suggestion => ({
      key: e.id,
      insert: `:${e.name}: `,
      node: (
        <>
          <AnyEmoji value={`<:${e.name}:${e.id}>`} size={20} />:{e.name}:
        </>
      ),
      hint: server?.name
    }));
  const unicode = searchEmoji(groups, wanted)
    .sort((a, b) => Number(b.shortcode.startsWith(wanted)) - Number(a.shortcode.startsWith(wanted)))
    .map((e): Suggestion => ({
      key: e.shortcode,
      insert: `${e.char} `,
      node: (
        <>
          <AnyEmoji value={e.char} size={20} />:{e.shortcode}:
        </>
      )
    }));
  return [...own, ...unicode].slice(0, 10);
}

export function useSuggestions(
  trigger: Trigger | null,
  server: Server | undefined,
  channel: Channel,
  commands: Command[]
): Suggestion[] {
  const [groups, setGroups] = useState<EmojiGroup[]>([]);
  const colon = trigger?.kind === ':';
  useEffect(() => {
    let alive = true;
    if (colon) void loadEmoji().then((loaded) => alive && setGroups(loaded));
    return () => {
      alive = false;
    };
  }, [colon]);

  const kind = trigger?.kind;
  const query = trigger?.query ?? '';
  return useMemo(() => {
    if (kind === '@') return people(server, channel, query);
    if (kind === ':') return query ? emojiFor(groups, server, query) : [];
    if (kind === '#' && server)
      return channelsOf(server.id)
        .filter((c) => c.kind !== 'category' && rank(c.name, query) < 99 && canSee(server, c, myId()))
        .sort((a, b) => rank(a.name, query) - rank(b.name, query))
        .slice(0, 10)
        .map((c): Suggestion => ({
          key: c.id,
          insert: `#${c.name} `,
          node: (
            <>
              <ChannelIcon kind={c.kind} size={18} className='text-(--d-muted)' />
              <span className='truncate'>{c.name}</span>
            </>
          ),
          hint: channelsOf(server.id).find(({ id }) => id === c.parentId)?.name
        }));
    if (kind === '/')
      return commands
        .filter(({ name }) => name.includes(query.toLowerCase()))
        .sort((a, b) => rank(a.name, query) - rank(b.name, query))
        .map((command): Suggestion => ({
          key: `${command.appId}:${command.name}`,
          insert: '',
          command,
          node: (
            <>
              <AppIcon id={command.appId} />
              <span className='min-w-0'>
                <span className='block truncate text-[15px] font-semibold'>
                  /{command.name}
                  {command.options.map(({ name, required }) => (
                    <span
                      key={name}
                      className={cn(
                        'ml-1.5 rounded-[4px] bg-(--d-lowest) px-1 py-0.5 text-[12px] font-medium',
                        !required && 'opacity-60'
                      )}
                    >
                      {name}
                    </span>
                  ))}
                </span>
                <span className='block truncate text-[13px] text-(--d-muted)'>{command.description}</span>
              </span>
            </>
          ),
          hint: command.appId ? APPS[command.appId]?.name : 'Built-In'
        }));
    return [];
  }, [kind, query, server, channel, groups, commands]);
}

export function SuggestionList({
  items,
  active,
  title,
  onPick,
  onHover
}: {
  items: Suggestion[];
  active: number;
  title: string;
  onPick: (item: Suggestion) => void;
  onHover: (index: number) => void;
}): React.JSX.Element {
  return (
    <div className='absolute inset-x-2 bottom-full z-20 mb-2 overflow-hidden rounded-lg border border-(--d-line) bg-(--d-high) shadow-[0_8px_24px_rgb(0_0_0/.3)]'>
      <div
        className={cn('max-h-[340px] p-2 @max-[44rem]:max-h-[240px]', SCROLL)}
        role='listbox'
        aria-label={title}
      >
        <div className='px-2 pt-1 pb-2 text-[12px] font-semibold text-(--d-muted)'>{title}</div>
        {items.map((item, i) => (
          <button
            key={item.key}
            type='button'
            role='option'
            aria-selected={i === active}
            tabIndex={-1}
            ref={(element) => {
              if (i === active) element?.scrollIntoView({ block: 'nearest' });
            }}
            className={cn(
              'flex min-h-9 w-full items-center gap-2 rounded-[4px] px-2 py-1 text-left text-[15px] font-medium text-(--d-text)',
              i === active && 'bg-(--d-active)'
            )}
            onPointerMove={() => i !== active && onHover(i)}
            // Before the field loses focus.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => onPick(item)}
          >
            <span className='flex min-w-0 flex-1 items-center gap-2'>{item.node}</span>
            {item.hint && (
              <span className='max-w-[45%] shrink-0 truncate text-[13px] text-(--d-muted)'>{item.hint}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
