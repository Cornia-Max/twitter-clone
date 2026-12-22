import { getActor } from '@/world/actors';
import { openRoom, parcel } from '@/world/hands';
import { receive, threadOf, transcriptOf } from './threads';
import type { Unsubscribe } from '@/contracts/common';
import type { Room } from '@/contracts/hands';

/* Messages on LinkedIn as a place where people come back with what they did. */

const UPLOADS = 'linkedin_uploads';

const room: Room = {
  app: 'linkedin',
  where: () => 'messages on LinkedIn, just the two of them, under their real name and next to their job',
  refuses: ({ sizeBytes }) => (sizeBytes > 20 * 1024 * 1024 ? 'files there can have 20 MB at most' : null),
  say: async ({ actorId, text, files, at }) => {
    if (!getActor(actorId) || getActor(actorId)?.relation.blockedPlayer) return false;
    const sent = await Promise.all(files.map((file) => parcel(file, UPLOADS)));
    receive(
      actorId,
      text,
      at,
      sent.map(({ name = 'file', url, sizeBytes }) => ({ name, url, sizeBytes }))
    );
    return true;
  },
  heard: ({ actorId, after }) => transcriptOf(actorId).filter(({ at }) => at > after),
  files: ({ actorId, after }) =>
    (threadOf(actorId)?.messages ?? [])
      .filter(({ from, at }) => from === 'player' && at > after)
      .flatMap(({ files = [] }) => files.map(({ name, url }) => ({ name, url })))
};

export const startRooms = (): Unsubscribe[] => [openRoom(room)];
