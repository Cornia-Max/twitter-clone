import { z } from 'zod';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { converse, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { dismissNotifications, notify } from '@/world/comms';
import { officeOf } from '@/world/governments';
import { attentionOf } from '@/world/governments/voice';
import { warnOfKeys } from '@/world/hands';
import { lookUp } from '@/world/lookup';
import { inTalks, TOGETHER } from '@/world/partners';
import { noticeWallets, openPayRoom } from '@/world/pay';
import { look, saidWithout, shown } from '@/world/pictures';
import { withoutRole } from '@/world/player';
import { accountById, accountOfActor, actorOfAccount, meet, playerLine } from './accounts';
import { hasAccount, seekAccount } from './counts';
import { onClaudeTask } from './claude-task';
import { seePictures } from './pictures';
import { castLine, personOf } from './population';
import { postLine, postsBy, storedPost } from './posts';
import { chanceOfRead } from './dm-rules';
import { buzz } from './reputation';
import { dms, isMine, isSilenced, relationsOf, xSettings } from './state';
import type { Ability, PlannedAction, TranscriptLine } from '@/contracts/actors';
import type { Id, MediaItem, Ms, Unsubscribe } from '@/contracts/common';
import type { XConversation } from '@/contracts/social';
import type { Task, TaskMap } from '@/kernel/scheduler';
import type { ActResult, OutgoingMessage, StoredMessage } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** `looks`: how often they passed over it already. */
    'x.dm.answer': { conversationId: Id; looks?: number };
    'x.dm.seen': { conversationId: Id };
    'x.dm.typing': { conversationId: Id; byId: Id };
    'x.dm.deliver': {
      conversationId: Id;
      fromId: Id;
      text: string;
      media?: MediaItem[];
      reactTo?: Id;
      emoji?: string;
    };
    'x.dm.act': { conversationId: Id; actorId: Id; action: PlannedAction };
  }
}

export const conversationId = (accountId: Id, otherId: Id): Id => `dm_${accountId}_${otherId}`;
export const conversationOf = (id: Id): XConversation | undefined => dms.get().conversations[id];
export const messagesOf = (id: Id): StoredMessage[] =>
  dms.get().messages.filter((m) => m.conversationId === id);

const others = (conversation: XConversation): Id[] =>
  conversation.memberIds.filter((id) => id !== conversation.accountId);

/** Whether X offers the envelope button on a profile, and why not when somebody deep-links into a chat. */
export function canMessage(accountId: Id, toId: Id): ActResult {
  const to = accountById(toId);
  const from = accountById(accountId);
  const own = relationsOf(accountId);
  if (!to || !from) return { ok: false, message: 'This account doesn’t exist.' };
  if (own.blocked[toId])
    return { ok: false, message: `You blocked @${to.handle}. Unblock them to send a message.` };
  if (from.suspended) return { ok: false, message: 'Your account is suspended.' };
  const refused = {
    ok: false,
    message: `You can no longer send messages to this person.`
  } as const;
  const actor = actorOfAccount(to);
  if (to.suspended || actor?.relation.blockedPlayer) return refused;
  if (!to.isPlayer && actor?.simulatable === false)
    return {
      ok: false,
      message: `@${to.handle} is a real private person. This world only mirrors them, so nobody could answer in their name.`
    };
  if (!to.isPlayer && !actor) return { ok: false, message: `@${to.handle} can’t be messaged.` };
  // Whoever wrote first, or follows you, can always be answered.
  if (
    own.followers[toId] ||
    dms.get().messages.some((m) => m.fromId === toId && m.conversationId === conversationId(accountId, toId))
  )
    return { ok: true };
  // Here one may write to whoever governs, whatever the box on their real profile says.
  if (officeOf(actor)) return { ok: true };
  // And to a company: somebody there has the job of reading it.
  if (actor?.real && actor.kind === 'org') return { ok: true };
  if (to.dms === 'closed') return { ok: false, message: `@${to.handle} can’t be messaged.` };
  if (to.dms === 'verified' && from.verified === 'none')
    return {
      ok: false,
      message: `Only verified users can send direct message requests to @${to.handle}. Get verified to send them a message.`
    };
  return { ok: true };
}

