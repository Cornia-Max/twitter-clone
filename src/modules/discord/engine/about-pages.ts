import { isAbout, tellTalk } from '@/world/buzz';
import { userOf } from './people';
import { channelOf, messages, myId, serverOf } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** Lines about a page in the servers the player is in, and in their own conversations. */
export const startPageTalk = (): Unsubscribe =>
  tellTalk('discord', (subject) =>
    Object.entries(messages.get().byChannel).flatMap(([channelId, list]) => {
      const channel = channelOf(channelId);
      if (!channel) return [];
      const server = serverOf(channel.serverId);
      return list
        .slice(-150)
        .filter(
          ({ kind, authorId, text, at }) =>
            kind === 'text' && authorId !== myId() && isAbout(text, at, subject)
        )
        .map(({ id, authorId, text, at }) => ({
          id,
          brand: 'discord',
          where: server ? `Discord, ${server.name} #${channel.name}` : 'Discord, direct message',
          who: userOf(authorId).name,
          text: text.replace(/<[@#&:!]+[^>]*>/g, '').trim(),
          at,
          open: { app: 'discord', path: `/channels/${server?.id ?? '@me'}/${channelId}` }
        }));
    })
  );
