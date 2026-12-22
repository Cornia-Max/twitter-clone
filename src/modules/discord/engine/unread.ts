import type { Message, NotifySettings, NotifyLevel, UserId } from './types';
import type { Id, Ms } from '@/contracts/common';

export interface Reader {
  id: UserId;
  roleIds: Id[];
}

/** Does this message ping that person? `@here` counts like `@everyone`: whoever reads it was there. */
export function mentions(
  message: Pick<Message, 'text' | 'authorId' | 'pingReply' | 'replyToId'>,
  reader: Reader,
  options: { suppressEveryone?: boolean; suppressRoles?: boolean; repliedAuthorId?: UserId } = {}
): boolean {
  if (message.authorId === reader.id) return false;
  if (message.text.includes(`<@${reader.id}>`)) return true;
  if (message.pingReply && message.replyToId && options.repliedAuthorId === reader.id) return true;
  if (!options.suppressEveryone && /(^|\s)@(everyone|here)\b/.test(message.text)) return true;
  return !options.suppressRoles && reader.roleIds.some((id) => message.text.includes(`<@&${id}>`));
}

/** Index of the first unread message, or -1. Own messages never count as unread. */
export function firstUnread(messages: readonly Message[], readAt: Ms, me: UserId): number {
  // Messages are in order of time and the unread ones are at the end, so walk back from there.
  let first = -1;
  for (let i = messages.length - 1; i >= 0 && messages[i].at > readAt; i--)
    if (messages[i].authorId !== me && !messages[i].ephemeral) first = i;
  return first;
}

export interface ChannelBadge {
  unread: boolean;
  mentions: number;
}

export function badgeOf(
  messages: readonly Message[],
  readAt: Ms,
  reader: Reader,
  options: { suppressEveryone?: boolean; suppressRoles?: boolean; everyMessage?: boolean } = {}
): ChannelBadge {
  let unread = false;
  let count = 0;
  for (let i = messages.length - 1; i >= 0 && messages[i].at > readAt; i--) {
    const message = messages[i];
    if (message.authorId === reader.id || message.ephemeral) continue;
    unread = true;
    const repliedAuthorId = message.pingReply
      ? messages.find(({ id }) => id === message.replyToId)?.authorId
      : undefined;
    if (options.everyMessage || mentions(message, reader, { ...options, repliedAuthorId })) count++;
  }
  return { unread, mentions: count };
}

export const isMuted = (settings: NotifySettings | undefined, channelId: Id | undefined, now: Ms): boolean =>
  (settings?.mutedUntil ?? 0) > now ||
  (channelId ? (settings?.channels?.[channelId]?.mutedUntil ?? 0) > now : false);

export const levelFor = (
  settings: NotifySettings | undefined,
  channelIds: (Id | undefined)[],
  fallback: NotifyLevel
): NotifyLevel => {
  for (const id of channelIds) {
    const level = id && settings?.channels?.[id]?.level;
    if (level) return level;
  }
  return settings?.level ?? fallback;
};

/** Should the phone buzz for this message? */
export function shouldNotify(input: {
  message: Message;
  reader: Reader;
  settings?: NotifySettings;
  channelIds: (Id | undefined)[];
  fallback: NotifyLevel;
  repliedAuthorId?: UserId;
  now: Ms;
}): boolean {
  const { message, reader, settings, channelIds, fallback, repliedAuthorId, now } = input;
  if (message.authorId === reader.id || message.ephemeral) return false;
  const level = levelFor(settings, channelIds, fallback);
  if (level === 'nothing') return false;
  if (channelIds.some((id) => isMuted(settings, id, now))) return false;
  return (
    level === 'all' ||
    mentions(message, reader, {
      suppressEveryone: settings?.suppressEveryone,
      suppressRoles: settings?.suppressRoles,
      repliedAuthorId
    })
  );
}

/** A name group starts with every new author, after seven minutes, and at replies and system lines. */
export function startsGroup(message: Message, previous: Message | undefined): boolean {
  return (
    !previous ||
    message.kind !== 'text' ||
    previous.kind !== 'text' ||
    !!message.replyToId ||
    message.authorId !== previous.authorId ||
    message.at - previous.at > 7 * 60_000 ||
    !isSameDay(message.at, previous.at)
  );
}

export const isSameDay = (a: Ms, b: Ms): boolean => new Date(a).toDateString() === new Date(b).toDateString();
