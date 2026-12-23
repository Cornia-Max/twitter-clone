import { keepAfoot, startAfoot } from './afoot';
import './events';
import { startPageTalk } from './about-pages';
import { startHelping } from './helper';
import { bus } from '@/kernel/bus';
import { HOUR, MINUTE } from '@/kernel/clock';
import { contributeBrief } from '@/world/brief';
import { refreshPublic } from './catalogue';
import { startPlaces } from './place';
import { settleSources, startCommunity } from './community';
import { bringEveryoneIn, startCompany } from './company';
import { startDms } from './dm';
import { communityServers } from './facts';
import { startGrants } from './grants';
import { startHandsRoom } from './hands';
import { startFanRoom } from './fans';
import { startGatherings } from './gatherings';
import { startHouse } from './house';
import { memberCount } from './servers';
import { account, live, lockedOut, SERVICE, talk } from './state';
import { chatter, startTalk } from './talk';
import { leaveVoice, startVoice } from './voice';
import { startNitro } from './nitro';
import type { Ms, Unsubscribe } from '@/contracts/common';

/** One line about the player's community, for everybody else in the world. */
function brief(): string {
  const [server] = communityServers().sort((a, b) => memberCount(b) - memberCount(a));
  const members = server ? memberCount(server) : 0;
  return members > 5 ? `The player runs the Discord community "${server.name}" with ${members} members.` : '';
}

export function startDiscord(): Unsubscribe[] {
  contributeBrief('discord', brief);
  refreshPublic();
  // Seen once the world is up: hires from before the player had an account.
  bringEveryoneIn();
  return [
    startPageTalk(),
    startHelping(),
    ...startTalk(),
    ...startDms(),
    ...startCompany(),
    ...startCommunity(),
    ...startAfoot(),
    ...startNitro(),
    ...startPlaces(),
    ...startVoice(),
    ...startGrants(),
    ...startHandsRoom(),
    ...startHouse(),
    ...startGatherings(),
    startFanRoom(),
    bus.on('account.restricted', ({ service }) => {
      if (service === SERVICE && lockedOut()) leaveVoice();
    }),
    bus.on('discord.opened', ({ channelId }) => live.set((s) => void (s.openId = channelId)))
  ];
}

export function tick(now: Ms): void {
  if (!lockedOut()) chatter(now);
  const { settledAt } = talk.get();
  if (now - settledAt < 4 * MINUTE) return;
  keepAfoot();
  if (account()) bringEveryoneIn();
  talk.set((s) => {
    s.settledAt = now;
    // Channels nobody looked at for a month need no clock.
    for (const [id, at] of Object.entries(s.visitedAt))
      if (now - at > 30 * 24 * HOUR) {
        delete s.visitedAt[id];
        delete s.nextAt[id];
      }
  });
  settleSources(now);
  refreshPublic(now);
}

/** The world was closed for a while: count who joined, but nobody talks about yesterday as if it were now. */
export function catchUp(_from: Ms, to: Ms): void {
  talk.set((s) => void (s.settledAt = to));
  settleSources(to);
  refreshPublic(to);
}
