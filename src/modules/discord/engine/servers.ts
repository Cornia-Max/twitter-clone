import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { noteAbout } from '@/world/actors';
import {
  ALL_PERMISSIONS,
  canModerate,
  DEFAULT_PERMISSIONS,
  MODERATOR_PERMISSIONS,
  permissionsIn
} from './permissions';
import { APPS } from './apps';
import { keepActor, nameIn, userOf } from './people';
import { systemLine } from './messages';
import { channelOf, guilds, me, messages, myId, serverOf, setChannel, setMe, setServer, talk } from './state';
import { BLANK } from './templates';
import type {
  AuditEntry,
  Channel,
  Invite,
  Member,
  NotifyLevel,
  Overwrite,
  Role,
  Server,
  UserId
} from './types';
import type { Permission } from './permissions';
import type { Template, TemplateChannel } from './templates';
import type { Id, Ms } from '@/contracts/common';

const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
const code = (length = 8): string =>
  Array.from(crypto.getRandomValues(new Uint32Array(length)), (n) => CODE[n % CODE.length]).join('');

/** Members including those nobody has met yet. */
export const memberCount = (server: Pick<Server, 'members' | 'extraMembers'>): number =>
  Object.keys(server.members).length + server.extraMembers;

export function audit(
  serverId: Id,
  icon: AuditEntry['icon'],
  text: string,
  detail?: string,
  byId: UserId = myId()
): void {
  setServer(serverId, (s) => {
    s.audit = [{ id: newId('log'), at: clock.now(), byId, icon, text, detail }, ...s.audit].slice(0, 200);
  });
}

/* ----------------------------------------------------- creating --------------------------------------------------- */

export function channelsFrom(server: Pick<Server, 'id'>, groups: Template['groups'], at: Ms): Channel[] {
  const out: Channel[] = [];
  const add = (input: TemplateChannel & { kind?: Channel['kind'] }, parentId?: Id): Channel => {
    const overwrites: Overwrite[] = input.readOnly ? [{ id: server.id, allow: [], deny: ['send'] }] : [];
    const channel: Channel = {
      id: newId('ch'),
      serverId: server.id,
      kind: input.kind ?? 'text',
      name: input.name,
      topic: input.topic,
      parentId,
      position: out.length,
      overwrites,
      slowmodeSec: input.slowmodeSec ?? 0,
      ...(input.tags && { tags: input.tags.map((name) => ({ id: newId('tag'), name })) }),
      createdAt: at
    };
    out.push(channel);
    return channel;
  };
  for (const { name, channels } of groups) {
    const parent = name ? add({ name, kind: 'category' }) : undefined;
    for (const channel of channels) add(channel, parent?.id);
  }
  return out;
}

export function createServer(input: {
  name: string;
  template?: Template;
  iconUrl?: string;
  kind?: Server['kind'];
  companyId?: Id;
  catalogueId?: string;
  ownerId?: UserId;
  description?: string;
  rules?: string[];
  community?: boolean;
  extraMembers?: number;
  createdAt?: Ms;
  vanity?: string;
  members?: Record<UserId, Member>;
  roles?: Omit<Role, 'id'>[];
  notifyDefault?: NotifyLevel;
}): Server {
  const now = input.createdAt ?? clock.now();
  const id = newId('srv');
  const ownerId = input.ownerId ?? myId();
  const channels = channelsFrom({ id }, (input.template ?? BLANK).groups, now);
  const first = channels.find(({ kind }) => kind === 'text');
  const server: Server = {
    id,
    kind: input.kind ?? 'own',
    companyId: input.companyId,
    catalogueId: input.catalogueId,
    name: input.name.trim() || 'New server',
    iconUrl: input.iconUrl,
    description: input.description,
    ownerId,
    createdAt: now,
    roles: [
      ...(input.roles ?? []).map((role) => ({ ...role, id: newId('role') })),
      {
        id,
        name: '@everyone',
        color: null,
        permissions: [...DEFAULT_PERMISSIONS],
        hoist: false,
        mentionable: false
      }
    ],
    members: { [ownerId]: { roleIds: [], joinedAt: now }, ...input.members },
    extraMembers: input.extraMembers ?? 0,
    emojis: [],
    invites: [],
    bans: [],
    audit: [],
    boosts: [],
    community: input.community ?? false,
    rules: input.rules,
    systemChannelId: channels.find(({ name }) => /^general$/.test(name))?.id ?? first?.id,
    notifyDefault: input.notifyDefault ?? (input.community ? 'mentions' : 'all'),
    apps: [],
    blockedWords: [],
    causes: [],
    sources: [],
    vanity: input.vanity
  };
  guilds.set((s) => {
    s.servers[id] = server;
    for (const channel of channels) s.channels[channel.id] = channel;
  });
  if (ownerId === myId()) {
    setMe((m) => {
      m.servers = [id, ...m.servers.filter((other) => other !== id)];
    });
    audit(id, 'create', `created the server **${server.name}**`);
  }
  return server;
}

