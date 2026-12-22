import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { ME } from './types';
import type { BrainProblem } from '@/brain';
import type { Channel, Message, Planned, Workspace } from './types';
import type { Id, Ms } from '@/contracts/common';

export const slack = createSlice(
  'slack',
  () => ({ byId: {} as Record<Id, Workspace>, current: null as Id | null }),
  {
    compact: (s) => ({
      ...s,
      byId: Object.fromEntries(
        Object.entries(s.byId).map(([id, w]) => [
          id,
          {
            ...w,
            reported: w.reported.slice(-400),
            searches: w.searches.slice(0, 12),
            saved: w.saved.slice(0, 300)
          }
        ])
      )
    })
  }
);

const KEPT = 260;
/** Oldest first, by channel. Replies stand among them with `thread` set. */
export const chats = createSlice('slack_chats', () => ({ byChannel: {} as Record<Id, Message[]> }), {
  compact: (s) => ({
    byChannel: Object.fromEntries(
      Object.entries(s.byChannel).map(([id, list]) => {
        if (list.length <= KEPT) return [id, list];
        const wanted = new Set(
          Object.values(slack.get().byId).flatMap((w) => [
            ...w.saved.map(({ messageId }) => messageId),
            ...(w.channels[id]?.pins ?? [])
          ])
        );
        const recent = list.slice(-KEPT);
        const roots = new Set(recent.flatMap(({ thread }) => thread ?? []));
        return [id, [...list.slice(0, -KEPT).filter((m) => wanted.has(m.id) || roots.has(m.id)), ...recent]];
      })
    )
  })
});

/** What people are going to say and do. */
export const plans = createSlice('slack_plans', () => ({
  byChannel: {} as Record<Id, Planned[]>,
  /** Messages of the player that are sent later. */
  scheduled: {} as Record<Id, { id: Id; ws: Id; channelId: Id; text: string; at: Ms }>
}));

export interface HuddleLine {
  id: Id;
  by: Id;
  text: string;
  at: Ms;
  endsAt: Ms;
}
export interface Huddle {
  ws: Id;
  channelId: Id;
  messageId: Id;
  since: Ms;
  people: Id[];
  muted: boolean;
  lines: HuddleLine[];
  thinking: boolean;
  problem?: BrainProblem | 'error';
}

/** Of this moment only. */
export const live = createSlice(
  'slack_live',
  () => ({
    /** The conversation on the screen, and the thread beside it. */
    open: null as { ws: Id; channelId: Id | null; thread?: Id } | null,
    /** Somebody is typing without a plan, from their computer or while they think. */
    typing: {} as Record<Id, Record<Id, Ms>>,
    asking: {} as Record<Id, boolean>,
    trouble: {} as Record<Id, BrainProblem | 'error'>,
    huddle: null as Huddle | null
  }),
  { persist: false }
);

/* ------------------------------------------------------ reading --------------------------------------------------- */

export const keyOf = (companyId: Id): string =>
  `T${hash(companyId).toString(36).toUpperCase().padStart(8, '0').slice(0, 8)}`;

export const wsOf = (id: Id | undefined | null): Workspace | undefined =>
  id ? slack.get().byId[id] : undefined;
export const wsByKey = (key: string): Workspace | undefined =>
  Object.values(slack.get().byId).find((w) => w.key === key || w.id === key);
export const useWs = (id: Id | undefined): Workspace | undefined =>
  slack.use((s) => ({ w: id ? s.byId[id] : undefined })).w;

/** The player still decides there. */
export const open = (id: Id): boolean => !!tryService('hq')?.inside(id);

export function editWs(id: Id, recipe: (draft: Workspace) => void): Workspace | undefined {
  slack.set((s) => {
    if (s.byId[id]) recipe(s.byId[id]);
  });
  return wsOf(id);
}

/** Channel ids start with the key of their workspace, so that anybody who has one finds the way. */
export const channelOf = (id: Id | undefined | null): Channel | undefined =>
  id ? wsByKey(id.split('-')[0])?.channels[id] : undefined;
export const newChannelId = (ws: Workspace): Id => `${ws.key}-${newId('C').replace(/\W/g, '')}`;
export const dmIdOf = (ws: Workspace, userId: Id): Id =>
  `${ws.key}-D${hash(userId).toString(36).toUpperCase()}`;

export const editChannel = (id: Id, recipe: (draft: Channel) => void): void => {
  const channel = channelOf(id);
  if (channel) editWs(channel.ws, (w) => void recipe(w.channels[id]));
};

const NONE: Message[] = [];
export const messagesIn = (channelId: Id): Message[] => chats.get().byChannel[channelId] ?? NONE;
export const useMessages = (channelId: Id): Message[] =>
  chats.use((s) => ({ list: s.byChannel[channelId] ?? NONE })).list;
export const messageOf = (channelId: Id, id: Id | undefined): Message | undefined =>
  id ? messagesIn(channelId).find((m) => m.id === id) : undefined;
export const repliesOf = (list: Message[], id: Id): Message[] => list.filter((m) => m.thread === id);
/** What stands in the channel itself. */
export const inChannel = (m: Message): boolean => !m.thread || !!m.broadcast;

/** Threads the player has part in: they began it, wrote in it, were named in it, or follow it. */
export function follows(ws: Workspace, list: Message[], root: Message): boolean {
  const chosen = ws.follows[root.id];
  if (chosen !== undefined) return chosen;
  const replies = repliesOf(list, root.id);
  return (
    replies.length > 0 && (root.by === ME || replies.some((m) => m.by === ME || m.text.includes(`<@${ME}>`)))
  );
}

export const mentionsMe = (m: Message): boolean =>
  m.by !== ME && (m.text.includes(`<@${ME}>`) || /<!(channel|here|everyone)>/.test(m.text));

export interface Unread {
  /** Bold in the list. */
  any: boolean;
  /** The number in the red badge. */
  count: number;
}
/** A direct message is new from the moment it exists. */
export const readUntil = (ws: Workspace, channel: Channel): Ms =>
  ws.read[channel.id] ?? (channel.kind === 'channel' ? channel.at : 0);
export function unreadIn(ws: Workspace, channel: Channel, list = messagesIn(channel.id)): Unread {
  if (!channel.joined) return { any: false, count: 0 };
  const since = readUntil(ws, channel);
  const fresh = [];
  for (let i = list.length - 1; i >= 0 && list[i].at > since; i--)
    if (list[i].by !== ME && !list[i].onlyMe) fresh.push(list[i]);
  const here = fresh.filter((m) => inChannel(m) && m.kind !== 'event');
  const direct = channel.kind !== 'channel';
  const muted = ws.muted.includes(channel.id);
  return {
    any: here.length > 0 && !muted,
    count: direct ? here.length : here.filter(mentionsMe).length
  };
}

/** All that waits, for the badge of the app and the switcher. */
export const unreadOf = (ws: Workspace): number =>
  Object.values(ws.channels).reduce((sum, c) => sum + unreadIn(ws, c).count, 0);

export function markRead(channelId: Id, at: Ms = clock.now()): void {
  const channel = channelOf(channelId);
  if (channel && (wsOf(channel.ws)?.read[channelId] ?? 0) < at)
    editWs(channel.ws, (w) => void (w.read[channelId] = at));
}
export const pathOf = (channel: Pick<Channel, 'id'>, thread?: Id): string =>
  `/client/${channel.id.split('-')[0]}/${channel.id}${thread ? `/thread/${thread}` : ''}`;
