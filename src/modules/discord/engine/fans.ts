import { bus } from '@/kernel/bus';
import { getActor } from '@/world/actors';
import { addFanPlace } from '@/world/fans';
import { serverOfHouse } from './house';
import { receive } from './messages';
import { addMember, channelsOf } from './servers';
import { account, channelOf, messageOf, myId } from './state';
import { talkSoon } from './talk';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Channel, Server } from './types';

/* The server of a name as a place where the people who love it speak up by themselves. */

/** Where people show what they made or just talk, never the rooms where only the company writes. */
const ROOMS = [
  /show|project|creation|built|made/i,
  /general|chat|lounge|community/i,
  /help|question|beginner/i
];

function roomIn(server: Server): Channel | undefined {
  const open = channelsOf(server.id).filter(({ kind, archived }) => kind === 'text' && !archived);
  return ROOMS.map((wanted) => open.find(({ name }) => wanted.test(name))).find((one) => !!one);
}

/** Only where the player is: what is said in a server nobody here has opened is said to nobody. */
function serverFor(nameId: Id): Server | undefined {
  const actor = getActor(nameId);
  const server = actor && account() ? serverOfHouse(actor) : undefined;
  return server?.members[myId()] ? server : undefined;
}

export const startFanRoom = (): Unsubscribe =>
  addFanPlace({
    id: 'discord',
    name: 'Discord',
    what: (nameId) => {
      const server = serverFor(nameId);
      const room = server && roomIn(server);
      return room
        ? `the channel #${room.name} of the Discord server "${server.name}", among regulars: one to three short lines as people chat, showing something, telling something, or a tip for whoever is new`
        : '';
    },
    say: (nameId, { actor, text, at }) => {
      const server = serverFor(nameId);
      const room = server && roomIn(server);
      if (!room) return false;
      addMember(server.id, actor.id, { quiet: true });
      const said = receive({
        ...{ channelId: room.id, authorId: actor.id, at, kind: 'text', text: text.slice(0, 1900) },
        provenance: 'fictional'
      });
      talkSoon(room.id, {
        cause: `${actor.name} has just written: "${text.slice(0, 200)}"`,
        about: [actor.id]
      });
      return !!said;
    },
    watch: (answered) =>
      bus.on('discord.message', (message) => {
        if (message.authorId !== myId() || message.kind !== 'text') return;
        const channel = channelOf(message.channelId);
        const other =
          channel?.kind === 'dm'
            ? channel.memberIds?.find((id) => id !== myId())
            : message.replyToId
              ? messageOf(message.channelId, message.replyToId)?.authorId
              : /<@([^>&]+)>/.exec(message.text)?.[1];
        answered(other, message.text, 'discord');
      })
  });
