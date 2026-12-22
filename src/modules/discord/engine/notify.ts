import { dismissNotifications, notify } from '@/world/comms';
import { clock } from '@/kernel/clock';
import { flatText, plainText } from './markdown';
import { shouldNotify } from './unread';
import { channelOf, live, lockedOut, me, messageOf, myId, serverOf } from './state';
import { nameIn, userOf } from './people';
import type { Channel, Message, Server } from './types';
import type { Id } from '@/contracts/common';

export const pathOf = (channel: Pick<Channel, 'id' | 'serverId'>): string =>
  `/channels/${channel.serverId ?? '@me'}/${channel.id}`;

/** What a message says, in one line, with names written out. */
export function preview(
  message: Message,
  server: Server | undefined = serverOf(channelOf(message.channelId)?.serverId)
): string {
  const text = flatText(
    plainText(message.text, {
      user: (id) => nameIn(server, id),
      role: (id) => server?.roles.find((role) => role.id === id)?.name ?? 'deleted-role',
      channel: (id) => channelOf(id)?.name ?? 'deleted-channel'
    })
  );
  if (text) return text;
  if (message.poll) return `📊 ${message.poll.question}`;
  const [file] = message.attachments ?? [];
  if (file) return file.kind === 'image' ? 'Sent an image' : `Sent ${file.name ?? 'a file'}`;
  return message.embeds?.[0]?.title ?? '';
}

export function maybeNotify(message: Message): void {
  const channel = channelOf(message.channelId);
  if (!channel || message.kind !== 'text' || message.authorId === myId()) return;
  if (live.get().openId === channel.id && document.visibilityState === 'visible') return;
  const mine = me();
  if (mine.status === 'dnd' || lockedOut()) return;
  const server = serverOf(channel.serverId);
  const replied = message.pingReply ? messageOf(channel.id, message.replyToId)?.authorId : undefined;
  const key = server?.id ?? '@me';
  const ok = shouldNotify({
    message,
    reader: { id: myId(), roleIds: server?.members[myId()]?.roleIds ?? [] },
    settings: mine.notify[key],
    channelIds: [channel.id, channel.parentId],
    fallback: server?.notifyDefault ?? 'all',
    repliedAuthorId: replied,
    now: clock.now()
  });
  if (!ok) return;
  const author = userOf(message.authorId);
  const name = nameIn(server, message.authorId);
  notify({
    appId: 'discord',
    title: server
      ? `${name} (#${channel.name}, ${server.name})`
      : channel.kind === 'group'
        ? `${name} (${channel.name || 'Group'})`
        : name,
    body: preview(message, server),
    path: pathOf(channel),
    avatarUrl: author.avatarUrl || undefined,
    group: `discord:${channel.id}`,
    at: message.at
  });
}

export const clearNotifications = (channelId: Id): void =>
  dismissNotifications((n) => n.appId === 'discord' && n.group === `discord:${channelId}`);