export function updateServer(
  id: Id,
  patch: Partial<
    Pick<
      Server,
      | 'name'
      | 'iconUrl'
      | 'bannerUrl'
      | 'description'
      | 'systemChannelId'
      | 'notifyDefault'
      | 'community'
      | 'rules'
      | 'blockedWords'
      | 'verification'
      | 'invitesPaused'
      | 'vanity'
    >
  >
): void {
  const before = serverOf(id);
  if (!before) return;
  setServer(id, (s) => void Object.assign(s, patch));
  const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter((key) => before[key] !== patch[key]);
  if (changed.length)
    audit(id, 'update', 'made changes to **the server**', `Changed ${changed.map(humanKey).join(', ')}`);
}
const humanKey = (key: string): string =>
  ({
    iconUrl: 'the icon',
    bannerUrl: 'the banner',
    systemChannelId: 'the system messages channel',
    notifyDefault: 'the default notification settings',
    blockedWords: 'the blocked words',
    verification: 'the verification level',
    invitesPaused: 'whether invites are paused'
  })[key] ?? `the ${key}`;

export function deleteServer(id: Id): void {
  forget(id);
  guilds.set((s) => {
    delete s.servers[id];
    for (const channel of Object.values(s.channels))
      if (channel.serverId === id) delete s.channels[channel.id];
  });
}

function forget(serverId: Id): void {
  const own = Object.values(guilds.get().channels).filter((channel) => channel.serverId === serverId);
  messages.set((s) => {
    for (const { id } of own) delete s.byChannel[id];
  });
  talk.set((s) => {
    for (const { id } of own) {
      delete s.pending[id];
      delete s.visitedAt[id];
      delete s.nextAt[id];
    }
  });
  setMe((m) => {
    m.servers = m.servers.filter((id) => id !== serverId);
    delete m.notify[serverId];
    delete m.lastChannel[serverId];
    for (const { id } of own) delete m.read[id];
  });
}

/* ------------------------------------------------- joining and leaving -------------------------------------------- */

/** The player joins with their current account. */
export function joinServer(id: Id): void {
  const server = serverOf(id);
  const user = myId();
  if (!server || !user || server.bans.some((ban) => ban.userId === user)) return;
  const now = clock.now();
  setServer(id, (s) => {
    const timeoutUntil = s.timeouts?.[user];
    s.members[user] ??= {
      roleIds: [],
      joinedAt: now,
      pending: !!s.rules?.length || undefined,
      ...(timeoutUntil && timeoutUntil > now && { timeoutUntil })
    };
  });
  setMe((m) => {
    if (!m.servers.includes(id)) m.servers = [id, ...m.servers];
    for (const channel of channelsOf(id)) m.read[channel.id] ??= now;
  });
  if (server.systemChannelId && !server.members[user]) systemLine(server.systemChannelId, 'join', user);
}

export function leaveServer(id: Id): void {
  const server = serverOf(id);
  if (!server || server.ownerId === myId()) return;
  // Whoever leaves to escape a timeout still has it when they come back.
  const until = server.members[myId()]?.timeoutUntil ?? 0;
  const punished = until > clock.now();
  if (server.kind === 'public' && !punished) deleteServer(id);
  else {
    setServer(id, (s) => {
      if (punished) s.timeouts = { ...s.timeouts, [myId()]: until };
      delete s.members[myId()];
    });
    setMe((m) => void (m.servers = m.servers.filter((other) => other !== id)));
  }
}

