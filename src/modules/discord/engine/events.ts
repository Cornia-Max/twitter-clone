import type { Message, UserId } from './types';
import type { Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Any new message, from anyone. */
    'discord.message': Message;
    /** The player looked at a channel. */
    'discord.opened': { channelId: Id };
    /** The player did something to someone: they remember. */
    'discord.moderated': { serverId: Id; userId: UserId; action: string; reason?: string };
  }
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'discord.deliver': { channelId: Id };
    'discord.talk': {
      channelId: Id;
      cause?: string;
      about?: UserId[];
      ambient?: boolean;
      since?: Ms;
      attempts?: number;
    };
    'discord.dm': { channelId: Id; attempts?: number };
    'discord.friend': { accountId: UserId; userId: UserId };
    'discord.call': { channelId: Id };
    'discord.review': { serverId: Id };
    /** A look at what is brewing in a community of the player. */
    'discord.afoot': { serverId: Id };
    'discord.onboard': { employeeId: Id };
    'discord.lapse': { subscriptionId: Id };
    'discord.poll': { channelId: Id; messageId: Id };
  }
}
export {};