/** Finds or opens the chat with somebody. */
export function startConversation(accountId: Id, toId: Id): XConversation {
  const id = conversationId(accountId, toId);
  const known = conversationOf(id);
  if (known) return known;
  const conversation: XConversation = {
    id,
    accountId,
    memberIds: [accountId, toId],
    request: false,
    muted: false,
    pinned: false,
    lastReadAt: clock.now()
  };
  dms.set((s) => void (s.conversations[id] = conversation));
  return conversation;
}

export function startGroup(accountId: Id, memberIds: Id[], name?: string): XConversation {
  const conversation: XConversation = {
    id: newId('dmg'),
    accountId,
    memberIds: [accountId, ...memberIds.filter((id) => id !== accountId)],
    name,
    request: false,
    muted: false,
    pinned: false,
    lastReadAt: clock.now()
  };
  dms.set((s) => void (s.conversations[conversation.id] = conversation));
  return conversation;
}

function addMessage(input: Omit<StoredMessage, 'id' | 'reactions'>): StoredMessage {
  const message: StoredMessage = { ...input, id: newId('xm'), reactions: [] };
  dms.set((s) => {
    // Late deliveries slot in where they belong.
    const index = s.messages.findLastIndex(({ at }) => at <= message.at);
    s.messages.splice(index + 1, 0, message);
  });
  return message;
}

/** `toId` is an account or an existing (group) conversation. Rejects with X's message when they cannot be written to. */
export async function sendMessage(input: OutgoingMessage): Promise<void> {
  const { accountId, toId } = input;
  const existing = conversationOf(toId);
  if (!existing) {
    const allowed = canMessage(accountId, toId);
    if (!allowed.ok) throw new Error(allowed.message);
  }
  const conversation = existing ?? startConversation(accountId, toId);
  const group = conversation.memberIds.length > 2;
  if (existing && !group) {
    const allowed = canMessage(conversation.accountId, others(conversation)[0]);
    if (!allowed.ok) throw new Error(allowed.message);
  }
  const text = input.text.trim().slice(0, 10_000);
  if (!text && !input.media?.length && !input.sharedPostId) return;
  const now = clock.now();
  addMessage({
    conversationId: conversation.id,
    fromId: conversation.accountId,
    text,
    media: input.media,
    sharedPostId: input.sharedPostId,
    replyToId: input.replyToId,
    at: now
  });
  warnOfKeys(text);
  const reading = others(conversation).map((id) => actorOfAccount(accountById(id))?.id ?? id);
  noticeWallets(text, {
    where: `X chat with ${others(conversation)
      .map((id) => accountById(id)?.name)
      .join(', ')}`,
    public: false,
    actorIds: reading,
    place: { app: 'x_dm', ref: conversation.id }
  });
  dms.set((s) => {
    s.conversations[conversation.id].request = false;
    s.conversations[conversation.id].lastReadAt = now;
  });
  // Several messages in a row are read, and answered, together.
  schedule(
    'x.dm.answer',
    { conversationId: conversation.id },
    { in: chaos.float(5, 14) * SECOND, key: `x.dm:${conversation.id}` }
  );
}

/** Business in a chat can end in a contract the other side really sends. */
const dealIn = (actorId: Id, transcript: TranscriptLine[]): Ability[] => {
  const deals = tryService('deals');
  return deals ? [deals.contractAbility({ actorId, transcript })] : [];
};

/** The latest pictures of a chat, its own and those of shared posts, are looked at before anybody answers them. */
const seeChat = (history: StoredMessage[]): Promise<void> => {
  const latest = history.slice(-4);
  return Promise.all([
    look(latest.flatMap(({ media }) => media ?? [])),
    seePictures(latest.map(({ sharedPostId }) => storedPost(sharedPostId)))
  ]).then(() => undefined);
};

