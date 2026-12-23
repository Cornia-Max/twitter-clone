import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chats, channelOf, editChannel, editWs, live, markRead, messageOf, wsOf } from './state';
import { maybeNotify } from './notify';
import { getActor } from '@/world/actors';
import { withoutOwnName } from '@/world/chat-manners';
import { ME } from './types';
import type { Message, UserId } from './types';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Something was written in one of the player's Slack workspaces. */
    'slack.message': Message;
  }
}

export type Draft = Omit<Message, 'id' | 'at' | 'kind'> & Partial<Pick<Message, 'id' | 'at' | 'kind'>>;

/** Puts messages where they belong in time. Says nothing to anybody about it. */
export function insert(channelId: Id, drafts: Message[]): void {
  if (!drafts.length) return;
  chats.set((s) => {
    const list = s.byChannel[channelId] ?? [];
    const known = new Set(list.map(({ id }) => id));
    s.byChannel[channelId] = [
      ...list,
      ...drafts
        .filter(({ id }) => !known.has(id))
        .map((m) => (m.by === ME ? m : { ...m, text: withoutOwnName(m.text, getActor(m.by)?.name ?? '') }))
    ].sort((a, b) => a.at - b.at);
  });
}

/** Somebody says something, now or (after an absence) back then. */
export function post(draft: Draft): Message {
  const now = clock.now();
  const message: Message = {
    ...draft,
    id: draft.id ?? newId('m'),
    at: draft.at ?? now,
    kind: draft.kind ?? 'text'
  };
  insert(message.channelId, [message]);
  const channel = channelOf(message.channelId);
  if (channel?.kind !== 'channel' && channel && !channel.joined)
    editChannel(channel.id, (c) => void (c.joined = true));
  live.set((s) => {
    if (s.typing[message.channelId]) delete s.typing[message.channelId][message.by];
  });
  if (message.by === ME) markRead(message.channelId, message.at);
  else {
    const { open } = live.get();
    const looking = open?.channelId === message.channelId && document.visibilityState === 'visible';
    if (looking && (!message.thread || open.thread === message.thread))
      markRead(message.channelId, message.at);
    maybeNotify(message, looking && (!message.thread || open.thread === message.thread));
  }
  bus.emit('slack.message', message);
  return message;
}

export function change(channelId: Id, id: Id, recipe: (draft: Message) => void): void {
  chats.set((s) => {
    const message = s.byChannel[channelId]?.find((m) => m.id === id);
    if (message) recipe(message);
  });
}

export function react(channelId: Id, id: Id, emoji: string, by: UserId, only?: 'add'): void {
  change(channelId, id, (m) => {
    const all = (m.reactions ??= []);
    const one = all.find((r) => r.emoji === emoji);
    if (!one) all.push({ emoji, by: [by] });
    else if (!one.by.includes(by)) one.by.push(by);
    else if (only !== 'add') {
      one.by = one.by.filter((id) => id !== by);
      if (!one.by.length) m.reactions = all.filter((r) => r !== one);
    }
  });
}

/** Deleted for everybody. Replies stay with a stub, as in Slack. */
export function remove(channelId: Id, id: Id): void {
  const message = messageOf(channelId, id);
  const channel = channelOf(channelId);
  if (!message || !channel) return;
  chats.set((s) => {
    const list = s.byChannel[channelId] ?? [];
    if (list.some((m) => m.thread === id)) {
      const root = list.find((m) => m.id === id);
      if (root)
        Object.assign(root, {
          text: 'This message was deleted.',
          kind: 'event',
          files: undefined,
          card: undefined,
          request: undefined,
          reactions: undefined
        });
    } else s.byChannel[channelId] = list.filter((m) => m.id !== id);
  });
  editWs(channel.ws, (w) => {
    w.saved = w.saved.filter(({ messageId }) => messageId !== id);
    w.channels[channelId].pins = w.channels[channelId].pins.filter((pin) => pin !== id);
  });
}

export function togglePin(channelId: Id, id: Id): void {
  const pinned = channelOf(channelId)?.pins.includes(id);
  editChannel(channelId, (c) => {
    c.pins = pinned ? c.pins.filter((p) => p !== id) : [...c.pins, id];
  });
}

export function toggleSaved(channelId: Id, id: Id, due?: Ms): void {
  const channel = channelOf(channelId);
  if (!channel) return;
  const known = wsOf(channel.ws)?.saved.find((s) => s.messageId === id);
  editWs(channel.ws, (w) => {
    if (known && due === undefined) w.saved = w.saved.filter((s) => s.messageId !== id);
    else if (known)
      Object.assign(
        w.saved.find((s) => s.messageId === id)!,
        { due, reminded: false, done: false }
      );
    else w.saved.unshift({ messageId: id, channelId, at: clock.now(), ...(due && { due }) });
  });
}

/** Everything the player has not seen above this message is new again. */
export function markUnread(channelId: Id, id: Id): void {
  const message = messageOf(channelId, id);
  const channel = channelOf(channelId);
  if (message && channel) editWs(channel.ws, (w) => void (w.read[channelId] = message.at - 1));
}

export function showTyping(channelId: Id, by: UserId, forMs: Ms): void {
  live.set((s) => void ((s.typing[channelId] ??= {})[by] = clock.now() + forMs));
}
