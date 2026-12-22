import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { notify } from '@/world/comms';
import { plain, resolve } from './markup';
import { insert, post } from './messages';
import { clearNotifications, nameOf, preview } from './notify';
import { findMember, userOf } from './people';
import { channelName, dmWith, joinLine } from './setup';
import { talkSoon } from './talk';
import {
  channelOf,
  editChannel,
  editWs,
  markRead,
  messageOf,
  messagesIn,
  newChannelId,
  pathOf,
  plans,
  wsOf
} from './state';
import { ME } from './types';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { Channel, Message, UserId, Workspace } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The player wanted to be told about a message, or about words of their own. */
    'slack.remind': { ws: Id; channelId?: Id; messageId?: Id; text?: string };
    /** A message the player wrote is to be sent now. */
    'slack.send': { id: Id };
  }
}

/** A grey line only the player sees. */
export const whisper = (channelId: Id, text: string): void =>
  insert(channelId, [
    {
      id: newId('m'),
      channelId,
      by: 'app:Slackbot',
      at: clock.now(),
      kind: 'text',
      text,
      onlyMe: true,
      provenance: 'system'
    }
  ]);

export interface Outgoing {
  text: string;
  files?: MediaItem[];
  thread?: Id;
  broadcast?: boolean;
}
export function send(channelId: Id, { text, files, thread, broadcast }: Outgoing): Message | null {
  const channel = channelOf(channelId);
  const ws = wsOf(channel?.ws);
  if (!channel || !ws || (!text.trim() && !files?.length)) return null;
  const message = post({
    channelId,
    by: ME,
    text: resolve(text.trim(), ws),
    ...(files?.length && { files }),
    ...(thread && { thread }),
    ...(thread && broadcast && { broadcast: true }),
    provenance: 'player'
  });
  clearNotifications(channelId);
  const named = [...message.text.matchAll(/<@([^>]+)>/g)].map(([, id]) => id);
  const missing = named.filter(
    (id) =>
      id !== ME &&
      channel.kind === 'channel' &&
      !channel.all &&
      !channel.members.includes(id) &&
      userOf(ws, id).active
  );
  if (missing.length) addMembers(channelId, missing);
  return message;
}

export function sendLater(channelId: Id, text: string, at: Ms): void {
  const channel = channelOf(channelId);
  if (!channel || !text.trim()) return;
  const id = newId('later');
  plans.set((s) => void (s.scheduled[id] = { id, ws: channel.ws, channelId, text: text.trim(), at }));
  schedule('slack.send', { id }, { at, key: `slack:send:${id}` });
}
export function cancelLater(id: Id): void {
  plans.set((s) => void delete s.scheduled[id]);
  cancelTask(`slack:send:${id}`);
}

export function remindMe(wsId: Id, at: Ms, what: { channelId?: Id; messageId?: Id; text?: string }): void {
  schedule(
    'slack.remind',
    { ws: wsId, ...what },
    { at, key: `slack:remind:${what.messageId ?? newId('r')}` }
  );
}

/* ----------------------------------------------------- conversations --------------------------------------------- */

export function createChannel(
  ws: Workspace,
  input: { name: string; purpose?: string; private?: boolean; members: UserId[] }
): Channel | string {
  const name = channelName(input.name);
  if (!name) return 'Give the channel a name.';
  if (Object.values(ws.channels).some((c) => c.kind === 'channel' && c.name === name))
    return 'That name is already taken by a channel.';
  const id = newChannelId(ws);
  const now = clock.now();
  const channel: Channel = {
    id,
    ws: ws.id,
    kind: 'channel',
    name,
    ...(input.purpose?.trim() && { purpose: input.purpose.trim() }),
    ...(input.private && { private: true }),
    members: input.members,
    more: 0,
    joined: true,
    by: ME,
    at: now,
    pins: []
  };
  editWs(ws.id, (w) => void (w.channels[id] = channel));
  insert(id, [
    joinLine(id, ME, now),
    ...input.members.map((m, i) => joinLine(id, m, now + i + 1, 'was added to the channel.'))
  ]);
  return channel;
}

