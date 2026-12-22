import { clock } from '@/kernel/clock';
import { channelsOf } from '../engine/servers';
import { setMe } from '../engine/state';
import type { NotifySettings } from '../engine/types';
import type { Id, Ms } from '@/contracts/common';

export const FOREVER = Number.MAX_SAFE_INTEGER;

export const markServerRead = (serverId: Id): void =>
  setMe((m) => {
    for (const { id } of channelsOf(serverId)) m.read[id] = clock.now();
  });
/** `forMs` of true mutes until it is turned back on. */
export const muteServer = (serverId: Id, on: boolean | Ms): void =>
  setServerNotify(serverId, {
    mutedUntil: on === false ? undefined : on === true ? FOREVER : clock.now() + on
  });

export const setServerNotify = (serverId: Id, patch: Partial<NotifySettings>): void =>
  setMe((m) => void (m.notify[serverId] = { ...m.notify[serverId], ...patch }));

export const setChannelNotify = (
  serverId: Id,
  channelId: Id,
  patch: NonNullable<NotifySettings['channels']>[Id]
): void =>
  setMe((m) => {
    const settings = m.notify[serverId] ?? {};
    m.notify[serverId] = {
      ...settings,
      channels: { ...settings.channels, [channelId]: { ...settings.channels?.[channelId], ...patch } }
    };
  });
