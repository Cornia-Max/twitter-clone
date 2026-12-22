import { isAbout, tellTalk } from '@/world/buzz';
import { plain } from './markup';
import { nameOf } from './notify';
import { userOf } from './people';
import { messagesIn, open, pathOf, slack } from './state';
import { ME } from './types';
import type { Unsubscribe } from '@/contracts/common';

/** What colleagues say about a page, in the channels the player can read. */
export const startPageTalk = (): Unsubscribe =>
  tellTalk('slack', (subject) =>
    Object.values(slack.get().byId)
      .filter(({ id }) => open(id))
      .flatMap((ws) =>
        Object.values(ws.channels)
          .filter(({ joined, private: closed }) => joined || !closed)
          .flatMap((channel) =>
            messagesIn(channel.id)
              .slice(-120)
              .filter(
                ({ by, kind, onlyMe, text, card, at }) =>
                  by !== ME &&
                  !by.startsWith('app:') &&
                  kind === 'text' &&
                  !onlyMe &&
                  isAbout(`${text} ${card?.title ?? ''}`, at, subject)
              )
              .map(({ id, by, text, card, at, thread }) => ({
                id,
                brand: 'slack',
                where: `Slack, ${channel.kind === 'channel' ? '#' : ''}${nameOf(ws, channel)}`,
                who: userOf(ws, by).name,
                text: plain(text, ws) || card?.title || '',
                at,
                open: { app: 'slack', path: `${pathOf(channel, thread)}${thread ? '' : `?m=${id}`}` }
              }))
          )
      )
  );