export function openGroup(ws: Workspace, members: UserId[]): Channel {
  if (members.length === 1) return dmWith(ws, members[0]);
  const id = `${ws.key}-G${hash([...members].sort().join())
    .toString(36)
    .toUpperCase()}`;
  const known = ws.channels[id];
  if (known) return known;
  const channel: Channel = {
    id,
    ws: ws.id,
    kind: 'group',
    name: '',
    members,
    more: 0,
    joined: true,
    by: ME,
    at: clock.now(),
    pins: []
  };
  editWs(ws.id, (w) => void (w.channels[id] = channel));
  return channel;
}

export function joinChannel(channelId: Id): void {
  if (channelOf(channelId)?.joined) return;
  editChannel(channelId, (c) => void (c.joined = true));
  insert(channelId, [joinLine(channelId, ME, clock.now())]);
  markRead(channelId);
}
export function leaveChannel(channelId: Id): void {
  insert(channelId, [joinLine(channelId, ME, clock.now(), 'left the channel.')]);
  editChannel(channelId, (c) => void (c.joined = false));
}

export function addMembers(channelId: Id, ids: UserId[]): void {
  const channel = channelOf(channelId);
  if (!channel) return;
  const fresh = ids.filter((id) => !channel.members.includes(id) && id !== ME);
  if (!fresh.length) return;
  editChannel(channelId, (c) => {
    c.members.push(...fresh);
    c.more = Math.max(0, c.more - fresh.length);
  });
  insert(
    channelId,
    fresh.map((id, i) => joinLine(channelId, id, clock.now() + i, 'was added to the channel.'))
  );
}
export function removeMember(channelId: Id, id: UserId): void {
  editChannel(channelId, (c) => void (c.members = c.members.filter((m) => m !== id)));
  insert(channelId, [joinLine(channelId, id, clock.now(), 'was removed from the channel.')]);
}
export function setTopic(channelId: Id, topic: string): void {
  editChannel(channelId, (c) => void (c.topic = topic.trim() || undefined));
  insert(channelId, [
    joinLine(
      channelId,
      ME,
      clock.now(),
      topic.trim() ? `set the channel topic: ${topic.trim()}` : 'cleared the channel topic.'
    )
  ]);
}
export function renameChannel(channelId: Id, to: string): string | null {
  const channel = channelOf(channelId);
  const name = channelName(to);
  if (!channel || !name) return 'Give the channel a name.';
  if (Object.values(wsOf(channel.ws)?.channels ?? {}).some((c) => c.id !== channelId && c.name === name))
    return 'That name is already taken by a channel.';
  editChannel(channelId, (c) => void (c.name = name));
  insert(channelId, [
    joinLine(channelId, ME, clock.now(), `renamed the channel from "${channel.name}" to "${name}".`)
  ]);
  return null;
}
export function archive(channelId: Id, archived: boolean): void {
  editChannel(channelId, (c) => {
    if (archived) c.archived = true;
    else delete c.archived;
  });
  insert(channelId, [
    joinLine(channelId, ME, clock.now(), archived ? 'archived the channel.' : 'un-archived the channel.')
  ]);
}

/** Cannot get into Slack any more. They still work there, and they notice. */
export function deactivate(ws: Workspace, id: UserId, back = false): void {
  editWs(ws.id, (w) => {
    w.removed = back ? w.removed.filter((r) => r !== id) : [...new Set([...w.removed, id])];
    w.known = back ? [...new Set([...w.known, id])] : w.known.filter((k) => k !== id);
  });
  if (back) return;
  const everyone = Object.values(ws.channels).find((c) => c.all);
  tryService('hq')?.moveMood(id, -0.2);
  if (everyone)
    talkSoon(
      everyone.id,
      `The boss switched off the Slack account of ${userOf(ws, id).name}, who still works here. Colleagues notice that it is grey.`,
      { within: 20 * MINUTE }
    );
}

/* --------------------------------------------------- slash commands ---------------------------------------------- */

