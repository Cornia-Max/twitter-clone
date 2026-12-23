import { bus } from '@/kernel/bus';
import { getActor } from '@/world/actors';
import { helpIn } from '@/world/helper';
import { inWords } from '@/world/pictures';
import { oneLine } from '@/brain/quote';
import { dmName } from './dms';
import { plainText } from './markdown';
import { lengthLimit, send, whyNotSend } from './messages';
import { nameIn } from './people';
import { channelOf, messages, messagesIn, myId, serverOf } from './state';
import type { Unsubscribe } from '@/contracts/common';

const WHY: Record<string, string> = {
  too_long: 'That is too long for Discord.',
  timeout: 'You are timed out on this server.',
  permission: 'You may not write in this channel.',
  slowmode: 'Slow mode is on. Wait a moment.',
  blocked_word: 'A word in it is blocked on this server.'
};

/** Discord for the player's assistant. `ref` is a channel, a thread or a direct message. */
export const startHelping = (): Unsubscribe =>
  helpIn('discord', {
    read: (ref) => {
      const channel = channelOf(ref);
      if (!channel) return undefined;
      const server = serverOf(channel.serverId);
      const all = messagesIn(ref)
        .filter(({ kind, text, attachments }) => kind === 'text' && (text.trim() || attachments?.length))
        .slice(-30);
      const newest = all.findLast(({ authorId }) => authorId !== myId());
      const names = {
        user: (id: string) => nameIn(server, id),
        role: (id: string) => server?.roles.find((role) => role.id === id)?.name ?? 'role',
        channel: (id: string) => channelOf(id)?.name ?? 'channel'
      };
      return {
        app: 'discord',
        ref,
        with: newest ? nameIn(server, newest.authorId) : server ? `#${channel.name}` : dmName(channel),
        actorId: newest && getActor(newest.authorId)?.id,
        subject: server ? `#${channel.name}` : undefined,
        lines: all.map((m) => ({
          mine: m.authorId === myId(),
          name: nameIn(server, m.authorId),
          text: inWords(plainText(m.text, names), m.attachments),
          at: m.at
        })),
        stamp: all.at(-1)?.id ?? 'new',
        place:
          'A chat message on Discord: one or two short sentences, casual, no greeting, no name at the end.',
        maxLength: lengthLimit(),
        open: !!server,
        facts:
          server &&
          `Server ${server.name}${channel.topic ? `, channel topic: ${oneLine(channel.topic)}` : ''}.`
      };
    },
    send: (ref, text) => {
      const channel = channelOf(ref);
      if (!channel) return 'This channel is gone.';
      const problem = whyNotSend(channel, { text });
      if (problem) return WHY[problem.kind] ?? 'It could not be sent.';
      return send(ref, { text }) ? undefined : 'It could not be sent.';
    },
    // In a server people talk to each other. Whoever writes directly wants an answer.
    waiting: (since) =>
      Object.entries(messages.get().byChannel)
        .flatMap(([id, all]) => {
          const last = all.at(-1);
          const direct = channelOf(id) && !channelOf(id)!.serverId;
          return direct && last && last.at >= since && last.kind === 'text' && last.authorId !== myId()
            ? [{ id, at: last.at }]
            : [];
        })
        .sort((a, b) => b.at - a.at)
        .slice(0, 6)
        .map(({ id }) => id),
    path: (ref) => `/channels/${channelOf(ref)?.serverId ?? '@me'}/${ref}`,
    hears: (ref) => !!channelOf(ref) && !channelOf(ref)!.serverId,
    listen: (arrived) =>
      bus.on('discord.message', (m) => {
        const channel = channelOf(m.channelId);
        if (channel && !channel.serverId && m.kind === 'text' && m.authorId !== myId()) arrived(m.channelId);
      })
  });