export const lineOf = (message: StoredMessage, conversation: XConversation): TranscriptLine => {
  const shared = storedPost(message.sharedPostId);
  const answered = message.replyToId && dms.get().messages.find(({ id }) => id === message.replyToId);
  const extras = [
    answered && `[answering "${answered.text.slice(0, 80)}"]`,
    ...(message.media ?? []).map((item) => {
      const what = shown(item);
      return `[${item.kind}${what ? `: ${what}` : ''}]`;
    }),
    shared && `[shared post: ${postLine(shared, { limit: 240 })}]`
  ].filter(Boolean);
  return {
    from: isMine(message.fromId) ? 'player' : conversation.memberIds.length > 2 ? 'other' : 'actor',
    name: accountById(message.fromId)?.name,
    text: [message.text, ...extras].filter(Boolean).join(' '),
    at: message.at
  };
};

/** What people have decided to write in a chat but have not sent yet. */
const unsentIn = (id: Id): Task<TaskMap['x.dm.deliver']>[] =>
  pendingTasks('x.dm.deliver')
    .filter(({ payload }) => payload.conversationId === id && payload.text)
    .sort((a, b) => a.at - b.at);

/** Whoever is written to again before they answered thinks again: the new answer takes the place of the old one. */
function holdBack(id: Id, unsent = unsentIn(id)): { firstAt: Ms; putBack: () => void } {
  const typing = pendingTasks('x.dm.typing').filter(({ payload }) => payload.conversationId === id);
  for (const task of [...unsent, ...typing]) cancelTask(task.id);
  dms.set((s) => void delete s.conversations[id]?.typingId);
  return {
    firstAt: unsent[0]?.at ?? Number.POSITIVE_INFINITY,
    putBack: () => {
      for (const { payload, at } of unsent) schedule('x.dm.deliver', payload, { at });
      for (const { payload, at } of typing) schedule('x.dm.typing', payload, { at });
    }
  };
}

const thinking = new Set<Id>();

/** `happened`: something only `actorId` knows, from their own phone. */
async function answer(
  id: Id,
  at: Ms,
  happened?: string,
  actorId?: Id,
  looks = 0
): Promise<void | { retryIn: Ms }> {
  if (thinking.has(id)) return { retryIn: 5 * SECOND };
  thinking.add(id);
  try {
    await decideAnswer(id, at, happened, actorId, looks);
  } finally {
    thinking.delete(id);
  }
}

/** How long until somebody who passed over a message goes through their requests again. After the last time it stays there. */
const NEXT_LOOK: [from: Ms, to: Ms][] = [
  [1.5 * HOUR, 7 * HOUR],
  [14 * HOUR, 30 * HOUR],
  [2 * DAY, 5 * DAY]
];

