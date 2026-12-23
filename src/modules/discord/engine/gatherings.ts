import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { inHomeTime } from '@/world/brief';
import { notify } from '@/world/comms';
import { userOf } from './people';
import { channelsOf } from './servers';
import { channelOf, lockedOut, myId, serverOf } from './state';
import { talkSoon } from './talk';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { UserId } from './types';

/** An event of a server: it stands above the channels until it is over, and members say that they are interested. */
export interface Gathering {
  id: Id;
  serverId: Id;
  byId: UserId;
  name: string;
  about: string;
  startAt: Ms;
  endAt: Ms;
  /** A room of the server, or anywhere else: a town, an address on the web. */
  channelId?: Id;
  place?: string;
  /** Members who pressed "Interested", and when. */
  interested: { id: UserId; at: Ms }[];
}

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'discord.event': { id: Id; over: boolean };
  }
}

export const gatherings = createSlice('discord_events', () => ({ byId: {} as Record<Id, Gathering> }));

const inOrder = (byId: Record<Id, Gathering>, serverId?: Id): Gathering[] =>
  Object.values(byId)
    .filter((one) => one.serverId === serverId)
    .sort((a, b) => a.startAt - b.startAt);
export const gatheringsOf = (serverId: Id): Gathering[] => inOrder(gatherings.get().byId, serverId);
export function useGatherings(serverId?: Id): Gathering[] {
  const byId = gatherings.use((s) => s.byId);
  return inOrder(byId, serverId);
}

export const whenOf = (at: Ms): string =>
  inHomeTime(at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const whereOf = ({ channelId, place }: Gathering): string =>
  (channelId && channelOf(channelId)?.name) || place || 'Online';

function plan(id: Id): void {
  const one = gatherings.get().byId[id];
  if (!one) return;
  schedule('discord.event', { id, over: false }, { at: one.startAt, key: `discord:event:${id}` });
  schedule('discord.event', { id, over: true }, { at: one.endAt, key: `discord:event:${id}:over` });
}

export type Wished = Pick<Gathering, 'name' | 'about' | 'startAt'> &
  Partial<Pick<Gathering, 'endAt' | 'channelId' | 'place'>>;

export function announceGathering(serverId: Id, byId: UserId, wished: Wished): Gathering {
  const id = newId('event');
  const now = clock.now();
  const rest = Math.max(wished.startAt - now, HOUR);
  // Those of the server one meets there decide over the days that are left, each for themselves.
  const interested = Object.keys(serverOf(serverId)?.members ?? {}).flatMap((member) => {
    const r = rng(`${id}:${member}`);
    return member !== byId && member !== myId() && r.chance(0.3)
      ? [{ id: member, at: now + 2 * MINUTE + r.float(0, 0.7) * Math.min(rest, 3 * DAY) }]
      : [];
  });
  const one: Gathering = {
    ...wished,
    id,
    serverId,
    byId,
    name: wished.name.trim().slice(0, 100),
    about: wished.about.trim().slice(0, 1000),
    endAt: Math.max(
      wished.endAt ?? 0,
      wished.startAt + 15 * MINUTE,
      wished.endAt ? 0 : wished.startAt + HOUR
    ),
    interested: [{ id: byId, at: now }, ...interested]
  };
  gatherings.set((s) => void (s.byId[id] = one));
  plan(id);
  return one;
}

export function changeGathering(id: Id, patch: Partial<Wished>): void {
  gatherings.set((s) => {
    const one = s.byId[id];
    if (!one) return;
    const length = one.endAt - one.startAt;
    Object.assign(one, patch);
    // Moved to another hour it still takes as long as it was meant to.
    if (patch.startAt && !patch.endAt) one.endAt = patch.startAt + length;
    if (patch.channelId) delete one.place;
    else if (patch.place) delete one.channelId;
  });
  plan(id);
}

export function callOffGathering(id: Id): void {
  cancelTask(`discord:event:${id}`);
  cancelTask(`discord:event:${id}:over`);
  gatherings.set((s) => void delete s.byId[id]);
}

export function toggleInterest(id: Id, member: UserId = myId()): void {
  gatherings.set((s) => {
    const one = s.byId[id];
    if (!one) return;
    one.interested = one.interested.some((who) => who.id === member)
      ? one.interested.filter((who) => who.id !== member)
      : [...one.interested, { id: member, at: clock.now() }];
  });
}

/** It begins: whoever is interested is told, and those who are around talk about it. */
function begin(one: Gathering, late: boolean): void {
  const server = serverOf(one.serverId);
  if (!server || late) return;
  if (!lockedOut() && one.byId !== myId() && one.interested.some(({ id }) => id === myId()))
    notify({
      appId: 'discord',
      title: server.name,
      body: `${one.name} has started in ${whereOf(one)}`,
      path: `/channels/${server.id}`,
      group: `discord:event:${one.id}`,
      at: one.startAt
    });
  const room =
    channelsOf(server.id).find(
      ({ kind, name, overwrites }) =>
        kind === 'text' && /general|chat|lounge/i.test(name) && !overwrites.length
    ) ?? channelsOf(server.id).find(({ kind, overwrites }) => kind === 'text' && !overwrites.length);
  if (room)
    talkSoon(room.id, {
      in: 20 * SECOND,
      cause: `The event "${one.name}" by ${userOf(one.byId).name} has just begun (${whereOf(one)}): ${one.about.slice(0, 400)}`
    });
}

export const startGatherings = (): Unsubscribe[] => [
  onTask('discord.event', ({ id, over }, task) => {
    const one = gatherings.get().byId[id];
    if (!one) return;
    if (over) gatherings.set((s) => void delete s.byId[id]);
    else begin(one, clock.now() - task.at > HOUR);
  })
];
