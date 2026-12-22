import { MINUTE } from '@/kernel/clock';
import type { Channel, Server, UserId } from './types';
import type { Id, Ms } from '@/contracts/common';

/** Name and explanation as the role editor words them. */
export const PERMISSIONS = {
  administrator: [
    'advanced',
    'Administrator',
    'Members with this permission will have every permission and will also bypass all channel specific permissions or restrictions. This is a dangerous permission to grant.'
  ],
  view: [
    'general',
    'View Channels',
    'Allows members to view channels by default (excluding private channels).'
  ],
  manage_channels: ['general', 'Manage Channels', 'Allows members to create, edit, or delete channels.'],
  manage_roles: [
    'general',
    'Manage Roles',
    'Allows members to create new roles and edit or delete roles lower than their highest role. Also allows members to change permissions of individual channels that they have access to.'
  ],
  manage_emoji: [
    'general',
    'Create Expressions',
    'Allows members to add custom emoji, stickers, and sounds in this server.'
  ],
  view_audit: [
    'general',
    'View Audit Log',
    'Allows members to view a record of who made which changes in this server.'
  ],
  manage_server: [
    'general',
    'Manage Server',
    "Allow members to change this server's name, switch regions, view all invites, add apps to this server and create and update AutoMod rules."
  ],
  create_invite: ['membership', 'Create Invite', 'Allows members to invite new people to this server.'],
  change_nick: [
    'membership',
    'Change Nickname',
    'Allows members to change their own nickname, a custom name for just this server.'
  ],
  manage_nicks: [
    'membership',
    'Manage Nicknames',
    'Allows members to change the nicknames of other members.'
  ],
  kick: [
    'membership',
    'Kick, Approve, and Reject Members',
    'Kick will remove other members from this server. Kicked members will be able to rejoin if they have another invite.'
  ],
  ban: ['membership', 'Ban Members', 'Allows members to permanently ban other members from this server.'],
  timeout: [
    'membership',
    'Timeout Members',
    'When you put a user in timeout they will not be able to send messages in chat, reply within threads, react to messages, or speak in voice or Stage channels.'
  ],
  send: [
    'text',
    'Send Messages and Create Posts',
    'Allow members to send messages in text channels and create posts in forum channels.'
  ],
  send_threads: [
    'text',
    'Send Messages in Threads and Posts',
    'Allows members to send messages in threads and under posts.'
  ],
  create_threads: [
    'text',
    'Create Public Threads',
    'Allow members to create threads that everyone in a channel can view.'
  ],
  embed: [
    'text',
    'Embed Links',
    'Allows links that members share to show embedded content in text channels.'
  ],
  attach: ['text', 'Attach Files', 'Allows members to upload files or media in text channels.'],
  react: [
    'text',
    'Add Reactions',
    'Allows members to add new emoji reactions to a message. If this permission is disabled, members can still react using any existing reactions on a message.'
  ],
  mention_everyone: [
    'text',
    'Mention @everyone, @here, and All Roles',
    'Allows members to use @everyone (everyone in the server) or @here (only online members in that channel). They can also @mention all roles, even if the role’s “Allow anyone to mention this role” permission is disabled.'
  ],
  manage_messages: [
    'text',
    'Manage Messages',
    'Allows members to delete or remove embeds from messages by other members.'
  ],
  pin: ['text', 'Pin Messages', 'Allows members to pin or unpin any message.'],
  history: [
    'text',
    'Read Message History',
    'Allows members to read previous messages sent in channels. If this permission is disabled, members only see messages sent when they are online.'
  ],
  polls: ['text', 'Create Polls', 'Allows members to create polls.'],
  use_apps: [
    'apps',
    'Use Application Commands',
    'Allows members to use commands from applications, including slash commands and context menu commands.'
  ],
  connect: ['voice', 'Connect', 'Allows members to join voice channels and hear others.'],
  speak: ['voice', 'Speak', 'Allows members to talk in voice channels.'],
  mute_members: [
    'voice',
    'Mute Members',
    'Allows members to mute other members in voice channels for everyone.'
  ],
  move_members: [
    'voice',
    'Move Members',
    'Allows members to disconnect or move other members between voice channels.'
  ]
} as const satisfies Record<string, readonly [string, string, string]>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS: { id: string; title: string }[] = [
  { id: 'general', title: 'General Server Permissions' },
  { id: 'membership', title: 'Membership Permissions' },
  { id: 'text', title: 'Text Channel Permissions' },
  { id: 'voice', title: 'Voice Channel Permissions' },
  { id: 'apps', title: 'Apps Permissions' },
  { id: 'advanced', title: 'Advanced Permissions' }
];

