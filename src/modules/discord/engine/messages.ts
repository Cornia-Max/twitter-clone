import { bus } from '@/kernel/bus';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { embedsFor } from './embeds';
import { linksIn } from './markdown';
import { maybeNotify } from './notify';
import { userOf } from './people';
import { permissionsIn } from './permissions';
import {
  account,
  channelOf,
  live,
  me,
  messageOf,
  messages,
  messagesIn,
  myId,
  serverOf,
  setChannel,
  setMe
} from './state';
import type { Channel, Message, MessageKind, Poll, Server, UserId } from './types';
import type { Id, MediaItem, Ms } from '@/contracts/common';

export const lengthLimit = (): number => (me().nitro.tier === 'nitro' ? 4000 : 2000);
/** Upload limit per file: free, Nitro Basic, Nitro. Boosted servers lift it for everyone. */
export function uploadLimit(server?: Pick<Server, 'boosts' | 'extraBoosts'>): number {
  const own = { none: 10, basic: 50, nitro: 500 }[me().nitro.tier];
  const boosts = server ? server.boosts.length + (server.extraBoosts ?? 0) : 0;
  return Math.max(own, boosts >= 14 ? 100 : boosts >= 7 ? 50 : 10) * 1024 * 1024;
}

const update = (channelId: Id, id: Id, recipe: (draft: Message) => void): void =>
  messages.set((s) => {
    const target = s.byChannel[channelId]?.find((message) => message.id === id);
    if (target) recipe(target);
  });

/** Puts messages where they belong in time; most of the time that is the end. */
export function insertMessages(channelId: Id, added: Message[]): void {
  if (!added.length) return;
  messages.set((s) => {
    const list = (s.byChannel[channelId] ??= []);
    const inOrder = !list.length || added.every(({ at }) => at >= list[list.length - 1].at);
    list.push(
      ...added.map((message) =>
        // Invented staff of a real organisation speak for it.
        message.provenance === 'fictional' && userOf(message.authorId).provenance === 'simulated'
          ? { ...message, provenance: 'simulated' as const }
          : message
      )
    );
    if (!inOrder) list.sort((a, b) => a.at - b.at);
  });
}

/** A message arrives, from anyone: stored, counted, announced. */
export function receive(
  input: Omit<Message, 'id' | 'at'> & { id?: Id; at?: Ms },
  options: { silent?: boolean } = {}
): Message {
  const message: Message = { ...input, id: input.id ?? newId('msg'), at: input.at ?? clock.now() };
  insertMessages(message.channelId, [message]);
  const channel = channelOf(message.channelId);
  if (channel?.closed || channel?.archived)
    setChannel(channel.id, (c) => {
      delete c.closed;
      delete c.archived;
    });
  live.set((s) => {
    const writing = s.typing[message.channelId];
    if (writing) s.typing[message.channelId] = writing.filter(({ userId }) => userId !== message.authorId);
  });
  if (message.authorId === myId() || (live.get().openId === message.channelId && !document.hidden))
    markRead(message.channelId, message.at);
  if (!options.silent) {
    maybeNotify(message);
    bus.emit('discord.message', message);
  }
  return message;
}

export function systemLine(channelId: Id, kind: MessageKind, authorId: UserId, text = '', at?: Ms): Message {
  return receive({ channelId, kind, authorId, text, at, provenance: 'system' }, { silent: true });
}

/** Only the player sees these: errors and answers of the system. */
export const clyde = (channelId: Id, text: string): Message =>
  receive(
    { channelId, kind: 'clyde', authorId: 'app:clyde', text, ephemeral: true, provenance: 'system' },
    { silent: true }
  );

export function markRead(channelId: Id, at: Ms = clock.now()): void {
  if ((me().read[channelId] ?? 0) < at) setMe((m) => void (m.read[channelId] = at));
}
/** 'Mark unread': everything from this message on is new again. */
export const markUnread = (message: Pick<Message, 'channelId' | 'at'>): void =>
  setMe((m) => void (m.read[message.channelId] = message.at - 1));

/* ------------------------------------------------- the player writes ---------------------------------------------- */

