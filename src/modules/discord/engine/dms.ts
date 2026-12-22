import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { getActor } from '@/world/actors';
import { keepActor, userOf } from './people';
import { channelOf, guilds, live, me, messages, myId, setChannel, setMe } from './state';
import { systemLine } from './messages';
import type { Channel, Relationship, UserId } from './types';
import type { Id } from '@/contracts/common';

/** The other people in a direct message. */
export const othersIn = (channel: Pick<Channel, 'memberIds'>): UserId[] =>
  (channel.memberIds ?? []).filter((id) => id !== myId());

export const dmName = (channel: Channel): string =>
  channel.name ||
  othersIn(channel)
    .map((id) => userOf(id).name)
    .join(', ') ||
  'Unnamed group';

/** Direct messages of the current account that are open, latest first. */
export function openDms(): Channel[] {
  const { byChannel } = messages.get();
  const latest = (channel: Channel): number => byChannel[channel.id]?.at(-1)?.at ?? channel.createdAt;
  return Object.values(guilds.get().channels)
    .filter(
      ({ kind, accountId, closed }) => (kind === 'dm' || kind === 'group') && accountId === myId() && !closed
    )
    .sort((a, b) => latest(b) - latest(a));
}

export function dmWith(userId: UserId): Channel {
  const known = Object.values(guilds.get().channels).find(
    ({ kind, accountId, memberIds }) => kind === 'dm' && accountId === myId() && memberIds?.includes(userId)
  );
  if (known) {
    if (known.closed) setChannel(known.id, (c) => void delete c.closed);
    return known;
  }
  keepActor(userId);
  const channel: Channel = {
    id: newId('dm'),
    kind: 'dm',
    name: '',
    createdAt: clock.now(),
    position: 0,
    overwrites: [],
    slowmodeSec: 0,
    accountId: myId(),
    memberIds: [myId(), userId]
  };
  guilds.set((s) => void (s.channels[channel.id] = channel));
  return channel;
}

export function createGroup(userIds: UserId[], name = ''): Channel {
  userIds.forEach(keepActor);
  const channel: Channel = {
    id: newId('gdm'),
    kind: 'group',
    name,
    createdAt: clock.now(),
    position: 0,
    overwrites: [],
    slowmodeSec: 0,
    accountId: myId(),
    ownerId: myId(),
    memberIds: [myId(), ...userIds]
  };
  guilds.set((s) => void (s.channels[channel.id] = channel));
  return channel;
}
export function addToGroup(channelId: Id, userId: UserId): void {
  const channel = channelOf(channelId);
  if (
    channel?.kind !== 'group' ||
    channel.memberIds?.includes(userId) ||
    (channel.memberIds?.length ?? 0) >= 10
  )
    return;
  keepActor(userId);
  setChannel(channelId, (c) => void c.memberIds?.push(userId));
  systemLine(channelId, 'add', myId(), userId);
}
export function removeFromGroup(channelId: Id, userId: UserId): void {
  setChannel(channelId, (c) => void (c.memberIds = c.memberIds?.filter((id) => id !== userId)));
  systemLine(channelId, 'leave', myId(), userId);
}
export function renameGroup(channelId: Id, name: string): void {
  if (channelOf(channelId)?.name === name.trim()) return;
  setChannel(channelId, (c) => void (c.name = name.trim().slice(0, 100)));
  systemLine(channelId, 'rename', myId(), name.trim());
}

export function closeDm(channelId: Id): void {
  if (channelOf(channelId)?.kind === 'group') guilds.set((s) => void delete s.channels[channelId]);
  else setChannel(channelId, (c) => void (c.closed = true));
  if (live.get().openId === channelId) live.set((s) => void (s.openId = null));
}

/* ------------------------------------------------------- friends -------------------------------------------------- */

export const relationTo = (userId: UserId): Relationship | undefined => me().relations[userId]?.kind;
export const setRelation = (userId: UserId, kind: Relationship | null, accountId: UserId = myId()): void =>
  setMe((m) => {
    if (kind) m.relations[userId] = { kind, at: clock.now() };
    else delete m.relations[userId];
  }, accountId);

export const sharedServers = (userId: UserId): Id[] => {
  const { servers } = guilds.get();
  return me().servers.filter((id) => servers[id]?.members[userId]);
};

/** Strangers who share no server and are not friends cannot be written to; some people switch strangers off altogether. */
export function takesDms(userId: UserId): boolean {
  const actor = getActor(userId);
  if (!actor) return false;
  if (relationTo(userId) === 'friend' || actor.kind !== 'persona') return true;
  if (actor.relation.familiarity >= 10) return true;
  return sharedServers(userId).length > 0 && actor.traits.skepticism < 0.72;
}
