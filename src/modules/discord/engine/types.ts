import type { Id, MediaItem, Ms, Provenance } from '@/contracts/common';
import type { Permission } from './permissions';

/** An actor's id, or the id of the player's Discord account. */
export type UserId = Id;
export type Status = 'online' | 'idle' | 'dnd' | 'offline';

export type ServerChannelKind = 'category' | 'text' | 'announcement' | 'rules' | 'forum' | 'voice' | 'thread';
export type ChannelKind = ServerChannelKind | 'dm' | 'group';

export interface Overwrite {
  /** Role or member. */
  id: Id;
  allow: Permission[];
  deny: Permission[];
}

export interface Channel {
  id: Id;
  kind: ChannelKind;
  name: string;
  createdAt: Ms;
  /** Absent on direct messages. */
  serverId?: Id;
  topic?: string;
  /** The category a channel is in, or the channel a thread hangs from. */
  parentId?: Id;
  position: number;
  overwrites: Overwrite[];
  slowmodeSec: number;
  userLimit?: number;
  /** Forums. */
  tags?: { id: Id; name: string; emoji?: string }[];
  /** Threads and forum posts. */
  ownerId?: UserId;
  starterId?: Id;
  tagIds?: Id[];
  archived?: boolean;
  locked?: boolean;
  /** Direct messages: who the player's account is, and who else is in it. */
  accountId?: UserId;
  memberIds?: UserId[];
  iconUrl?: string;
  /** A direct message closed with the x; comes back with the next message. */
  closed?: boolean;
  /** Older messages exist upstream (public servers): how many batches were fetched already. */
  olderBatches?: number;
}

export interface Role {
  id: Id;
  name: string;
  /** null: no colour. */
  color: string | null;
  permissions: Permission[];
  /** Shown as its own group in the member list. */
  hoist: boolean;
  mentionable: boolean;
}

export interface Member {
  nick?: string;
  roleIds: Id[];
  joinedAt: Ms;
  timeoutUntil?: Ms;
  /** Has not agreed to the rules yet. */
  pending?: boolean;
}

export interface Invite {
  code: string;
  byId: UserId;
  channelId: Id;
  createdAt: Ms;
  expiresAt?: Ms;
  maxUses?: number;
  uses: number;
}

export interface Emoji {
  id: Id;
  name: string;
  url: string;
  byId: UserId;
}

export interface AuditEntry {
  id: Id;
  at: Ms;
  byId: UserId;
  /** 'created the channel #general', shown after the name. */
  text: string;
  detail?: string;
  icon: 'create' | 'update' | 'delete';
}

/** Something that really happened and that people in a server have a reason to talk about. */
export interface Cause {
  at: Ms;
  text: string;
  /** What it is about, so one incident is not raised twice. */
  key: string;
  /** People have talked about it. */
  raised?: boolean;
}

/** Somewhere the player published an invite: people come from there and from nowhere else. */
export interface InviteSource {
  kind: 'x_post' | 'site';
  ref: Id;
  code: string;
  /** People already counted. */
  joined: number;
}

export interface Server {
  id: Id;
  /** `company` the player's staff; `own` anything else they made; `public` communities that exist without them. */
  kind: 'company' | 'own' | 'public';
  companyId?: Id;
  /** Entry in the catalogue of public servers. */
  catalogueId?: string;
  name: string;
  iconUrl?: string;
  bannerUrl?: string;
  description?: string;
  ownerId: UserId;
  createdAt: Ms;
  /** Highest first; the last one is @everyone and has the server's id. */
  roles: Role[];
  /** People known by name. Servers can have many more, see `memberCount`. */
  members: Record<UserId, Member>;
  /** Members beyond those known by name. */
  extraMembers: number;
  emojis: Emoji[];
  invites: Invite[];
  bans: { userId: UserId; reason: string; at: Ms }[];
  /** Kicked or banned, latest last. */
  thrownOut?: UserId[];
  audit: AuditEntry[];
  boosts: { byId: UserId; at: Ms }[];
  /** Boosts of a real server beyond those known by name. */
  extraBoosts?: number;
  /** Timeouts of those who left: coming back does not end them. */
  timeouts?: Record<UserId, Ms>;
  /** Has the Community features: rules screening, announcements, discovery. */
  community: boolean;
  rules?: string[];
  systemChannelId?: Id;
  notifyDefault: NotifyLevel;
  apps: string[];
  blockedWords: string[];
  /** 'high': whoever has just come in and holds no role can only read for the first ten minutes. */
  verification?: 'low' | 'high';
  /** Nobody comes in, whatever invite they have. */
  invitesPaused?: boolean;
  causes: Cause[];
  sources: InviteSource[];
  vanity?: string;
}

