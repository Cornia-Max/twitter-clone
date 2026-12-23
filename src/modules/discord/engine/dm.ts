import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { restrictAccount } from '@/world/accounts';
import { actorCard, actors, converse, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { notify } from '@/world/comms';
import { openPayRoom } from '@/world/pay';
import { dmAbilities, dmTranscript } from './acts';
import { planBurst } from './burst';
import { dmWith, othersIn, relationTo, setRelation, sharedServers, takesDms } from './dms';
import { clyde, showTyping } from './messages';
import { actorOf, employeeOf, isAround, keepActor, onShift, presenceOf, userOf } from './people';
import { playerHandle, seeFiles } from './prompt';
import { account, channelOf, guilds, me, messagesIn, myId, serverOf, setMe } from './state';
import { dropUnsaid, emojiOnly, enqueue, talkSoon } from './talk';
import type { PayRoom } from '@/world/pay';
import type { Message, UserId } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

const UNREACHABLE =
  "Your message could not be delivered. This is usually because you don't share a server with the recipient or the recipient is only accepting direct messages from friends.";

/** Strangers written to within the hour before Discord steps in. */
const COLD_LIMIT = 25;

function countCold(userId: UserId, channelId: Id): void {
  if (relationTo(userId) === 'friend' || messagesIn(channelId).some(({ authorId }) => authorId === userId))
    return;
  const now = clock.now();
  if (
    messagesIn(channelId).filter(({ authorId, kind }) => authorId === myId() && kind === 'text').length !== 1
  )
    return;
  setMe((m) => void (m.coldDms = [...m.coldDms.filter((at) => now - at < HOUR), now]));
  const login = account();
  if (login && me().coldDms.length > COLD_LIMIT)
    restrictAccount(login.id, {
      kind: 'limited',
      reason: `You sent direct messages to more than ${COLD_LIMIT} people you have no connection with within an hour. This looks like spam.`,
      until: now + 24 * HOUR,
      label: 'Discord',
      contact: 'support@discord.com'
    });
}

function onPlayerDm(message: Message): void {
  const channel = channelOf(message.channelId);
  if (channel?.kind !== 'dm') return;
  const [other] = othersIn(channel);
  const actor = getActor(other);
  if (!actor) return;
  if (relationTo(other) === 'blocked' || actor.relation.blockedPlayer || !takesDms(other)) {
    clyde(channel.id, UNREACHABLE);
    return;
  }
  countCold(other, channel.id);
  dropUnsaid(channel.id);
  schedule(
    'discord.dm',
    { channelId: channel.id },
    { in: chaos.float(2.5, 5) * SECOND, key: `discord:dm:${channel.id}` }
  );
}

/** What they know about how they know each other. */
function situation(actorId: UserId): string {
  const shared = sharedServers(actorId).flatMap((id) => serverOf(id)?.name ?? []);
  const employee = employeeOf(actorId);
  const actor = getActor(actorId);
  const relation = relationTo(actorId);
  return [
    `The player (${playerHandle()} on Discord) wrote you a direct message on Discord.`,
    employee
      ? `You work for the player as ${employee.title}. ${actor && onShift(actor, clock.now()) ? 'You are at work right now.' : 'You are off work right now.'}${employee.currentTask ? ` Your current task: ${employee.currentTask}.` : ''}`
      : '',
    relation === 'friend' ? 'You are friends on Discord.' : '',
    shared.length
      ? `You share the server${shared.length > 1 ? 's' : ''} ${shared.map((name) => `"${name}"`).join(', ')}.`
      : '',
    `Your status: ${presenceOf(actorId)}.`,
    'Chat style: short messages, like on Discord. Discord formatting works: `code`, ```blocks```, **bold**.'
  ]
    .filter(Boolean)
    .join(' ');
}

/** `happened`: what they just found out, when it is not the player's message that makes them write. */
async function answerDm(channelId: Id, happened?: string): Promise<void> {
  const channel = channelOf(channelId);
  if (!channel) return;
  const [actorId] = othersIn(channel);
  await seeFiles(channelId);
  const transcript = dmTranscript(channelId);
  const last = messagesIn(channelId).findLast(({ authorId }) => authorId === myId());
  if (!last && !happened) return;
  const now = clock.now();
  const live = messagesIn(channelId).some(
    ({ authorId, at }) => authorId === actorId && now - at < 8 * MINUTE
  );
  const around = isAround(actorId, now);
  if (live && around) showTyping(channelId, actorId, 15 * SECOND);
  const employee = employeeOf(actorId);
  const result = await converse({
    actorId,
    channel: 'discord_dm',
    transcript,
    situation: happened
      ? `${situation(actorId)}\n${happened}\nWhether you write anything about it now is up to you. What was said before was answered already.`
      : situation(actorId),
    mustReply: !!employee && !happened,
    place: { app: 'discord', ref: channelId },
    abilities: dmAbilities(actorId, channelId)
  });
  // Someone in the middle of a chat with you answers now, whatever they had planned.
  const delay =
    live && around
      ? Math.min(result.delayMs, 12 * SECOND)
      : employee && around
        ? Math.min(result.delayMs, 10 * MINUTE)
        : result.delayMs;
  const start = clock.now() + delay;
  const reaction = result.reaction && emojiOnly(result.reaction, undefined);
  const plan = planBurst({
    lines: result.messages.map((text, i) => ({
      waitSec: i ? chaos.float(0.5, 4) : 0,
      message: {
        id: newId('msg'),
        channelId,
        authorId: actorId,
        at: 0,
        kind: 'text' as const,
        text,
        provenance: getActor(actorId)?.real ? ('simulated' as const) : ('fictional' as const)
      }
    })),
    reactions: reaction && last ? [{ messageId: last.id, byId: actorId, emoji: reaction }] : [],
    start,
    sentAt: () => last?.at ?? 0
  });
  const end = plan.at(-1)?.at ?? start;
  for (const { abilityId, args } of result.actions ?? [])
    plan.push({ type: 'act', at: end, actorId, act: abilityId, args: { ...args } });
  enqueue(channelId, plan);
}

/* ------------------------------------------------------- friends -------------------------------------------------- */

/** Finds someone by username among everybody the player could have come across. */
export function findUser(username: string): UserId | undefined {
  const wanted = username.trim().replace(/^@/, '').toLowerCase();
  if (!wanted) return undefined;
  const known = Object.keys(actors.get().byId);
  const met = Object.values(guilds.get().servers).flatMap(({ members }) => Object.keys(members));
  return [...new Set([...known, ...met])].find(
    (id) => id !== myId() && userOf(id).username.toLowerCase() === wanted && actorOf(id)
  );
}

export type FriendResult = 'sent' | 'accepted' | 'unknown' | 'self' | 'already' | 'refused';
export function requestFriend(username: string): FriendResult {
  if (username.trim().replace(/^@/, '').toLowerCase() === playerHandle().toLowerCase()) return 'self';
  const userId = findUser(username);
  if (!userId) return 'unknown';
  return befriend(userId);
}
export function befriend(userId: UserId): FriendResult {
  const relation = relationTo(userId);
  if (relation === 'friend') return 'already';
  if (relation === 'incoming') {
    acceptFriend(userId);
    return 'accepted';
  }
  const actor = keepActor(userId);
  if (!actor?.simulatable || actor.relation.blockedPlayer) return 'refused';
  setRelation(userId, 'outgoing');
  const soon = isAround(userId) ? chaos.float(0.4, 12) * MINUTE : chaos.float(1, 10) * HOUR;
  schedule('discord.friend', { accountId: myId(), userId }, { in: soon, key: `discord:friend:${userId}` });
  return 'sent';
}
export function acceptFriend(userId: UserId): void {
  keepActor(userId);
  setRelation(userId, 'friend');
  noteAbout(userId, 'The player accepted their friend request on Discord.', 6, 8);
}
export function unfriend(userId: UserId): void {
  const was = relationTo(userId);
  setRelation(userId, null);
  if (was === 'friend') noteAbout(userId, 'The player removed them as a friend on Discord.', -6);
}
export function blockUser(userId: UserId): void {
  setRelation(userId, 'blocked');
  keepActor(userId);
}

const Decision = z.object({
  accept: z.boolean(),
  message: z.string().nullable().describe('something they write right after accepting; null for most people')
});
const FRIEND_SYSTEM = `Someone on Discord got a friend request from the player. Decide as that person whether they accept. People accept those they have talked with, share interests with or are curious about; they leave requests from complete strangers alone unless the profile gives them a reason. Most accept silently.`;

async function decideFriend({ accountId, userId }: { accountId: UserId; userId: UserId }): Promise<void> {
  const actor = getActor(userId);
  if (!actor || me().relations[userId]?.kind !== 'outgoing' || accountId !== myId()) return;
  const shared = sharedServers(userId).flatMap((id) => serverOf(id)?.name ?? []);
  const { bio } = me();
  const { accept, message } = await brain.json({
    task: 'discord.friend',
    lane: 'react',
    system: FRIEND_SYSTEM,
    prompt: [
      worldBrief({ news: 0 }),
      `<you>\n${actorCard(actor)}\n</you>`,
      shared.length ? `Servers you share: ${shared.join(', ')}.` : 'You share no server.',
      `<profile>\n${playerHandle()}\n${bio || '(no bio)'}\n</profile>`
    ].join('\n'),
    schema: Decision
  });
  if (!accept) return;
  setRelation(userId, 'friend', accountId);
  const { name, avatarUrl } = userOf(userId);
  notify({
    appId: 'discord',
    title: name,
    body: `${name} accepted your friend request.`,
    path: `/channels/@me/actor/${encodeURIComponent(userId)}`,
    avatarUrl,
    group: 'discord:friends'
  });
  if (message?.trim()) say(userId, message.trim());
}

/** Someone writes to the player on their own. */
export function say(actorId: UserId, text: string, at: Ms = clock.now()): Id {
  keepActor(actorId);
  const channel = dmWith(actorId);
  const message: Message = {
    id: newId('msg'),
    channelId: channel.id,
    authorId: actorId,
    at: 0,
    kind: 'text',
    text,
    provenance: getActor(actorId)?.real ? 'simulated' : 'fictional'
  };
  enqueue(channel.id, planBurst({ lines: [{ waitSec: 4, message }], reactions: [], start: at }));
  return channel.id;
}

/** Money arrived, or something else a person learns by themselves: they may write about it where it was talked about. */
const onMoney: PayRoom = ({ actorId, ref, happened }) => {
  const channel = channelOf(ref);
  if (!channel) return;
  if (channel.kind === 'dm') return answerDm(ref, happened);
  talkSoon(ref, {
    about: [actorId],
    cause: `Only ${userOf(actorId).username} knows this, from their own phone: ${happened} They may say something about it here, or not.`
  });
};

export function startDms(): Unsubscribe[] {
  return [
    openPayRoom('discord', onMoney),
    bus.on('discord.message', (message) => {
      if (message.authorId === myId() && message.kind === 'text') onPlayerDm(message);
    }),
    onTask('discord.dm', async ({ channelId, attempts = 0 }) => {
      if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
      try {
        await answerDm(channelId);
      } catch (error) {
        if (error instanceof BrainError && attempts < 8)
          return {
            retryIn: error.problem === 'rate_limited' || error.problem === 'network' ? MINUTE : 20 * MINUTE
          };
        throw error;
      }
    }),
    onTask('discord.friend', async (payload) => {
      if (!brainAvailable('react')) return { retryIn: HOUR };
      try {
        await decideFriend(payload);
      } catch (error) {
        if (error instanceof BrainError) return { retryIn: HOUR };
        throw error;
      }
    })
  ];
}