export interface Command {
  name: string;
  args: string;
  what: string;
}
export const COMMANDS: Command[] = [
  { name: 'remind', args: '[me] to [what] [in 20 minutes | at 3pm | tomorrow]', what: 'Set a reminder' },
  { name: 'status', args: '[emoji] [text]', what: 'Set or clear your status' },
  { name: 'away', args: '', what: 'Toggle your "away" status' },
  { name: 'dnd', args: '[1 hour]', what: 'Pause notifications' },
  { name: 'msg', args: '[@someone or #channel] [your message]', what: 'Send a message' },
  { name: 'invite', args: '[@someone]', what: 'Add somebody to this channel' },
  { name: 'remove', args: '[@someone]', what: 'Remove somebody from this channel' },
  { name: 'topic', args: '[text]', what: 'Set the channel topic' },
  { name: 'rename', args: '[new name]', what: 'Rename this channel' },
  { name: 'mute', args: '', what: 'Mute or unmute this conversation' },
  { name: 'leave', args: '', what: 'Leave this channel' },
  { name: 'archive', args: '', what: 'Archive this channel' },
  { name: 'who', args: '', what: 'List who is in this channel' },
  { name: 'search', args: '[text]', what: 'Search messages' },
  { name: 'huddle', args: '', what: 'Start or leave a huddle here' },
  { name: 'shrug', args: '[your message]', what: 'Add a shrug to your message' }
];

const UNIT: Record<string, Ms> = { min: MINUTE, h: HOUR, d: DAY, w: 7 * DAY };
const unitOf = (word: string): Ms =>
  /^m/.test(word) ? UNIT.min : /^h/.test(word) ? UNIT.h : /^d/.test(word) ? UNIT.d : UNIT.w;