export const acceptRules = (id: Id): void =>
  setServer(id, (s) => {
    if (s.members[myId()]) delete s.members[myId()].pending;
  });

/** Someone else joins; the server says so in its system channel. */
export function addMember(
  serverId: Id,
  userId: UserId,
  options: { roleIds?: Id[]; at?: Ms; quiet?: boolean } = {}
): void {
  const server = serverOf(serverId);
  if (!server || server.members[userId] || server.bans.some((ban) => ban.userId === userId)) return;
  keepActor(userId);
  const at = options.at ?? clock.now();
  setServer(serverId, (s) => {
    s.members[userId] = { roleIds: options.roleIds ?? [], joinedAt: at };
  });
  if (!options.quiet && server.systemChannelId) systemLine(server.systemChannelId, 'join', userId, '', at);
}

export function removeMember(serverId: Id, userId: UserId): void {
  setServer(serverId, (s) => void delete s.members[userId]);
  talk.set((s) => {
    // What they were about to say stays unsaid.
    for (const channel of channelsOf(serverId))
      if (s.pending[channel.id])
        s.pending[channel.id] = s.pending[channel.id].filter(
          (item) =>
            (item.type === 'say' ? item.message.authorId : item.type === 'act' ? item.actorId : item.byId) !==
            userId
        );
  });
}

/* ----------------------------------------------------- moderation ------------------------------------------------- */

export type ModerationAction = 'kick' | 'ban' | 'timeout' | 'untimeout' | 'unban';
const NEEDS: Record<ModerationAction, Permission> = {
  kick: 'kick',
  ban: 'ban',
  unban: 'ban',
  timeout: 'timeout',
  untimeout: 'timeout'
};
export const mayModerate = (
  server: Server,
  targetId: UserId,
  action: ModerationAction,
  byId: UserId = myId()
): boolean => canModerate(server, byId, targetId, NEEDS[action]);

/** The player or a moderator acts against someone. Returns false when their role does not allow it. */
export function moderate(
  serverId: Id,
  targetId: UserId,
  action: ModerationAction,
  options: { reason?: string; forMs?: Ms; byId?: UserId } = {}
): boolean {
  const server = serverOf(serverId);
  const byId = options.byId ?? myId();
  if (!server || !mayModerate(server, targetId, action, byId)) return false;
  const now = clock.now();
  const reason = options.reason?.trim() ?? '';
  const name = userOf(targetId).name;
  if (action === 'timeout')
    setServer(serverId, (s) => {
      if (s.members[targetId]) s.members[targetId].timeoutUntil = now + (options.forMs ?? DAY / 24);
    });
  else if (action === 'untimeout')
    setServer(serverId, (s) => {
      if (s.members[targetId]) delete s.members[targetId].timeoutUntil;
    });
  else if (action === 'unban')
    setServer(serverId, (s) => void (s.bans = s.bans.filter(({ userId }) => userId !== targetId)));
  else {
    if (action === 'ban')
      setServer(serverId, (s) => {
        s.bans = [
          { userId: targetId, reason, at: now },
          ...s.bans.filter(({ userId }) => userId !== targetId)
        ];
      });
    if (targetId === myId()) {
      // Out of the server: it is gone from the rail. The ban stays on record so the invite no longer works.
      setServer(serverId, (s) => void delete s.members[targetId]);
      setMe((m) => void (m.servers = m.servers.filter((id) => id !== serverId)));
    } else {
      removeMember(serverId, targetId);
      setServer(serverId, (s) => void (s.thrownOut = [...(s.thrownOut ?? []), targetId].slice(-100)));
    }
  }
  const verb = {
    kick: `kicked **${name}**`,
    ban: `banned **${name}**`,
    unban: `removed the ban for **${name}**`,
    timeout: `put **${name}** in timeout`,
    untimeout: `removed the timeout from **${name}**`
  }[action];
  audit(
    serverId,
    action.startsWith('un') ? 'create' : 'delete',
    verb,
    reason ? `Reason: ${reason}` : undefined,
    byId
  );
  if (
    byId === myId() &&
    targetId !== byId &&
    (action === 'kick' || action === 'ban' || action === 'timeout')
  ) {
    keepActor(targetId);
    const what = { kick: 'kicked them out of', ban: 'banned them from', timeout: 'timed them out in' }[
      action
    ];
    noteAbout(
      targetId,
      `The player ${what} the Discord server "${server.name}"${reason ? `, reason given: ${reason}` : ' without a reason'}.`,
      { kick: -18, ban: -35, timeout: -10 }[action]
    );
    bus.emit('discord.moderated', { serverId, userId: targetId, action, reason });
  }
  return true;
}

