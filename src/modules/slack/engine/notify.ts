import { dismissNotifications, notify } from '@/world/comms';
import { clock } from '@/kernel/clock';
import { flat } from './markup';
import { userOf } from './people';
import { channelOf, follows, mentionsMe, messageOf, messagesIn, pathOf, wsOf } from './state';
import { ME } from './types';
import type { Channel, Message, Workspace } from './types';
import type { Id } from '@/contracts/common';

/** How a conversation is called: a channel by its name, everything else by who is in it. */
export function nameOf(ws: Workspace | undefined, channel: Channel): string {
  if (channel.kind === 'channel') return channel.name;
  const others = channel.members.map((id) => userOf(ws, id).name);
  if (channel.kind === 'dm') return others[0] ?? userOf(ws, ME).name;
  return channel.name || others.map((name) => name.split(' ')[0]).join(', ');
}

export function preview(message: Message, ws: Workspace | undefined): string {
  const text = flat(message.text, ws);
  if (text) return text;
  const [file] = message.files ?? [];
  if (file) return file.kind === 'image' ? 'Sent an image' : `Sent ${file.name ?? 'a file'}`;
  return message.card?.title ?? '';
}

/** The player's own rules for what may ring. */
export function maybeNotify(message: Message, looking: boolean): void {
  const channel = channelOf(message.channelId);
  const ws = wsOf(channel?.ws);
  if (!ws || !channel?.joined || message.kind !== 'text' || message.onlyMe || looking) return;
  if (ws.notify === 'nothing' || (ws.me.pausedUntil ?? 0) > clock.now()) return;
  const direct = channel.kind !== 'channel' && !message.thread;
  const muted = ws.muted.includes(channel.id);
  const root = messageOf(channel.id, message.thread);
  const meant = direct || mentionsMe(message) || (!!root && follows(ws, messagesIn(channel.id), root));
  if (!meant && (ws.notify !== 'all' || muted || message.thread)) return;
  if (muted && !mentionsMe(message)) return;
  const user = userOf(ws, message.by);
  const place =
    channel.kind === 'channel' ? `#${channel.name}` : channel.kind === 'group' ? nameOf(ws, channel) : '';
  notify({
    appId: 'slack',
    title: [user.name, place && `(${place})`].filter(Boolean).join(' '),
    body: preview(message, ws),
    path: pathOf(channel, message.thread),
    avatarUrl: user.avatarUrl,
    group: `slack:${channel.id}`,
    at: message.at,
    ...(!user.isTool && { actions: [{ id: 'reply', label: 'Reply', input: true }] })
  });
}

export const clearNotifications = (channelId: Id): void =>
  dismissNotifications((n) => n.appId === 'slack' && n.group === `slack:${channelId}`);