/** 'in 20 minutes', 'at 3pm', 'tomorrow at 9': when, and the words without it. */
export function whenIn(text: string, now: Ms = clock.now()): { at: Ms; rest: string } | null {
  const span =
    /\b(?:in|for)?\s*(\d+(?:\.\d+)?|an?|one)\s*(minutes?|mins?|m|hours?|hrs?|h|days?|d|weeks?|w)\b/i.exec(
      text
    );
  if (span) {
    const n = Number(span[1]) || 1;
    return { at: now + n * unitOf(span[2].toLowerCase()), rest: text.replace(span[0], ' ').trim() };
  }
  const clockTime = /\b(?:at\s+)(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text);
  const tomorrow = /\btomorrow\b/i.test(text);
  if (!clockTime && !tomorrow) return null;
  const date = new Date(now);
  let hour = clockTime ? Number(clockTime[1]) : 9;
  if (clockTime?.[3]?.toLowerCase() === 'pm' && hour < 12) hour += 12;
  if (clockTime?.[3]?.toLowerCase() === 'am' && hour === 12) hour = 0;
  if (hour > 23) return null;
  date.setHours(hour, clockTime?.[2] ? Number(clockTime[2]) : 0, 0, 0);
  if (tomorrow) date.setDate(date.getDate() + 1);
  else if (date.getTime() <= now)
    date.setTime(date.getTime() + (clockTime?.[3] || hour >= 12 ? DAY : DAY / 2));
  return {
    at: date.getTime(),
    rest: text
      .replace(clockTime?.[0] ?? '', ' ')
      .replace(/\btomorrow\b/i, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  };
}

const atText = (at: Ms): string =>
  new Date(at).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' });

/** What the app has to do itself afterwards. */
export type After = { go: string } | { huddle: true } | null;

/** Carries out '/topic ...'. Null when it is no command, so that it is sent like any other text. */
export function runCommand(channelId: Id, line: string): { after: After } | null {
  const match = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(line.trim());
  const channel = channelOf(channelId);
  const ws = wsOf(channel?.ws);
  if (!match || !channel || !ws) return null;
  const [, name, args = ''] = match;
  const tell = (text: string): { after: null } => (whisper(channelId, text), { after: null });
  const named = (): UserId | undefined => {
    const typed = /<@([^>]+)>/.exec(resolve(args, ws))?.[1];
    return typed ?? findMember(ws.id, args.trim().replace(/^@/, ''))?.id;
  };
  const inChannelOnly =
    channel.kind !== 'channel' && ['invite', 'remove', 'topic', 'rename', 'leave', 'archive'].includes(name);
  if (inChannelOnly) return tell(`/${name} works in channels only.`);
  switch (name.toLowerCase()) {
    case 'remind': {
      const when = whenIn(args);
      const what = when?.rest
        .replace(/^(me|@me)\b\s*/i, '')
        .replace(/^to\s+/i, '')
        .replace(/^["“]|["”]$/g, '');
      if (!when || !what) return tell('Try: /remind me to call the lawyers in 20 minutes');
      remindMe(ws.id, when.at, { text: what });
      return tell(`👍 I will remind you “${what}” ${atText(when.at)}.`);
    }
    case 'status': {
      const emoji = /^(\p{Extended_Pictographic}\ufe0f?)\s*/u.exec(args)?.[1];
      const text = args.replace(emoji ?? '', '').trim();
      setStatus(ws.id, text ? { emoji: emoji ?? '💬', text } : undefined);
      return tell(text ? `Your status is now ${emoji ?? '💬'} ${text}` : 'Your status is cleared.');
    }
    case 'away':
    case 'active':
      editWs(ws.id, (w) => void (w.me.away = name === 'away' ? !w.me.away : false));
      return tell(wsOf(ws.id)?.me.away ? 'You are set to away.' : 'You are active again.');
    case 'dnd': {
      const when = whenIn(args || '1 hour');
      const on = (ws.me.pausedUntil ?? 0) > clock.now() && !args;
      editWs(ws.id, (w) => void (w.me.pausedUntil = on ? undefined : when?.at));
      return tell(
        on
          ? 'Notifications are back on.'
          : when
            ? `Notifications are paused until ${atText(when.at)}.`
            : 'Try: /dnd 2 hours'
      );
    }
    case 'msg':
    case 'dm': {
      const [to = '', ...rest] = args.trim().split(/\s+/);
      const text = rest.join(' ');
      const target = to.startsWith('#')
        ? Object.values(ws.channels).find((c) => c.kind === 'channel' && c.name === to.slice(1))
        : ((user) => user && dmWith(ws, user.id))(findMember(ws.id, to.replace(/^@/, '')));
      if (!target) return tell(`There is nobody called ${to || '…'} here.`);
      if (text) send(target.id, { text });
      return { after: { go: pathOf(target) } };
    }
    case 'invite': {
      const id = named();
      if (!id || id === ME) return tell(`There is nobody called ${args.trim() || '…'} here.`);
      addMembers(channelId, [id]);
      return { after: null };
    }
    case 'remove':
    case 'kick': {
      const id = named();
      if (!id || !channel.members.includes(id))
        return tell(`${args.trim() || 'Nobody'} is not in this channel.`);
      if (channel.all) return tell('Everybody who works here is in this channel.');
      removeMember(channelId, id);
      return { after: null };
    }
    case 'topic':
      setTopic(channelId, args);
      return { after: null };
    case 'rename': {
      const error = renameChannel(channelId, args);
      return error ? tell(error) : { after: null };
    }
    case 'mute':
      return tell(
        toggleMuted(ws.id, channelId)
          ? 'This conversation is muted.'
          : 'This conversation is no longer muted.'
      );
    case 'leave':
      if (channel.all) return tell('Everybody who works here is in this channel.');
      leaveChannel(channelId);
      return { after: { go: `/client/${ws.key}` } };
    case 'archive':
      if (channel.all) return tell('The channel everybody is in cannot be archived.');
      archive(channelId, true);
      return { after: null };
    case 'who':
      return tell(
        `In this channel: ${[ME, ...channel.members].map((id) => userOf(ws, id).name).join(', ')}${channel.more ? ` and ${channel.more.toLocaleString('en-US')} more` : ''}.`
      );
    case 'search':
      return { after: { go: `/client/${ws.key}/search?q=${encodeURIComponent(args.trim())}` } };
    case 'huddle':
      return { after: { huddle: true } };
    case 'shrug':
      send(channelId, { text: `${args} ¯\\_(ツ)_/¯`.trim() });
      return { after: null };
    default:
      return tell(`/${name} is not a valid command. Type / to see those that work.`);
  }
}

export const setStatus = (wsId: Id, status: { emoji: string; text: string; until?: Ms } | undefined): void =>
  void editWs(wsId, (w) => {
    if (status) w.me.status = status;
    else delete w.me.status;
  });
export function toggleMuted(wsId: Id, channelId: Id): boolean {
  const muted = wsOf(wsId)?.muted.includes(channelId);
  editWs(
    wsId,
    (w) => void (w.muted = muted ? w.muted.filter((id) => id !== channelId) : [...w.muted, channelId])
  );
  return !muted;
}
export function toggleStar(wsId: Id, channelId: Id): void {
  const on = wsOf(wsId)?.starred.includes(channelId);
  editWs(
    wsId,
    (w) => void (w.starred = on ? w.starred.filter((id) => id !== channelId) : [...w.starred, channelId])
  );
}

/* ------------------------------------------------------- finding -------------------------------------------------- */

export interface Found {
  message: Message;
  channel: Channel;
}
/** `from:@name`, `in:#channel`, `has:link|file|pin` and words, newest first. */
export function search(ws: Workspace, query: string, limit = 60): Found[] {
  let from: string | undefined;
  let inside: string | undefined;
  let has: string | undefined;
  const rest = query
    .replace(/\bfrom:@?([\w.]+)/i, (_, v: string) => ((from = v.toLowerCase()), ''))
    .replace(/\bin:#?([\w-]+)/i, (_, v: string) => ((inside = v.toLowerCase()), ''))
    .replace(/\bhas:(\w+)/i, (_, v: string) => ((has = v.toLowerCase()), ''))
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!rest.length && !from && !inside && !has) return [];
  return Object.values(ws.channels)
    .filter((c) => (c.joined || !c.private) && (!inside || nameOf(ws, c).toLowerCase().includes(inside)))
    .flatMap((channel) =>
      messagesIn(channel.id)
        .filter((m) => {
          if (m.kind !== 'text' || m.onlyMe) return false;
          const user = userOf(ws, m.by);
          if (from && !(from === 'me' ? m.by === ME : user.handle.includes(from))) return false;
          if (has === 'link' && !m.card && !/https?:/.test(m.text)) return false;
          if (has === 'file' && !m.files?.length) return false;
          if (has === 'pin' && !channel.pins.includes(m.id)) return false;
          const text =
            `${plain(m.text, ws)} ${m.card?.title ?? ''} ${m.card?.text ?? ''} ${m.files?.map((f) => f.name).join(' ') ?? ''} ${user.name}`.toLowerCase();
          return rest.every((word) => text.includes(word));
        })
        .map((message) => ({ message, channel }))
    )
    .sort((a, b) => b.message.at - a.message.at)
    .slice(0, limit);
}

export const startPlayer = (): Unsubscribe[] => [
  bus.on('notification.action', ({ item, action, text }) => {
    if (item.appId !== 'slack' || action !== 'reply' || !text?.trim() || !item.path) return;
    const [, channelId, thread] = /^\/client\/[^/]+\/([^/]+)(?:\/thread\/([^/?]+))?/.exec(item.path) ?? [];
    if (channelId && channelOf(channelId)) send(channelId, { text, thread });
  }),
  onTask('slack.send', ({ id }) => {
    const item = plans.get().scheduled[id];
    if (!item) return;
    plans.set((s) => void delete s.scheduled[id]);
    send(item.channelId, { text: item.text });
  }),
  onTask('slack.remind', ({ ws: wsId, channelId, messageId, text }) => {
    const ws = wsOf(wsId);
    const channel = channelOf(channelId);
    const message = channelId ? messageOf(channelId, messageId) : undefined;
    if (!ws || (!text && !message)) return;
    if (messageId)
      editWs(wsId, (w) => {
        const saved = w.saved.find((s) => s.messageId === messageId);
        if (saved) saved.reminded = true;
      });
    notify({
      appId: 'slack',
      title: 'Reminder',
      body: text ?? `${userOf(ws, message!.by).name}: ${preview(message!, ws)}`,
      path: channel ? pathOf(channel, message?.thread) : `/client/${ws.key}`,
      group: `slack:remind`
    });
  })
];