async function decideAnswer(id: Id, at: Ms, happened?: string, knows?: Id, looks = 0): Promise<void> {
  const conversation = conversationOf(id);
  const history = messagesOf(id);
  const last = history.at(-1);
  if (!conversation || !last || (!isMine(last.fromId) && !happened)) return;
  if (conversation.memberIds.length > 2) {
    const [one] = others(conversation).filter((it) => actorOfAccount(accountById(it))?.id === knows);
    const who = accountById(one)?.handle;
    return answerInGroup(
      conversation,
      history,
      at,
      happened && who
        ? `Only @${who} knows this, from their own phone: ${happened} They may say something about it, or not.`
        : ''
    );
  }

  const account = accountById(others(conversation)[0]);
  const actor = account && meet(account);
  const author = accountById(conversation.accountId);
  if (!account || !actor?.simulatable || !author) return;
  const accepted = history.some((m) => m.fromId === account.id);
  const own = relationsOf(author.id);
  const chance = chanceOfRead({
    accepted,
    follows: !!own.followers[account.id],
    reach: account.followers,
    kind: actor.kind,
    familiarity: actor.relation.familiarity,
    sentiment: actor.relation.sentiment,
    playerFollowers: author.followers,
    playerVerified: author.verified !== 'none',
    buzz: buzz()
  });
  const unsent = unsentIn(id);
  const office = officeOf(actor);
  // It stays an unopened request for now, the way most messages to famous accounts do.
  // A proposal lies on the desk of whoever decides about such things, and they say themselves whether it is worth a word.
  const offered = actor.real && actor.kind === 'org' && TOGETHER.test(last.text);
  if (!happened && !unsent.length && !office && !offered && !inTalks(actor.id) && !chaos.chance(chance)) {
    const next = NEXT_LOOK[looks];
    if (next)
      schedule(
        'x.dm.answer',
        { conversationId: id, looks: looks + 1 },
        { in: chaos.float(...next), key: `x.dm:${id}` }
      );
    return;
  }

  const recent = postsBy(author.id).slice(0, 3);
  const draft = unsent.length
    ? ` You were about to send this and have not yet: ${unsent.map(({ payload }) => `"${payload.text}"`).join(' / ')}. What you answer now is sent in its place.`
    : '';
  await seeChat(history);
  const { firstAt, putBack } = holdBack(id, unsent);
  const transcript = history.map((m) => lineOf(m, conversation));
  let reply: Awaited<ReturnType<typeof converse>>;
  try {
    reply = await converse({
      actorId: actor.id,
      channel: 'x_dm',
      transcript,
      place: { app: 'x_dm', ref: id },
      // A government gives nothing by private contract: it orders, invites and puts out to tender.
      abilities: office ? [] : dealIn(actor.id, transcript),
      // The bar is lower than in reality: whoever governs answers somebody new, and stops when it bores them.
      mustReply: !!office && history.filter((m) => m.fromId === author.id).length <= 3,
      theirJob: !!office,
      situation: `${office ? `${attentionOf(office, 'dm', transcript)} ` : ''}${happened ? `${happened} ` : ''}${accepted ? 'You two have written before.' : 'This is a message request from someone you have never written with.'} Their X profile: ${playerLine(author)}.${recent.length ? ` Their latest posts: ${recent.map((p) => `"${p.text.replace(/\s+/g, ' ').slice(0, 120)}"`).join(' / ')}` : ''}${draft}`
    });
  } catch (error) {
    putBack();
    throw error;
  }
  if (!reply.messages.length && reply.decision !== 'block') putBack();
  const now = Math.max(at, clock.now());
  const delay = Math.max(8 * SECOND, Math.min(reply.delayMs, firstAt - now));
  schedule('x.dm.seen', { conversationId: id }, { at: now + delay * chaos.float(0.3, 0.8) });
  if (reply.reaction)
    schedule(
      'x.dm.deliver',
      { conversationId: id, fromId: account.id, text: '', reactTo: last.id, emoji: reply.reaction },
      { at: now + delay * 0.85 }
    );
  deliver(id, account.id, reply.messages, now + delay);
  for (const action of reply.actions ?? [])
    schedule(
      'x.dm.act',
      { conversationId: id, actorId: actor.id, action },
      { at: now + delay + 20 * SECOND }
    );
}

/** Types, sends, types again: every message takes as long as a thumb needs. */
export function deliver(id: Id, fromId: Id, messages: string[], start: Ms, media?: MediaItem[]): void {
  let at = start;
  for (const [i, said] of messages.entries()) {
    const text = withoutRole(said);
    const typing = clamp(text.length * 55, 1800, 14_000);
    if (at > start) at += typing;
    schedule('x.dm.typing', { conversationId: id, byId: fromId }, { at: at - typing });
    // Pictures come with the last words.
    const last = i === messages.length - 1 && media?.length ? { media } : {};
    schedule('x.dm.deliver', { conversationId: id, fromId, text, ...last }, { at });
    at += 1500;
  }
}

const GROUP_SYSTEM = `You write what the members of a group chat on X answer to the latest messages. Everyone is themselves. Often one or two people answer, sometimes nobody; they talk to each other too. Short, casual, chat rhythm.
seconds: 5 to 3600, how long after the last message each one is sent, increasing.`;

