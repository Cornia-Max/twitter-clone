import { createSlice } from '@/kernel/slice';
import { currentAccount, restrictionOf, useAccount } from '@/world/accounts';
import { belongsToPlayer } from '@/world/lookup';
import type { Channel, Me, Message, Server, UserId } from './types';
import type { Planned } from './burst';
import type { Id, Ms } from '@/contracts/common';
import type { SimAccount } from '@/contracts/identity';

export const SERVICE = 'discord';

export const guilds = createSlice('discord_servers', () => ({
  servers: {} as Record<Id, Server>,
  channels: {} as Record<Id, Channel>
}));

// The name of a server of theirs never becomes part of a search.
belongsToPlayer('discord', () =>
  Object.values(guilds.get().servers).flatMap(({ kind, name }) => (kind === 'public' ? [] : [name]))
);

const PER_CHANNEL = 400;
const IN_TOTAL = 9000;

/** Oldest messages go first, pinned ones stay. */
export function trimMessages(byChannel: Record<Id, Message[]>): Record<Id, Message[]> {
  const total = Object.values(byChannel).reduce((sum, list) => sum + list.length, 0);
  const cap = total > IN_TOTAL ? Math.floor(PER_CHANNEL / 2) : PER_CHANNEL;
  return Object.fromEntries(
    Object.entries(byChannel).map(([id, list]) => [
      id,
      list.length > cap
        ? list.filter((message, i) => message.pinnedAt || i >= list.length - cap)
        : list.filter(({ ephemeral }) => !ephemeral)
    ])
  );
}

export const messages = createSlice('discord_messages', () => ({ byChannel: {} as Record<Id, Message[]> }), {
  compact: ({ byChannel }) => ({ byChannel: trimMessages(byChannel) })
});

export const mine = createSlice('discord_accounts', () => ({ byId: {} as Record<UserId, Me> }));

/** What people are about to say, and how lively channels are. */
export const talk = createSlice('discord_talk', () => ({
  /** Lines already decided but not said yet, oldest first. Whoever is next in line is shown typing. */
  pending: {} as Record<Id, Planned[]>,
  /** When the player last had a channel open. */
  visitedAt: {} as Record<Id, Ms>,
  /** When a channel may talk on its own again. */
  nextAt: {} as Record<Id, Ms>,
  /** Unprompted conversations today, against the daily cap. */
  day: { key: '', bursts: 0 },
  /** X posts and sites watched for invites are settled up to here. */
  settledAt: 0 as Ms,
  invitedToRegister: false,
  /** What people told Trust & Safety about the player's servers. */
  reports: [] as { serverId: Id; byId: UserId; text: string; at: Ms }[]
}));

/** Lives as long as the tab. */
export const live = createSlice(
  'discord_live',
  () => ({
    /** The channel on screen. */
    openId: null as Id | null,
    /** Channels whose history is being fetched, and those where it failed. */
    loading: {} as Record<Id, 'initial' | 'older'>,
    failed: {} as Record<Id, string>,
    /** People writing right now although nothing is planned yet (a reply is being thought up). */
    typing: {} as Record<Id, { userId: UserId; until: Ms }[]>,
    voice: null as VoiceState | null,
    /** The buttons next to the player's name also work before anything is joined. */
    mic: { muted: false, deafened: false }
  }),
  { persist: false }
);

export interface VoiceLine {
  id: Id;
  userId: UserId;
  text: string;
  at: Ms;
  endsAt: Ms;
}
export interface VoiceState {
  channelId: Id;
  /** Set for private calls. */
  call?: 'ringing' | 'connected';
  since: Ms;
  muted: boolean;
  deafened: boolean;
  memberIds: UserId[];
  lines: VoiceLine[];
  thinking: boolean;
  problem?: string;
}

export const DEFAULT_ME: Me = {
  status: 'online',
  bio: '',
  pronouns: '',
  relations: {},
  notes: {},
  read: {},
  notify: {},
  servers: [],
  lastChannel: {},
  collapsed: [],
  nitro: { tier: 'none' },
  boosts: [],
  allowDms: true,
  theme: 'dark',
  density: 'cozy',
  showMembers: true,
  quietVoice: false,
  developer: false,
  coldDms: []
};

export const account = (): SimAccount | null => currentAccount(SERVICE);
/** Suspended or banned: nothing on Discord reaches the player until that is over. A limited account can stay. */
export const lockedOut = (): boolean =>
  !!restrictionOf(SERVICE) && restrictionOf(SERVICE)?.kind !== 'limited';
export const myId = (): UserId => account()?.id ?? '';
export const useMyId = (): UserId => useAccount(SERVICE)?.id ?? '';

export const meOf = (id: UserId): Me => ({ ...DEFAULT_ME, ...mine.get().byId[id] });
export const me = (): Me => meOf(myId());
export function useMe(): Me {
  const id = useMyId();
  const saved = mine.use((s) => ({ me: s.byId[id] })).me;
  return { ...DEFAULT_ME, ...saved };
}

export function setMe(recipe: (draft: Me) => void, id: UserId = myId()): void {
  if (!id) return;
  mine.set((s) => {
    s.byId[id] = { ...DEFAULT_ME, ...s.byId[id] };
    // Defaults are shared between accounts: give this one its own containers before anything is written into them.
    for (const key of ['relations', 'notes', 'read', 'notify', 'lastChannel'] as const)
      s.byId[id][key] = { ...s.byId[id][key] } as never;
    for (const key of ['servers', 'collapsed', 'boosts', 'coldDms'] as const)
      s.byId[id][key] = [...s.byId[id][key]] as never;
    recipe(s.byId[id]);
  });
}

export const serverOf = (id: Id | undefined): Server | undefined =>
  id ? guilds.get().servers[id] : undefined;
export const channelOf = (id: Id | undefined): Channel | undefined =>
  id ? guilds.get().channels[id] : undefined;
export const messagesIn = (channelId: Id): Message[] => messages.get().byChannel[channelId] ?? NONE;
export const messageOf = (channelId: Id, id: Id | undefined): Message | undefined =>
  id ? messagesIn(channelId).find((message) => message.id === id) : undefined;
export const setServer = (id: Id, recipe: (draft: Server) => void): void =>
  guilds.set((s) => {
    if (s.servers[id]) recipe(s.servers[id]);
  });
export const setChannel = (id: Id, recipe: (draft: Channel) => void): void =>
  guilds.set((s) => {
    if (s.channels[id]) recipe(s.channels[id]);
  });
const NONE: Message[] = [];

export const useServer = (id: Id | undefined): Server | undefined =>
  guilds.use((s) => ({ server: id ? s.servers[id] : undefined })).server;
export const useChannel = (id: Id | undefined): Channel | undefined =>
  guilds.use((s) => ({ channel: id ? s.channels[id] : undefined })).channel;
export const useMessages = (channelId: Id | undefined): Message[] =>
  messages.use((s) => ({ list: (channelId && s.byChannel[channelId]) || NONE })).list;
/** The servers of the player's account, in the order of the rail. */
export function useMyServers(): Server[] {
  const { servers } = useMe();
  return guilds.use((s) => servers.flatMap((id) => s.servers[id] ?? []));
}