/* ------------------------------------------------------ channels -------------------------------------------------- */

export const channelsOf = (serverId: Id): Channel[] =>
  Object.values(guilds.get().channels)
    .filter((channel) => channel.serverId === serverId)
    .sort((a, b) => a.position - b.position);

export function createChannel(
  serverId: Id,
  input: {
    name: string;
    kind: Channel['kind'];
    parentId?: Id;
    topic?: string;
    private?: boolean;
    allowed?: Id[];
  }
): Channel {
  const channels = channelsOf(serverId);
  const siblings = channels.filter(({ parentId, kind }) => parentId === input.parentId && kind !== 'thread');
  const channel: Channel = {
    id: newId('ch'),
    serverId,
    kind: input.kind,
    name: input.kind === 'voice' || input.kind === 'category' ? input.name.trim() : channelName(input.name),
    topic: input.topic,
    parentId: input.kind === 'category' ? undefined : input.parentId,
    position: (siblings.at(-1)?.position ?? channels.at(-1)?.position ?? 0) + 0.5,
    overwrites: input.private
      ? [
          { id: serverId, allow: [], deny: ['view'] },
          { id: myId(), allow: ['view'], deny: [] },
          ...(input.allowed ?? []).map((id) => ({ id, allow: ['view'] as Permission[], deny: [] }))
        ]
      : input.kind === 'announcement'
        ? [{ id: serverId, allow: [], deny: ['send'] }]
        : [],
    slowmodeSec: 0,
    createdAt: clock.now(),
    tags: input.kind === 'forum' ? [] : undefined
  };
  guilds.set((s) => {
    s.channels[channel.id] = channel;
    // Halves become whole numbers again.
    Object.values(s.channels)
      .filter((c) => c.serverId === serverId && c.kind !== 'thread')
      .sort((a, b) => a.position - b.position)
      .forEach((c, i) => void (c.position = i));
  });
  setMe((m) => void (m.read[channel.id] = clock.now()));
  audit(
    serverId,
    'create',
    `created ${channel.kind === 'category' ? 'the category' : 'the channel'} **${label(channel)}**`
  );
  return channel;
}
const label = (channel: Channel): string =>
  channel.kind === 'category' || channel.kind === 'voice' ? channel.name : `#${channel.name}`;
/** 'Release Notes!' to 'release-notes'. */
export const channelName = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s#]+/g, '-')
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}_-]+/gu, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 100);

export function updateChannel(
  id: Id,
  patch: Partial<
    Pick<
      Channel,
      | 'name'
      | 'topic'
      | 'slowmodeSec'
      | 'overwrites'
      | 'userLimit'
      | 'parentId'
      | 'tags'
      | 'locked'
      | 'archived'
    >
  >
): void {
  const channel = channelOf(id);
  if (!channel) return;
  setChannel(id, (c) => void Object.assign(c, patch));
  if (channel.serverId && channel.kind !== 'thread')
    audit(
      channel.serverId,
      'update',
      `made changes to **${label(channel)}**`,
      patch.name && patch.name !== channel.name
        ? `Changed the name from ${channel.name} to ${patch.name}`
        : undefined
    );
}

