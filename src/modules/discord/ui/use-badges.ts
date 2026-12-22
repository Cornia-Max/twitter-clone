import { useMemo } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { relationTo } from '../engine/dms';
import { canSee } from '../engine/servers';
import { guilds, messages, useMe, useMyId } from '../engine/state';
import { badgeOf, isMuted, levelFor } from '../engine/unread';
import type { ChannelBadge } from '../engine/unread';
import type { Id } from '@/contracts/common';

export interface Badges {
  channel: Record<Id, ChannelBadge & { muted: boolean }>;
  server: Record<Id, ChannelBadge & { muted: boolean }>;
  /** Unread direct messages per conversation. */
  dms: Record<Id, number>;
  total: number;
}

/** What is unread everywhere, worked out in one pass. */
export function useBadges(): Badges {
  const id = useMyId();
  const mine = useMe();
  const { servers, channels } = guilds.use((s) => s);
  const byChannel = messages.use((s) => ({ all: s.byChannel })).all;
  const now = useNow(MINUTE);
  return useMemo(() => {
    const out: Badges = { channel: {}, server: {}, dms: {}, total: 0 };
    for (const channel of Object.values(channels)) {
      const list = byChannel[channel.id];
      if (!list?.length) continue;
      const direct = channel.kind === 'dm' || channel.kind === 'group';
      if (direct) {
        if (channel.accountId !== id || channel.closed) continue;
        const settings = mine.notify['@me'];
        const muted = isMuted(settings, channel.id, now);
        const badge = badgeOf(list, mine.read[channel.id] ?? 0, { id, roleIds: [] }, { everyMessage: true });
        out.channel[channel.id] = { ...badge, muted };
        const other = channel.memberIds?.find((member) => member !== id);
        if (
          badge.mentions &&
          !muted &&
          !(channel.kind === 'dm' && other && relationTo(other) === 'blocked')
        ) {
          out.dms[channel.id] = badge.mentions;
          out.total += badge.mentions;
        }
        continue;
      }
      const server = servers[channel.serverId ?? ''];
      if (!server || !mine.servers.includes(server.id) || !canSee(server, channel, id)) continue;
      const settings = mine.notify[server.id];
      const muted = isMuted(settings, channel.id, now) || isMuted(settings, channel.parentId, now);
      const badge = badgeOf(
        list,
        mine.read[channel.id] ?? server.members[id]?.joinedAt ?? 0,
        { id, roleIds: server.members[id]?.roleIds ?? [] },
        settings
      );
      const quiet = levelFor(settings, [channel.id, channel.parentId], server.notifyDefault) === 'nothing';
      out.channel[channel.id] = { ...badge, mentions: quiet ? 0 : badge.mentions, muted };
      const sum = (out.server[server.id] ??= {
        unread: false,
        mentions: 0,
        muted: isMuted(settings, undefined, now)
      });
      if (badge.unread && !muted) sum.unread = true;
      if (!quiet) {
        sum.mentions += badge.mentions;
        out.total += badge.mentions;
      }
    }
    return out;
  }, [byChannel, channels, servers, mine, id, now]);
}