async function answerInGroup(
  conversation: XConversation,
  history: StoredMessage[],
  at: Ms,
  happened = ''
): Promise<void> {
  const people = new Map(
    others(conversation).flatMap((id) => {
      const account = accountById(id);
      const actor = account && meet(account);
      return account && actor?.simulatable ? [[account.handle, { account, actor }] as const] : [];
    })
  );
  if (!people.size) return;
  const Chat = z.object({
    messages: z
      .array(
        z.object({
          by: z.enum([...people.keys()] as [string, ...string[]]),
          text: z.string(),
          seconds: z.number()
        })
      )
      .describe('0 to 4 messages')
  });
  await seeChat(history);
  const facts = await lookUp({
    who: { name: 'A group chat on X', about: `${people.size} people who know each other` },
    talk: conversation.id,
    transcript: history.slice(-6).map((m) => lineOf(m, conversation))
  });
  const unsent = unsentIn(conversation.id);
  const { putBack } = holdBack(conversation.id, unsent);
  let reply: z.infer<typeof Chat>;
  try {
    reply = await brain.json({
      task: 'x.group',
      lane: 'react',
      system: GROUP_SYSTEM,
      prompt: `${worldBrief({ news: 3 })}\n<members>\n${[...people].map(([handle, { actor }]) => castLine(actor, handle)).join('\n')}\n</members>\n<chat name="${conversation.name ?? ''}">\n${history
        .slice(-25)
        .map((m) => lineOf(m, conversation))
        .map((line) => `${line.from === 'player' ? `${line.name} (the player)` : line.name}: ${line.text}`)
        .join(
          '\n'
        )}\n</chat>${unsent.length ? `\n<being_typed>\nNot sent yet; what you write is sent in its place.\n${unsent.map(({ payload }) => `${accountById(payload.fromId)?.name}: ${payload.text}`).join('\n')}\n</being_typed>` : ''}${happened && `\n<happened>\n${happened}\n</happened>`}${facts && `\n${facts}`}${history.length ? `\n${saidWithout(lineOf(history.at(-1)!, conversation).text)}` : ''}`,
      schema: Chat,
      maxTokens: 2500
    });
  } catch (error) {
    putBack();
    throw error;
  }
  if (!reply.messages.length) putBack();
  const now = Math.max(at, clock.now());
  schedule('x.dm.seen', { conversationId: conversation.id }, { at: now + 4 * SECOND });
  let when = now;
  for (const { by, text, seconds } of reply.messages.slice(0, 5)) {
    const member = people.get(by);
    if (!member || !text.trim()) continue;
    when = Math.max(when + 5 * SECOND, now + clamp(seconds, 5, 3600) * SECOND);
    deliver(conversation.id, member.account.id, [text], when);
    noteAbout(member.actor.id, null, 0.3, 1);
  }
}

/** Somebody writes to the player first. Lands in requests unless the player follows them. */
function writeToPlayer(accountId: Id, actorId: Id, text: string, at: Ms): void {
  const actor = personOf(actorId);
  const player = accountById(accountId);
  if (!actor || !player || xSettings.get().dmsFrom === 'nobody') return;
  if (!hasAccount(actor)) {
    void seekAccount(actor).then((found) => found && writeToPlayer(accountId, actorId, text, at));
    return;
  }
  const account = accountOfActor(actor);
  if (isSilenced(account) || (xSettings.get().dmsFrom === 'verified' && account.verified === 'none')) return;
  const conversation =
    conversationOf(conversationId(accountId, account.id)) ?? startConversation(accountId, account.id);
  if (!messagesOf(conversation.id).length)
    dms.set((s) => {
      s.conversations[conversation.id].request = !relationsOf(accountId).following[account.id];
      s.conversations[conversation.id].lastReadAt = 0;
    });
  schedule('x.dm.deliver', { conversationId: conversation.id, fromId: account.id, text }, { at });
}

export function markRead(id: Id): void {
  const conversation = conversationOf(id);
  const last = messagesOf(id).at(-1);
  if (!conversation || !last || conversation.lastReadAt >= last.at) return;
  dms.set((s) => void (s.conversations[id].lastReadAt = clock.now()));
  dismissNotifications((n) => n.group === `x:dm:${id}`);
}

export const acceptRequest = (id: Id): void =>
  dms.set((s) => {
    if (s.conversations[id]) s.conversations[id].request = false;
  });