export function deleteChannel(id: Id): void {
  const channel = channelOf(id);
  if (!channel) return;
  const gone = [
    id,
    ...Object.values(guilds.get().channels)
      .filter((c) => c.kind === 'thread' && c.parentId === id)
      .map((c) => c.id)
  ];
  guilds.set((s) => {
    for (const each of gone) delete s.channels[each];
    // Channels of a deleted category move to the top level.
    if (channel.kind === 'category')
      for (const child of Object.values(s.channels)) if (child.parentId === id) delete child.parentId;
  });
  messages.set((s) => {
    for (const each of gone) delete s.byChannel[each];
  });
  if (channel.serverId) audit(channel.serverId, 'delete', `removed **${label(channel)}**`);
}

/** Moves a channel up or down among its siblings. */
export function moveChannel(id: Id, by: -1 | 1): void {
  const channel = channelOf(id);
  if (!channel?.serverId) return;
  const voice = channel.kind === 'voice';
  const siblings = channelsOf(channel.serverId).filter(
    (c) =>
      c.parentId === channel.parentId &&
      c.kind !== 'thread' &&
      (c.kind === 'category') === (channel.kind === 'category') &&
      (c.kind === 'voice') === voice
  );
  const other = siblings[siblings.findIndex((c) => c.id === id) + by];
  if (!other) return;
  guilds.set((s) => {
    s.channels[id].position = other.position;
    s.channels[other.id].position = channel.position;
  });
}

export function createThread(
  parentId: Id,
  input: { name: string; starterId?: Id; tagIds?: Id[]; ownerId?: UserId; at?: Ms }
): Channel | null {
  const parent = channelOf(parentId);
  if (!parent?.serverId) return null;
  const thread: Channel = {
    id: newId('th'),
    serverId: parent.serverId,
    kind: 'thread',
    name: input.name.trim().slice(0, 100) || 'New Thread',
    parentId,
    position: 0,
    overwrites: [],
    slowmodeSec: 0,
    ownerId: input.ownerId ?? myId(),
    starterId: input.starterId,
    tagIds: input.tagIds,
    createdAt: input.at ?? clock.now()
  };
  guilds.set((s) => void (s.channels[thread.id] = thread));
  if (input.starterId) {
    messages.set((s) => {
      const starter = s.byChannel[parentId]?.find(({ id }) => id === input.starterId);
      if (starter) starter.threadId = thread.id;
    });
  }
  if (parent.kind !== 'forum' && !input.starterId)
    systemLine(parentId, 'thread', thread.ownerId ?? myId(), thread.id);
  return thread;
}
export const threadsOf = (channelId: Id): Channel[] =>
  Object.values(guilds.get().channels).filter((c) => c.kind === 'thread' && c.parentId === channelId);

/** May this person see the channel? Threads follow their channel. */
export function canSee(server: Server, channel: Channel, userId: UserId): boolean {
  const home = channel.kind === 'thread' ? channelOf(channel.parentId) : channel;
  return !!home && permissionsIn(server, userId, home).has('view');
}

/** The first text channel they can read, where a server opens. */
/** The text channels as the sidebar lists them from top to bottom, without what the player cannot see. */
export function channelsInOrder(server: Server): Channel[] {
  const all = channelsOf(server.id);
  const groups = [undefined, ...all.filter(({ kind }) => kind === 'category').map(({ id }) => id)];
  return groups.flatMap((group) =>
    all.filter(
      (channel) =>
        channel.parentId === group &&
        !['category', 'voice', 'thread'].includes(channel.kind) &&
        canSee(server, channel, myId())
    )
  );
}
export function firstChannel(server: Server): Channel | undefined {
  const visible = channelsOf(server.id).filter((channel) => canSee(server, channel, myId()));
  const last = visible.find(({ id }) => id === me().lastChannel[server.id]);
  return (
    last ??
    visible.find(({ id }) => id === server.systemChannelId) ??
    visible.find(({ kind }) => kind === 'text') ??
    visible.find(({ kind }) => kind !== 'category' && kind !== 'voice')
  );
}

/* ------------------------------------------------------- roles ---------------------------------------------------- */