export type SendProblem =
  | { kind: 'permission' | 'too_long' | 'empty' | 'timeout' }
  | { kind: 'slowmode'; leftMs: Ms }
  | { kind: 'blocked_word'; word: string };

export function slowmodeLeft(channel: Channel, now: Ms = clock.now()): Ms {
  if (!channel.slowmodeSec) return 0;
  const server = serverOf(channel.serverId);
  if (server) {
    const mine = permissionsIn(server, myId(), channel, now);
    if (mine.has('manage_messages') || mine.has('manage_channels')) return 0;
  }
  const last = messagesIn(channel.id).findLast(
    ({ authorId, kind }) => authorId === myId() && kind === 'text'
  );
  return last ? Math.max(0, last.at + channel.slowmodeSec * SECOND - now) : 0;
}

export interface Draft {
  text: string;
  attachments?: MediaItem[];
  replyToId?: Id;
  pingReply?: boolean;
  poll?: Poll;
}

export function whyNotSend(channel: Channel, draft: Draft): SendProblem | null {
  const server = serverOf(channel.serverId);
  const text = draft.text.trim();
  if (!text && !draft.attachments?.length && !draft.poll) return { kind: 'empty' };
  if (text.length > lengthLimit()) return { kind: 'too_long' };
  if (!server) return null;
  const now = clock.now();
  if ((server.members[myId()]?.timeoutUntil ?? 0) > now) return { kind: 'timeout' };
  const home = channel.kind === 'thread' ? channelOf(channel.parentId) : channel;
  const mine = permissionsIn(server, myId(), home, now);
  if (!mine.has(channel.kind === 'thread' ? 'send_threads' : 'send')) return { kind: 'permission' };
  if (draft.attachments?.length && !mine.has('attach')) return { kind: 'permission' };
  const leftMs = slowmodeLeft(channel, now);
  if (leftMs) return { kind: 'slowmode', leftMs };
  const word = !mine.has('manage_messages') && blockedWordIn(server, text);
  return word ? { kind: 'blocked_word', word } : null;
}

const plain = (text: string): string =>
  ` ${text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .join(' ')} `;
const blockedWordIn = (server: Server, text: string): string | undefined =>
  server.blockedWords.find((blocked) => plain(text).includes(plain(blocked)));

/** AutoMod: what somebody else wrote never appears when it contains a blocked word, unless they are above that. */
export function isBlocked({ channelId, authorId, text }: Message): boolean {
  const server = serverOf(channelOf(channelId)?.serverId);
  return (
    !!server?.blockedWords.length &&
    !!blockedWordIn(server, text) &&
    !permissionsIn(server, authorId).has('manage_messages')
  );
}

/** Sends as the player. Null (with nothing sent) when it is not allowed; ask `whyNotSend` first for the reason. */
export function send(channelId: Id, draft: Draft): Message | null {
  const channel = channelOf(channelId);
  if (!channel || !account() || whyNotSend(channel, draft)) return null;
  const message = receive({
    channelId,
    authorId: myId(),
    kind: 'text',
    text: draft.text.trim(),
    replyToId: draft.replyToId,
    pingReply: draft.replyToId ? (draft.pingReply ?? true) : undefined,
    attachments: draft.attachments?.length ? draft.attachments : undefined,
    poll: draft.poll,
    provenance: 'player'
  });
  if (draft.poll)
    schedule(
      'discord.poll',
      { channelId, messageId: message.id },
      { at: draft.poll.endsAt, key: `poll:${message.id}` }
    );
  void addEmbeds(message);
  return message;
}

/** Link previews come a moment after the message, like everywhere. */
export async function addEmbeds(message: Message): Promise<void> {
  if (!linksIn(message.text).length) return;
  const embeds = await embedsFor(message.text);
  if (embeds.length)
    update(message.channelId, message.id, (m) => void (m.embeds = [...(m.embeds ?? []), ...embeds]));
}

export function editMessage(channelId: Id, id: Id, text: string): void {
  const message = messageOf(channelId, id);
  if (!message || message.authorId !== myId() || !text.trim() || message.text === text.trim()) return;
  update(channelId, id, (m) => {
    m.text = text.trim().slice(0, lengthLimit());
    m.editedAt = clock.now();
    m.embeds = undefined;
  });
  const changed = messageOf(channelId, id);
  if (changed) void addEmbeds(changed);
}