/** What @everyone gets on a new server. */
export const DEFAULT_PERMISSIONS: Permission[] = [
  'view',
  'create_invite',
  'change_nick',
  'send',
  'send_threads',
  'create_threads',
  'embed',
  'attach',
  'react',
  'history',
  'polls',
  'use_apps',
  'connect',
  'speak'
];
export const MODERATOR_PERMISSIONS: Permission[] = [
  ...DEFAULT_PERMISSIONS,
  'view_audit',
  'manage_nicks',
  'kick',
  'ban',
  'timeout',
  'manage_messages',
  'pin',
  'mute_members',
  'move_members'
];

/** What is left to somebody in time out, or before they are let in fully. */
const ONLY_READING: Permission[] = ['view', 'history'];

/**
 * Discord's algorithm: the owner and administrators can do everything; otherwise roles add up, then the channel's
 * overwrites apply for @everyone, for the member's roles together (allow beats deny), and for the member. A channel
 * without overwrites of its own follows its category, a thread follows its channel.
 */
export function permissionsIn(
  server: Pick<Server, 'id' | 'ownerId' | 'roles' | 'members' | 'verification'>,
  userId: UserId,
  channel?: Pick<Channel, 'overwrites'>,
  now: Ms = 0
): Set<Permission> {
  const member = server.members[userId];
  if (server.ownerId === userId) return new Set(ALL_PERMISSIONS);
  const held = new Set<Id>([server.id, ...(member?.roleIds ?? [])]);
  const granted = new Set(server.roles.filter(({ id }) => held.has(id)).flatMap((r) => r.permissions));
  if (granted.has('administrator')) return new Set(ALL_PERMISSIONS);

  const apply = (deny: Permission[], allow: Permission[]): void => {
    for (const permission of deny) granted.delete(permission);
    for (const permission of allow) granted.add(permission);
  };
  const overwrites = channel?.overwrites ?? [];
  const everyone = overwrites.find(({ id }) => id === server.id);
  if (everyone) apply(everyone.deny, everyone.allow);
  const roles = overwrites.filter(({ id }) => id !== server.id && held.has(id));
  apply(
    roles.flatMap(({ deny }) => deny),
    roles.flatMap(({ allow }) => allow)
  );
  const own = overwrites.find(({ id }) => id === userId);
  if (own) apply(own.deny, own.allow);

  // Without seeing a channel nothing in it is possible.
  if (channel && !granted.has('view')) return new Set();
  const justCame =
    server.verification === 'high' &&
    member &&
    !member.roleIds.length &&
    now >= member.joinedAt &&
    now - member.joinedAt < 10 * MINUTE;
  if (justCame || (member?.timeoutUntil && member.timeoutUntil > now))
    return new Set(ONLY_READING.filter((permission) => granted.has(permission)));
  return granted;
}

/** Higher is more powerful; the owner stands above every role. */
export function rankOf(server: Pick<Server, 'ownerId' | 'roles' | 'members'>, userId: UserId): number {
  if (server.ownerId === userId) return Number.MAX_SAFE_INTEGER;
  const held = server.members[userId]?.roleIds ?? [];
  const at = server.roles.findIndex(({ id }) => held.includes(id));
  return at < 0 ? 0 : server.roles.length - at;
}

/** Kicking, banning, timing out: needs the permission and a higher role than the target. */
export const canModerate = (
  server: Pick<Server, 'id' | 'ownerId' | 'roles' | 'members'>,
  byId: UserId,
  targetId: UserId,
  permission: Permission
): boolean =>
  byId !== targetId &&
  permissionsIn(server, byId).has(permission) &&
  rankOf(server, byId) > rankOf(server, targetId);