export function createRole(serverId: Id, input: Partial<Omit<Role, 'id'>> = {}): Role {
  const role: Role = {
    id: newId('role'),
    name: 'new role',
    color: null,
    permissions: [],
    hoist: false,
    mentionable: false,
    ...input
  };
  setServer(serverId, (s) => void s.roles.splice(s.roles.length - 1, 0, role));
  audit(serverId, 'create', `created the role **${role.name}**`);
  return role;
}
export function updateRole(serverId: Id, roleId: Id, patch: Partial<Omit<Role, 'id'>>): void {
  setServer(serverId, (s) => {
    const role = s.roles.find(({ id }) => id === roleId);
    if (role) Object.assign(role, patch);
  });
  audit(
    serverId,
    'update',
    `updated the role **${serverOf(serverId)?.roles.find(({ id }) => id === roleId)?.name}**`
  );
}
export function deleteRole(serverId: Id, roleId: Id): void {
  if (roleId === serverId) return;
  const name = serverOf(serverId)?.roles.find(({ id }) => id === roleId)?.name;
  setServer(serverId, (s) => {
    s.roles = s.roles.filter(({ id }) => id !== roleId);
    for (const member of Object.values(s.members))
      member.roleIds = member.roleIds.filter((id) => id !== roleId);
  });
  audit(serverId, 'delete', `removed the role **${name}**`);
}
export function moveRole(serverId: Id, roleId: Id, by: -1 | 1): void {
  setServer(serverId, (s) => {
    const at = s.roles.findIndex(({ id }) => id === roleId);
    const to = at + by;
    if (at < 0 || to < 0 || to >= s.roles.length - 1) return;
    [s.roles[at], s.roles[to]] = [s.roles[to], s.roles[at]];
  });
}
export function toggleRole(serverId: Id, userId: UserId, roleId: Id): void {
  const server = serverOf(serverId);
  const role = server?.roles.find(({ id }) => id === roleId);
  if (!server?.members[userId] || !role) return;
  const had = server.members[userId].roleIds.includes(roleId);
  setServer(serverId, (s) => {
    const member = s.members[userId];
    member.roleIds = had ? member.roleIds.filter((id) => id !== roleId) : [...member.roleIds, roleId];
  });
  audit(
    serverId,
    'update',
    `updated roles for **${nameIn(server, userId)}**`,
    `${had ? 'Removed' : 'Added'} ${role.name}`
  );
  const powerful = role.permissions.some((p) =>
    ['administrator', 'ban', 'kick', 'manage_messages', 'manage_server'].includes(p)
  );
  if (powerful && userId !== myId()) {
    keepActor(userId);
    noteAbout(
      userId,
      had
        ? `The player took the ${role.name} role in the Discord server "${server.name}" away from them.`
        : `The player made them ${role.name} in the Discord server "${server.name}".`,
      had ? -12 : 10
    );
  }
}
export const setNick = (serverId: Id, userId: UserId, nick: string): void => {
  setServer(serverId, (s) => {
    if (s.members[userId]) s.members[userId].nick = nick.trim().slice(0, 32) || undefined;
  });
  if (userId !== myId())
    audit(serverId, 'update', `changed the nickname of **${userOf(userId).name}**`, nick || 'Reset');
};

/** 'Moderator' as every community has it. */
export const moderatorRole = (): Omit<Role, 'id'> => ({
  name: 'Moderator',
  color: '#3498db',
  permissions: [...MODERATOR_PERMISSIONS],
  hoist: true,
  mentionable: true
});
export const adminRole = (): Omit<Role, 'id'> => ({
  name: 'Admin',
  color: '#e74c3c',
  permissions: [...ALL_PERMISSIONS],
  hoist: true,
  mentionable: false
});

/* ------------------------------------------------------ invites --------------------------------------------------- */

/** A link of the player's to this channel that still lasts a while. */
export function usableInvite(channelId: Id): Invite | undefined {
  const now = clock.now();
  return serverOf(channelOf(channelId)?.serverId)?.invites.find(
    (i) =>
      i.byId === myId() &&
      i.channelId === channelId &&
      !i.maxUses &&
      (!i.expiresAt || i.expiresAt > now + DAY)
  );
}
export const inviteFor = (channelId: Id): Invite | null =>
  usableInvite(channelId) ?? createInvite(channelId, { expiresIn: 7 * DAY });