export const removeEmbeds = (channelId: Id, id: Id): void =>
  update(channelId, id, (m) => void delete m.embeds);

export function deleteMessage(channelId: Id, id: Id): void {
  messages.set((s) => {
    s.byChannel[channelId] = (s.byChannel[channelId] ?? []).filter((message) => message.id !== id);
  });
}

export function toggleReaction(
  channelId: Id,
  id: Id,
  emoji: string,
  byId: UserId = myId(),
  only?: 'add' | 'remove'
): void {
  update(channelId, id, (m) => {
    const list = (m.reactions ??= []);
    const reaction = list.find((r) => r.emoji === emoji);
    if (reaction?.by.includes(byId)) {
      if (only === 'add') return;
      reaction.by = reaction.by.filter((user) => user !== byId);
      if (!reaction.by.length) m.reactions = list.filter((r) => r !== reaction);
    } else if (only !== 'remove') {
      if (reaction) reaction.by.push(byId);
      // Twenty different emoji per message, then only existing ones.
      else if (list.length < 20) list.push({ emoji, by: [byId] });
    }
  });
}

export function togglePin(channelId: Id, id: Id, byId: UserId = myId()): 'pinned' | 'unpinned' | 'full' {
  const message = messageOf(channelId, id);
  if (!message) return 'full';
  if (message.pinnedAt) {
    update(channelId, id, (m) => void delete m.pinnedAt);
    return 'unpinned';
  }
  if (messagesIn(channelId).filter(({ pinnedAt }) => pinnedAt).length >= 250) return 'full';
  update(channelId, id, (m) => void (m.pinnedAt = clock.now()));
  systemLine(channelId, 'pin', byId, id);
  return 'pinned';
}
export const pinsIn = (channelId: Id): Message[] =>
  messagesIn(channelId)
    .filter(({ pinnedAt }) => pinnedAt)
    .sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0));

export function vote(channelId: Id, id: Id, choices: number[], byId: UserId = myId()): void {
  update(channelId, id, (m) => {
    if (!m.poll || m.poll.endsAt <= clock.now()) return;
    const wanted = m.poll.multiple ? choices : choices.slice(0, 1);
    m.poll.options.forEach((option, i) => {
      option.votes = option.votes.filter((user) => user !== byId);
      if (wanted.includes(i)) option.votes.push(byId);
    });
  });
}
export function endPoll(channelId: Id, id: Id): void {
  update(channelId, id, (m) => {
    if (m.poll) m.poll.endsAt = Math.min(m.poll.endsAt, clock.now());
  });
}

/** When a poll closes its result is posted, as Discord does. */
onTask('discord.poll', ({ channelId, messageId }, task) => {
  const poll = messageOf(channelId, messageId)?.poll;
  if (!poll) return;
  const total = poll.options.reduce((sum, { votes }) => sum + votes.length, 0);
  const best = Math.max(...poll.options.map(({ votes }) => votes.length));
  const winners = poll.options.filter(({ votes }) => votes.length === best);
  receive({
    channelId,
    kind: 'app',
    authorId: 'app:clyde',
    at: task.at,
    text: '',
    replyToId: messageId,
    app: { id: 'app:clyde' },
    embeds: [
      {
        title: total && winners.length === 1 ? winners[0].text : total ? 'The results were tied' : 'No votes',
        description: total
          ? `${Math.round((best / total) * 100)}% of ${total} ${total === 1 ? 'vote' : 'votes'}`
          : undefined,
        footer: poll.question,
        provenance: 'system'
      }
    ],
    provenance: 'system'
  });
});

/** Someone is about to answer, before it is known what they will say. */
export function showTyping(channelId: Id, userId: UserId, forMs: Ms = 20 * SECOND): void {
  const until = clock.now() + Math.min(forMs, 2 * MINUTE);
  live.set((s) => {
    s.typing[channelId] = [
      ...(s.typing[channelId] ?? []).filter((t) => t.userId !== userId && t.until > clock.now()),
      { userId, until }
    ];
  });
}