export interface Reaction {
  /** Unicode, or '<:name:id>'. */
  emoji: string;
  by: UserId[];
}

export interface Poll {
  question: string;
  options: { text: string; emoji?: string; votes: UserId[] }[];
  multiple: boolean;
  endsAt: Ms;
}

export interface Embed {
  url?: string;
  site?: string;
  title?: string;
  description?: string;
  imageUrl?: string;
  /** A large picture under the text instead of a thumbnail beside it. */
  large?: boolean;
  color?: string;
  author?: { name: string; iconUrl?: string };
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: string;
  provenance: Provenance;
}

export type MessageKind =
  'text' | 'join' | 'boost' | 'pin' | 'thread' | 'rename' | 'add' | 'leave' | 'call' | 'app' | 'clyde';

export interface Message {
  id: Id;
  channelId: Id;
  authorId: UserId;
  at: Ms;
  kind: MessageKind;
  /** Discord markup: '<@id>' mentions, '<#id>' channels, '<@&id>' roles, '<:name:id>' emoji. */
  text: string;
  editedAt?: Ms;
  replyToId?: Id;
  /** The author of the message replied to gets a ping. */
  pingReply?: boolean;
  attachments?: MediaItem[];
  embeds?: Embed[];
  reactions?: Reaction[];
  poll?: Poll;
  pinnedAt?: Ms;
  /** Thread started from this message. */
  threadId?: Id;
  /** Answers of apps: which one and the command it answers. */
  app?: { id: string; command?: string; byId?: UserId };
  /** Only the player sees it; gone when dismissed. */
  ephemeral?: boolean;
  provenance: Provenance;
}

export type NotifyLevel = 'all' | 'mentions' | 'nothing';

export interface NotifySettings {
  level?: NotifyLevel;
  /** Infinity is stored as Number.MAX_SAFE_INTEGER. */
  mutedUntil?: Ms;
  suppressEveryone?: boolean;
  suppressRoles?: boolean;
  /** Per channel. */
  channels?: Record<Id, { level?: NotifyLevel; mutedUntil?: Ms }>;
}

export type Relationship = 'friend' | 'incoming' | 'outgoing' | 'blocked';
export type NitroTier = 'none' | 'basic' | 'nitro';
export type Theme = 'light' | 'ash' | 'dark' | 'onyx';

/** Everything that belongs to one login of the player. */
export interface Me {
  status: Exclude<Status, 'offline'> | 'invisible';
  customStatus?: { text: string; emoji?: string; until?: Ms };
  bio: string;
  pronouns: string;
  accent?: string;
  bannerUrl?: string;
  relations: Record<UserId, { kind: Relationship; at: Ms }>;
  notes: Record<UserId, string>;
  /** Read up to here, per channel. */
  read: Record<Id, Ms>;
  notify: Record<Id, NotifySettings>;
  /** Order of the server rail. */
  servers: Id[];
  lastChannel: Record<Id, Id>;
  collapsed: Id[];
  /** Channels the player took off their list in 'Channels & Roles'. */
  hidden?: Id[];
  nitro: { tier: NitroTier; subscriptionId?: Id; since?: Ms };
  boosts: { id: Id; subscriptionId?: Id; serverId?: Id; since: Ms }[];
  allowDms: boolean;
  theme: Theme | 'device';
  density: 'cozy' | 'compact';
  showMembers: boolean;
  /** Voice channels only as captions, without the voices. */
  quietVoice: boolean;
  developer: boolean;
  /** When strangers were written to, for the spam rules. */
  coldDms: Ms[];
}