export function createInvite(
  channelId: Id,
  options: { expiresIn?: Ms; maxUses?: number } = {}
): Invite | null {
  const channel = channelOf(channelId);
  if (!channel?.serverId) return null;
  const invite: Invite = {
    code: code(),
    byId: myId(),
    channelId,
    createdAt: clock.now(),
    expiresAt: options.expiresIn ? clock.now() + options.expiresIn : undefined,
    maxUses: options.maxUses,
    uses: 0
  };
  setServer(channel.serverId, (s) => void (s.invites = [invite, ...s.invites].slice(0, 100)));
  audit(channel.serverId, 'create', `created an invite for **#${channel.name}**`);
  return invite;
}
export const revokeInvite = (serverId: Id, wanted: string): void => {
  setServer(serverId, (s) => void (s.invites = s.invites.filter((invite) => invite.code !== wanted)));
  audit(serverId, 'delete', `revoked the invite **${wanted}**`);
};
export function inviteWorks(server: Server, wanted: string, now: Ms = clock.now()): boolean {
  if (server.invitesPaused) return false;
  if (server.vanity && server.vanity.toLowerCase() === wanted.toLowerCase()) return true;
  const invite = server.invites.find((i) => i.code === wanted);
  return (
    !!invite &&
    (!invite.expiresAt || invite.expiresAt > now) &&
    (!invite.maxUses || invite.uses < invite.maxUses)
  );
}
export const serverByInvite = (wanted: string): Server | undefined =>
  Object.values(guilds.get().servers).find((server) => inviteWorks(server, wanted));

/* ------------------------------------------------------ boosts ---------------------------------------------------- */

type Boosted = Pick<Server, 'boosts' | 'extraBoosts'>;
export const boostCount = (server: Boosted): number => server.boosts.length + (server.extraBoosts ?? 0);
export const boostLevel = (server: Boosted): 0 | 1 | 2 | 3 => {
  const n = boostCount(server);
  return n >= 14 ? 3 : n >= 7 ? 2 : n >= 2 ? 1 : 0;
};
export const emojiSlots = (server: Boosted): number => [50, 100, 150, 250][boostLevel(server)];

/* --------------------------------------------------- emoji and apps ----------------------------------------------- */

export function addEmoji(serverId: Id, name: string, url: string): boolean {
  const server = serverOf(serverId);
  if (!server || server.emojis.length >= emojiSlots(server)) return false;
  setServer(
    serverId,
    (s) => void s.emojis.push({ id: newId('emoji'), name: emojiName(name), url, byId: myId() })
  );
  audit(serverId, 'create', `created the emoji **:${emojiName(name)}:**`);
  return true;
}
/** 'Party Cat.png' to 'Party_Cat'. */
export const emojiName = (text: string): string =>
  text
    .replace(/\.\w+$/, '')
    .replace(/\W+/g, '_')
    .slice(0, 32)
    .padEnd(2, '_');
export const renameEmoji = (serverId: Id, id: Id, name: string): void =>
  setServer(serverId, (s) => {
    const emoji = s.emojis.find((e) => e.id === id);
    if (emoji && name.trim()) emoji.name = emojiName(name);
  });
export function removeEmoji(serverId: Id, id: Id): void {
  const emoji = serverOf(serverId)?.emojis.find((e) => e.id === id);
  setServer(serverId, (s) => void (s.emojis = s.emojis.filter((e) => e.id !== id)));
  if (emoji) audit(serverId, 'delete', `deleted the emoji **:${emoji.name}:**`);
}
export function toggleApp(serverId: Id, appId: Id): void {
  const on = serverOf(serverId)?.apps.includes(appId);
  setServer(serverId, (s) => void (s.apps = on ? s.apps.filter((id) => id !== appId) : [...s.apps, appId]));
  audit(serverId, on ? 'delete' : 'create', `${on ? 'removed' : 'added'} the app **${APPS[appId]?.name}**`);
}