export function deleteConversation(id: Id): void {
  dms.set((s) => {
    delete s.conversations[id];
    s.messages = s.messages.filter((m) => m.conversationId !== id);
  });
}
export const setConversation = (
  id: Id,
  patch: Partial<Pick<XConversation, 'muted' | 'pinned' | 'name'>>
): void =>
  dms.set((s) => {
    if (s.conversations[id]) Object.assign(s.conversations[id], patch);
  });
export const deleteMessage = (messageId: Id): void =>
  dms.set((s) => void (s.messages = s.messages.filter((m) => m.id !== messageId)));

/** Tapping the same emoji again takes it back. */
export function reactToMessage(messageId: Id, emoji: string, byId: Id): void {
  dms.set((s) => {
    const message = s.messages.find((m) => m.id === messageId);
    if (!message) return;
    const had = message.reactions.some((r) => r.byId === byId && r.emoji === emoji);
    message.reactions = message.reactions.filter((r) => r.byId !== byId);
    if (!had) message.reactions.push({ emoji, byId });
  });
}

export function unreadIn(conversation: XConversation): number {
  return dms
    .get()
    .messages.filter(
      (m) =>
        m.conversationId === conversation.id &&
        m.fromId !== conversation.accountId &&
        m.at > conversation.lastReadAt
    ).length;
}

function announce(conversation: XConversation, fromId: Id, body: string, at: Ms): void {
  if (conversation.muted || !xSettings.get().push.messages) return;
  const from = accountById(fromId);
  // On the lock screen too: a real name over words it never wrote.
  const name = from && (from.provenance === 'mirrored' ? `${from.name} (simulated)` : from.name);
  notify({
    appId: 'x',
    title: conversation.name ? `${name} in ${conversation.name}` : (name ?? 'X'),
    body: conversation.request ? 'sent you a message request' : body,
    path: `/messages/${conversation.id}`,
    avatarUrl: from?.avatarUrl || undefined,
    group: `x:dm:${conversation.id}`,
    at
  });
}

export const startDms = (): Unsubscribe[] => [
  bus.on('x.stranger', ({ accountId, actorId, text, at }) => writeToPlayer(accountId, actorId, text, at)),
  openPayRoom('x_dm', ({ ref, happened, actorId }) => answer(ref, clock.now(), happened, actorId)),
  onClaudeTask('x.dm.answer', ({ conversationId: id, looks }, at) =>
    answer(id, at, undefined, undefined, looks)
  ),
  onTask('x.dm.act', async ({ conversationId: id, actorId, action }) => {
    const conversation = conversationOf(id);
    const transcript = conversation ? messagesOf(id).map((m) => lineOf(m, conversation)) : [];
    const ability = dealIn(actorId, transcript).find((a) => a.id === action.abilityId);
    if (ability && (ability.allow?.(action.args) ?? true) === true) await ability.run(action.args);
  }),
  onTask('x.dm.seen', ({ conversationId: id }, task) =>
    dms.set((s) => {
      for (const m of s.messages)
        if (m.conversationId === id && m.fromId === s.conversations[id]?.accountId && m.at <= task.at)
          m.seenAt ??= task.at;
    })
  ),
  onTask('x.dm.typing', ({ conversationId: id, byId }) =>
    dms.set((s) => {
      if (s.conversations[id]) s.conversations[id].typingId = byId;
    })
  ),
  onTask('x.dm.deliver', ({ conversationId: id, fromId, text, media, reactTo, emoji }, task) => {
    const conversation = conversationOf(id);
    if (!conversation || relationsOf(conversation.accountId).blocked[fromId]) return;
    if (reactTo && emoji) {
      reactToMessage(reactTo, emoji, fromId);
      announce(conversation, fromId, `Reacted ${emoji} to your message`, task.at);
      return;
    }
    dms.set((s) => {
      delete s.conversations[id].typingId;
      for (const m of s.messages)
        if (m.conversationId === id && m.fromId === conversation.accountId && m.at <= task.at)
          m.seenAt ??= task.at;
    });
    addMessage({ conversationId: id, fromId, text, ...(media && { media }), at: task.at });
    announce(conversation, fromId, text || 'Sent a photo', task.at);
    bus.emit('x.dm.received', { conversationId: id });
  })
];
