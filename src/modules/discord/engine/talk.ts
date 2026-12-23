import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { cancelTask, onTask, pendingTasks, schedule, squeeze } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { keepPace } from '@/world/pace';
import {
  askForMoney,
  canBePaid,
  harmless,
  isKnownAccount,
  meansOf,
  rememberPlace,
  showBalance,
  waysOf
} from '@/world/pay';
import { usd } from '@/world/money';
import { atComputer, didLately, employerOf, inOneSitting, jobNow, WHAT_HANDS_DO } from '@/world/hands';
import { overlap } from '@/world/journal';
import { withoutRole } from '@/world/player';
import { knownBy, lookUp } from '@/world/lookup';
import { settings } from '@/world/settings';
import { runPlannedAct } from './acts';
import { missed, tellDays } from './away';
import { planBurst, takeDue } from './burst';
import { markOlder } from './catalogue';
import { factsFor, newsEmbed, newsFor } from './facts';
import { linksIn } from './markdown';
import {
  addEmbeds,
  deleteMessage,
  insertMessages,
  isBlocked,
  receive,
  showTyping,
  toggleReaction
} from './messages';
import { workingIn } from './hands';
import { employeeOf, isAround, keepActor, localTime, nameIn, userOf, zoneOf } from './people';
import { permissionsIn } from './permissions';
import {
  CHAT_SYSTEM,
  HISTORY_SYSTEM,
  lineText,
  personLine,
  placeText,
  saidEarlier,
  speakersFor,
  seeFiles,
  transcriptOf,
  wordless
} from './prompt';
import { resolveText } from './resolve-text';
import { createThread, moderate, threadsOf } from './servers';
import { othersIn, relationTo, setRelation } from './dms';
import { notify } from '@/world/comms';
import { channelOf, live, messageOf, messagesIn, myId, serverOf, setServer, talk } from './state';
import type { DraftLine, DraftReaction, ModAction, Planned } from './burst';
import type { NewsFact } from './facts';
import type { Channel, Message, Server, UserId } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Lane } from '@/brain';

const SKILLS = [
  'ml-research',
  'data',
  'infra',
  'frontend',
  'design',
  'sales',
  'marketing',
  'support',
  'legal',
  'finance'
] as const;
const some = <T extends string>(items: T[]): [T, ...T[]] => items as [T, ...T[]];

/* ----------------------------------------------------- delivering ------------------------------------------------- */

const setDelivery = (channelId: Id): void => {
  const next = talk.get().pending[channelId]?.[0];
  if (next) schedule('discord.deliver', { channelId }, { at: next.at, key: `discord:deliver:${channelId}` });
  else cancelTask(`discord:deliver:${channelId}`);
};

/** Queues what people are going to do, in order of time. */
export function enqueue(channelId: Id, plan: Planned[]): void {
  if (!plan.length) return;
  talk.set((s) => {
    s.pending[channelId] = [...(s.pending[channelId] ?? []), ...plan]
      .sort((a, b) => a.at - b.at)
      .slice(0, 80);
  });
  setDelivery(channelId);
}
/** The subject changed: whoever is already typing finishes, the rest is thought over again. */
export function dropUnsaid(channelId: Id, now: Ms = clock.now()): void {
  if (!talk.get().pending[channelId]?.length) return;
  talk.set((s) => {
    s.pending[channelId] = s.pending[channelId].filter(
      (item) => item.type === 'act' || (item.type === 'say' && item.typingFrom <= now)
    );
  });
  setDelivery(channelId);
}

/** They speak from their desk now: what they were still going to say here is out of date. */
export function takeBack(channelId: Id, authorId: UserId): void {
  if (!talk.get().pending[channelId]?.length) return;
  talk.set((s) => {
    s.pending[channelId] = s.pending[channelId].filter(
      (item) => item.type !== 'say' || item.message.authorId !== authorId
    );
  });
  setDelivery(channelId);
}

const LATER = 'discord:later:';

/** The player wants quick answers: what is planned here comes within that time, and whoever is asleep wakes up. */
function hasten(within: Ms): void {
  const now = clock.now();
  for (const [channelId, plan] of Object.entries(talk.get().pending)) {
    const moments = squeeze(
      plan.map(({ at }) => at),
      within,
      now
    );
    if (!moments) continue;
    talk.set((s) => {
      s.pending[channelId].forEach((item, i) => {
        const sooner = item.at - moments[i];
        item.at = moments[i];
        if (item.type !== 'say') return;
        item.typingFrom -= sooner;
        item.message.at = moments[i];
      });
    });
    setDelivery(channelId);
  }
  for (const { id, key, payload, at } of pendingTasks('discord.talk')) {
    if (!key?.startsWith(LATER) || at <= now + Math.max(within, 5 * SECOND)) continue;
    cancelTask(id);
    schedule('discord.talk', payload, { in: Math.max(within, 5 * SECOND), key });
  }
}

function carryOut(channelId: Id, item: Planned): void {
  if (item.type === 'say') {
    if (isBlocked(item.message)) return;
    const message = receive(item.message);
    void addEmbeds(message);
  } else if (item.type === 'react') toggleReaction(channelId, item.messageId, item.emoji, item.byId, 'add');
  else if (item.type === 'act') void runPlannedAct(channelId, item);
  else {
    const channel = channelOf(channelId);
    const target = messageOf(channelId, item.messageId);
    if (!channel?.serverId || !target) return;
    if (item.action === 'delete') deleteMessage(channelId, target.id);
    else {
      if (item.action !== 'timeout') deleteMessage(channelId, target.id);
      moderate(channel.serverId, target.authorId, item.action, {
        reason: item.reason,
        byId: item.byId,
        forMs: 10 * MINUTE
      });
    }
  }
}

function deliver(channelId: Id): void {
  if (!channelOf(channelId)) return;
  const { due, rest } = takeDue(talk.get().pending[channelId] ?? [], clock.now());
  talk.set((s) => {
    if (rest.length) s.pending[channelId] = rest;
    else delete s.pending[channelId];
  });
  for (const item of due) carryOut(channelId, item);
  setDelivery(channelId);
}

/* --------------------------------------------------- asking Claude ------------------------------------------------ */

const base = (handles: string[], lines: string) => ({
  lines: z
    .array(
      z.object({
        by: z.enum(some(handles)),
        text: z.string(),
        replyTo: z
          .number()
          .nullable()
          .describe('number of the message this is a direct reply to, usually null'),
        wait: z.number().describe('seconds, 2 to 900')
      })
    )
    .describe(lines),
  reactions: z
    .array(z.object({ by: z.enum(some(handles)), to: z.number(), emoji: z.string().describe('one emoji') }))
    .describe('0 to 4'),
  memory: z
    .array(
      z.object({ by: z.enum(some(handles)), note: z.string(), feeling: z.number().describe('-10 to 10') })
    )
    .describe('0 to 2, usually empty')
});
const workPart = (handles: string[]) => ({
  work: z
    .array(
      z.object({
        by: z.enum(some(handles)),
        title: z.string().describe('3 to 8 words'),
        detail: z.string().describe('what exactly is to be delivered'),
        skill: z.enum(SKILLS)
      })
    )
    .describe(
      'One entry for each person who says in their message above that they will write, make or change something the player wants: this is what makes them really do it, without it nothing ever comes. Work of the coming hours or days that ends in a document, a changed version of one they handed over before included; what is done at a computer in one sitting goes into computer. Empty for small talk, for what they answer on the spot and for work <work> lists as in the works. Whoever got what their stuck work was waiting for goes on with it: an entry with the same title, and the answer in detail.'
    )
});
const moderationPart = (moderators: string[]) => ({
  moderation: z
    .array(
      z.object({
        by: z.enum(some(moderators)),
        action: z.enum(['delete', 'timeout', 'kick', 'ban']),
        message: z.number().describe('number of the offending message'),
        reason: z.string()
      })
    )
    .describe('usually empty. What a moderator does about a message that breaks the rules.')
});

const deedPart = (handles: string[]) => ({
  deeds: z
    .array(
      z.object({
        by: z.enum(some(handles)),
        what: z.string().describe('one sentence: what they do, to whom, why')
      })
    )
    .describe(
      'almost always empty. Something of consequence a person now goes and does outside this chat because of it: writes to a journalist, resigns, reports the server, sends money. Never chat, plans or ordinary work.'
    )
});

const computerPart = (handles: string[]) => ({
  computer: z
    .array(
      z.object({
        by: z.enum(some(handles)),
        what: z
          .string()
          .describe(
            'what exactly they set out to do, with every name, address and wish from the chat that it takes'
          ),
        minutes: z
          .number()
          .describe(
            'in how many minutes they start: 0 for right away. Whoever names another time above ("tonight", "at 8", "tomorrow after work") gets the minutes from now until then, and it is done at that time'
          )
      })
    )
    .describe(
      `empty in ordinary chat, hardly ever more than one. Somebody who now goes to ${WHAT_HANDS_DO}. Anybody present can: whoever feels addressed, knows the thing, or wants to show off. When the player asks the channel to test, look at or fix something and says where it is, one of them who has a reason to simply goes and does it instead of asking back; if none of them has a reason, nobody does.`
    )
});

const payPart = (sellers: Actor[]) => ({
  pay: z
    .array(
      z.object({
        by: z.enum(some(sellers.map(({ id }) => userOf(id).username))),
        way: z.enum(['zelle', 'paypal', 'bank', 'link', 'invoice', 'show_balance']),
        amount: z.number().describe('US dollars they want, 0 when the other side decides'),
        what: z.string().describe('what it is for, 1 to 8 words')
      })
    )
    .describe(
      `usually empty. Somebody who wants the player to pay them and is fine with telling where, in front of everybody here. The details are added as a message of theirs by themselves, so nobody ever types an address, number or link. Ways they have: ${sellers
        .map((actor) => `${userOf(actor.id).username}: ${waysOf(actor).join(', ')}`)
        .join(
          '; '
        )}. show_balance is something else: somebody lets everybody here see what is in their own bank account, as a card with the real number, because they want to brag, joke about it or prove that they can pay. Some love to, others never would. They have: ${sellers
        .map((actor) => `${userOf(actor.id).username}: ${usd(meansOf(actor.id))}`)
        .join('; ')}; nobody says another number about their own account.`
    )
});

type Pay = z.infer<z.ZodObject<ReturnType<typeof payPart>>>['pay'];
type Computer = z.infer<z.ZodObject<ReturnType<typeof computerPart>>>['computer'];
type Deeds = z.infer<z.ZodObject<ReturnType<typeof deedPart>>>['deeds'];
type Work = z.infer<z.ZodObject<ReturnType<typeof workPart>>>['work'];
type Moderation = z.infer<z.ZodObject<ReturnType<typeof moderationPart>>>['moderation'];
type Core = z.infer<z.ZodObject<ReturnType<typeof base>>>;

export interface TalkRequest {
  /** What just happened, when it is not simply the player's message. */
  cause?: string;
  /** People this concerns. */
  about?: UserId[];
  lane: Lane;
  /** At most this many messages. */
  max?: number;
  task: string;
}

const clean = (text: string, handle: string): string =>
  text
    .trim()
    // Small models like to repeat the speaker: 'mika: hello'.
    .replace(new RegExp(`^@?${handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s+`, 'i'), '')
    .slice(0, 2000);

/** Lets the people in a channel react to where the conversation stands. Plans what they say; delivers nothing itself. */
export async function askChannel(channelId: Id, request: TalkRequest): Promise<number> {
  const channel = channelOf(channelId);
  if (!channel) return 0;
  const server = serverOf(channel.serverId);
  const now = clock.now();
  const typing = (talk.get().pending[channelId] ?? []).flatMap((item) =>
    item.type === 'say' && item.message.text
      ? [`- ${userOf(item.message.authorId).username}: ${lineText(item.message, server).slice(0, 400)}`]
      : []
  );
  // Whoever is doing something for this channel answers from there: one mind, one voice.
  const atWork = workingIn(channelId);
  const people = speakersFor(channel, server, {
    about: request.about,
    limit: server?.kind === 'company' ? 14 : 11,
    now
  }).filter(({ id }) => !atWork.includes(id));
  if (!people.length) return 0;
  const byHandle = new Map(people.map((actor) => [userOf(actor.id).username, actor]));
  const handles = [...byHandle.keys()];
  await seeFiles(channelId);
  const { text, numbers } = transcriptOf(channel, server);
  const next = numbers.size + 1;
  const lastBy = numbers.get(numbers.size)?.authorId;
  const before = saidEarlier(channel, server);
  const home = channel.kind === 'thread' ? channelOf(channel.parentId) : channel;
  const moderators = server
    ? handles.filter((h) => permissionsIn(server, byHandle.get(h)!.id, home).has('manage_messages'))
    : [];
  const staff =
    server?.kind === 'company' && !!tryService('workforce')
      ? handles.filter((h) => employeeOf(byHandle.get(h)!.id))
      : [];
  const free =
    request.lane === 'react'
      ? handles.filter((h) => atComputer(byHandle.get(h)!, { app: 'discord', ref: channelId }))
      : [];
  // Only where money is the subject; otherwise nobody needs to be told how it goes.
  const sellers = /\$|\bpay|\bpaid|price|charge|money|zelle|invoice|\bsend\b|\bowe|cash|tip\b/i.test(
    [...numbers.values()]
      .slice(-6)
      .map((message) => message.text)
      .join(' ')
  )
    ? people.filter((actor) => canBePaid(actor) && waysOf(actor).length).slice(0, 8)
    : [];
  const max = request.max ?? 6;
  const touched = people.flatMap((actor) => {
    const did = didLately(actor.id);
    return did ? [`${userOf(actor.id).username}: ${did}`] : [];
  });
  const schema = z.object({
    ...base(handles, `0 to ${max} messages`),
    ...(request.lane === 'react' ? deedPart(handles) : {}),
    ...(free.length ? computerPart(free) : {}),
    ...(request.lane === 'react' && sellers.length ? payPart(sellers) : {}),
    ...(staff.length ? workPart(staff) : {}),
    ...(moderators.length && server?.kind !== 'company' ? moderationPart(moderators) : {})
  });

  const facts =
    request.lane === 'react'
      ? await lookUp({
          who: {
            name: server?.name ?? 'A group of friends on Discord',
            about: placeText(channel, server).slice(0, 500),
            isPublic: server?.kind === 'public'
          },
          talk: channelId,
          transcript: [...numbers.values()].slice(-6).map((message) => ({
            from: message.authorId === myId() ? ('player' as const) : ('other' as const),
            name: userOf(message.authorId).username,
            text: message.text
          }))
        })
      : knownBy(
          channelId,
          [...numbers.values()]
            .slice(-3)
            .map((message) => message.text)
            .join('\n')
        );
  const answer = (await brain.json({
    task: request.task,
    lane: request.lane,
    system: CHAT_SYSTEM,
    maxTokens: 3500,
    prompt: [
      factsFor(server, now),
      `<place>\n${placeText(channel, server)}\n</place>`,
      `<people>\n${people.map((actor) => personLine(actor, server, now)).join('\n')}\n</people>`,
      `<at_their_computers>\n${touched.length ? `${touched.join('\n')}\nNobody else here has looked at, run or changed anything of the player's.` : "Nobody here has looked at, run or changed anything of the player's so far."}\n</at_their_computers>`,
      facts,
      before &&
        `<player_said_earlier>\nWritten in this channel before the messages below. It was read and it stands; nobody asks for it again.\n${before}\n</player_said_earlier>`,
      `<messages>\n${text}\n</messages>`,
      typing.length
        ? `Being typed right now, there in a moment, not to be said again:\n${typing.join('\n')}`
        : '',
      atWork.length
        ? `At their computer right now, because of something asked here. They will come back with it themselves, so nobody speaks for them or says how it went:\n${atWork
            .map(
              (id) =>
                `- ${userOf(id).username}: ${jobNow(id, { app: 'discord', ref: channel.id })?.goal.split('\n')[0].slice(0, 200)}`
            )
            .join('\n')}`
        : '',
      ...free.flatMap((h) => {
        const firm = employerOf(byHandle.get(h)!.id);
        return firm
          ? [
              `${h} works for ${firm.name}, whose head is the player. What the player tells them to do on the accounts and pages of ${firm.name} is their job, and they do it at their computer.`
            ]
          : [];
      }),
      `<next>${next}</next>`,
      request.cause ? `What makes them talk now: ${request.cause}` : 'React to the latest messages.',
      lastBy && lastBy !== myId()
        ? `The last message is by ${userOf(lastBy).username}, who does not answer themselves: a question in it is for the others, and if none of them is here now it stays open.`
        : wordless(numbers.get(numbers.size))
    ].join('\n'),
    schema
  })) as Core & { pay?: Pay; computer?: Computer; work?: Work; moderation?: Moderation; deeds?: Deeds };

  // The world went on while they were thinking.
  if (!channelOf(channelId)) return 0;
  const heard = new Set([...numbers.values()].map(({ id }) => id));
  const overtaken = new Set(
    messagesIn(channelId)
      .slice(-12)
      .flatMap(({ id, at, authorId }) => (at >= now - HOUR && !heard.has(id) ? [authorId] : []))
  );
  const drafts: DraftLine[] = [];
  const written = new Map<number, Message>();
  answer.lines.slice(0, max + 2).forEach((line, i) => {
    const actor = byHandle.get(line.by);
    const said = actor && clean(line.text, line.by);
    if (!actor || !said || overtaken.has(actor.id)) return;
    const n = next + i;
    const target = line.replyTo ? (numbers.get(line.replyTo) ?? written.get(line.replyTo)) : undefined;
    const message: Message = {
      id: newId('msg'),
      channelId,
      authorId: actor.id,
      at: 0,
      kind: 'text',
      text: resolveText(harmless(withoutRole(said), isKnownAccount), {
        server,
        channel,
        mayPingEveryone: moderators.includes(line.by)
      }),
      // Answering the message right above needs no reply arrow.
      replyToId:
        target && target !== (i ? written.get(n - 1) : numbers.get(numbers.size)) ? target.id : undefined,
      pingReply: target?.authorId === myId() || undefined,
      provenance: actor.real ? 'simulated' : 'fictional'
    };
    written.set(n, message);
    // Whoever starts was already typing; only later lines may take their time.
    drafts.push({
      message,
      waitSec: !drafts.length && request.lane === 'react' ? Math.min(line.wait, 30) : line.wait
    });
    keepActor(actor.id);
  });
  const targetOf = (n: number): Message | undefined => numbers.get(n) ?? written.get(n);
  const reactions: DraftReaction[] = answer.reactions.slice(0, 6).flatMap(({ by, to, emoji }) => {
    const actor = byHandle.get(by);
    const target = targetOf(to);
    const symbol = emojiOnly(emoji, server);
    return actor && target && symbol && target.authorId !== actor.id
      ? [{ messageId: target.id, byId: actor.id, emoji: symbol }]
      : [];
  });
  const plan = planBurst({
    lines: drafts,
    reactions,
    // Time that was skipped while they were thinking does not make a "morning" arrive at midnight.
    start:
      clock.now() - now > 10 * MINUTE && (messagesIn(channelId).at(-1)?.at ?? 0) <= now ? now : clock.now(),
    sentAt: (id) => messageOf(channelId, id)?.at
  });

  const lastSaid = (actorId: UserId): Ms =>
    plan.findLast((item) => item.type === 'say' && item.message.authorId === actorId)?.at ??
    clock.now() + 5 * SECOND;
  for (const { by, action, message, reason } of answer.moderation?.slice(0, 2) ?? []) {
    const actor = byHandle.get(by);
    const target = targetOf(message);
    if (actor && target?.kind === 'text' && target.authorId !== actor.id)
      plan.push({
        type: 'moderate',
        at: Math.max(lastSaid(actor.id), target.at) + 4 * SECOND,
        messageId: target.id,
        byId: actor.id,
        action: action as ModAction,
        reason
      });
  }
  for (const { by, way, amount, what } of answer.pay?.slice(0, 2) ?? []) {
    const actor = byHandle.get(by);
    const words =
      actor &&
      (way === 'show_balance'
        ? showBalance(actor.id)
        : askForMoney(actor.id, { way, what, amountCents: amount * 100 }));
    if (!actor || !words) continue;
    keepActor(actor.id);
    rememberPlace(actor.id, 'discord', channelId);
    const at = lastSaid(actor.id) + 5 * SECOND;
    plan.push({
      type: 'say',
      at,
      typingFrom: at - 4 * SECOND,
      message: {
        id: newId('msg'),
        channelId,
        authorId: actor.id,
        at,
        kind: 'text',
        text: words,
        provenance: actor.real ? 'simulated' : 'fictional'
      }
    });
  }
  for (const { by, what, minutes } of inOneSitting(answer.computer ?? []).slice(0, 2)) {
    const actor = byHandle.get(by);
    if (!actor || what.trim().length < 8) continue;
    keepActor(actor.id);
    plan.push({
      type: 'act',
      at: lastSaid(actor.id) + 2 * SECOND,
      actorId: actor.id,
      act: 'hands',
      args: { goal: what.trim(), minutes: clamp(minutes || 0, 0, 7 * 24 * 60) }
    });
  }
  for (const { by, title, detail, skill } of answer.work?.slice(0, 3) ?? []) {
    // What they sit down to right away is not a second piece of work for later.
    if (answer.computer?.some((job) => job.by === by && overlap(job.what, `${title} ${detail}`) > 0.5))
      continue;
    const employee = byHandle.get(by) && employeeOf(byHandle.get(by)!.id);
    if (employee)
      plan.push({
        type: 'act',
        at: lastSaid(employee.actorId),
        actorId: employee.actorId,
        act: 'work',
        args: { title, detail, skill }
      });
  }
  for (const { by, what } of answer.deeds?.slice(0, 1) ?? []) {
    const actor = byHandle.get(by);
    if (!actor || what.trim().length < 12) continue;
    keepActor(actor.id);
    plan.push({
      type: 'act',
      at: lastSaid(actor.id) + MINUTE,
      actorId: actor.id,
      act: 'deed',
      args: { text: what.trim() }
    });
  }
  enqueue(
    channelId,
    plan.sort((a, b) => a.at - b.at)
  );
  for (const { by, note, feeling } of answer.memory.slice(0, 2)) {
    const actor = byHandle.get(by);
    if (!actor || !note.trim()) continue;
    // What they only now set out to do is remembered when it is done.
    if (answer.computer?.some((job) => job.by === by)) continue;
    keepActor(actor.id);
    noteAbout(actor.id, note.trim().slice(0, 240), clamp(feeling, -10, 10), 3);
    maybeBefriend(actor.id);
  }
  if (drafts.length && server)
    setServer(server.id, (s) => void s.causes.forEach((cause) => (cause.raised = true)));
  return drafts.length;
}

/** One emoji the client can draw, or nothing. */
export function emojiOnly(text: string, server: Server | undefined): string | null {
  const name = /^<?:?(\w{2,32}):?/.exec(text.trim())?.[1];
  const custom = name && server?.emojis.find((e) => e.name.toLowerCase() === name.toLowerCase());
  if (custom) return `<:${custom.name}:${custom.id}>`;
  return (
    /(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:[\p{Emoji_Modifier}\uFE0F]|\u200D\p{Extended_Pictographic})*/u.exec(
      text
    )?.[0] ?? null
  );
}

/** Now and then someone who likes the player wants to stay in touch. */
function maybeBefriend(actorId: UserId): void {
  const relation = getActor(actorId)?.relation;
  if (
    !relation ||
    relationTo(actorId) ||
    relation.familiarity < 10 ||
    relation.sentiment < 14 ||
    !chaos.chance(0.2)
  )
    return;
  setRelation(actorId, 'incoming');
  const { name, avatarUrl } = userOf(actorId);
  notify({
    appId: 'discord',
    title: name,
    body: `${name} sent you a friend request.`,
    path: '/channels/@me/friends/pending',
    avatarUrl,
    group: 'discord:friends'
  });
}

/* ------------------------------------------------------ history --------------------------------------------------- */

/** What was said in a public channel before the player looked: since its last message, or further back when scrolling up. */
/** Without lines like 'Mika joined the party': those do not make a conversation. */
const saidIn = (channelId: Id): Message[] =>
  messagesIn(channelId).filter(({ kind }) => kind === 'text' || kind === 'app');

export async function fetchHistory(channelId: Id, which: 'initial' | 'older'): Promise<void> {
  const channel = channelOf(channelId);
  const server = serverOf(channel?.serverId);
  if (!channel || server?.kind !== 'public' || live.get().loading[channelId]) return;
  live.set((s) => {
    s.loading[channelId] = which;
    delete s.failed[channelId];
  });
  try {
    const now = clock.now();
    const known = saidIn(channelId);
    const oldest = known[0]?.at ?? now;
    const newest = known.at(-1)?.at;
    const span = (3 + chaos.next() * 5) * HOUR;
    const until =
      which === 'older' ? oldest - MINUTE * chaos.float(4, 40) : now - chaos.float(0.3, 4) * MINUTE;
    const from = which === 'older' ? until - span : Math.max(newest ? newest + MINUTE : 0, until - span);
    if (until - from < 2 * MINUTE) return;
    const people = speakersFor(channel, server, { limit: 13, everyone: true, now: (from + until) / 2 });
    const news = which === 'initial' && channel.kind !== 'thread' ? await newsFor(server) : [];
    await writeHistory(channel, server, { people, news, from, until, which });
    if (which === 'older') markOlder(channelId);
  } catch (error) {
    live.set((s) => void (s.failed[channelId] = error instanceof BrainError ? error.problem : 'error'));
  } finally {
    live.set((s) => void delete s.loading[channelId]);
  }
}

async function writeHistory(
  channel: Channel,
  server: Server,
  input: { people: Actor[]; news: NewsFact[]; from: Ms; until: Ms; which: 'initial' | 'older' }
): Promise<void> {
  const { people, news, from, until, which } = input;
  const byHandle = new Map(people.map((actor) => [userOf(actor.id).username, actor]));
  const handles = [...byHandle.keys()];
  if (!handles.length) return;
  const fresh = !saidIn(channel.id).length;
  const hours = Math.max(1, Math.round((until - from) / HOUR));
  const wanted = until - from < HOUR ? '3 to 7' : fresh || which === 'older' ? '16 to 22' : '8 to 14';
  const ids = news.map((_, i) => `n${i + 1}`);
  const shape = base(handles, `${wanted} messages, oldest first`);
  const schema = z.object({
    lines: ids.length
      ? z
          .array(
            shape.lines.element.extend({
              link: z.enum(some(ids)).nullable().describe('news shared in this message, usually null')
            })
          )
          .describe(`${wanted} messages, oldest first`)
      : shape.lines,
    reactions: shape.reactions.describe('2 to 6')
  });
  const { text } = transcriptOf(channel, server, { count: 14 });
  const answer = (await brain.json({
    task: 'discord.history',
    lane: 'live',
    system: HISTORY_SYSTEM,
    maxTokens: 5000,
    prompt: [
      factsFor(server, until),
      `<place>\n${placeText(channel, server)}\n</place>`,
      `<people>\n${people.map((actor) => personLine(actor, server, until)).join('\n')}\n</people>`,
      news.length
        ? `<news>\n${news.map((n, i) => `n${i + 1}: ${n.title} (${n.source})`).join('\n')}\n</news>`
        : '',
      fresh
        ? ''
        : `<${which === 'older' ? 'what_came_after' : 'what_came_before'}>\n${text}\n</${which === 'older' ? 'what_came_after' : 'what_came_before'}>`,
      `Write what was said during the ${hours} hour${hours === 1 ? '' : 's'} ${which === 'older' ? 'before that' : 'until now'}. Number the messages from 1.`
    ]
      .filter(Boolean)
      .join('\n'),
    schema
  })) as { lines: (Core['lines'][number] & { link?: string | null })[]; reactions: Core['reactions'] };

  const written = new Map<number, Message>();
  const drafts: DraftLine[] = answer.lines.slice(0, 26).flatMap((line, i) => {
    const actor = byHandle.get(line.by);
    const said = actor && clean(line.text, line.by);
    if (!actor || !said) return [];
    const target = line.replyTo ? written.get(line.replyTo) : undefined;
    const fact = line.link ? news[ids.indexOf(line.link)] : undefined;
    const message: Message = {
      id: newId('msg'),
      channelId: channel.id,
      authorId: actor.id,
      at: 0,
      kind: 'text',
      text: [resolveText(said.replace(/https?:\/\/\S+/g, '').trim(), { server, channel }), fact?.url]
        .filter(Boolean)
        .join('\n'),
      replyToId: target && target !== written.get(i) ? target.id : undefined,
      embeds: fact ? [newsEmbed(fact)] : undefined,
      provenance: 'fictional'
    };
    written.set(i + 1, message);
    keepActor(actor.id);
    return [{ message, waitSec: line.wait }];
  });
  const plan = planBurst({
    lines: drafts,
    reactions: answer.reactions.flatMap(({ by, to, emoji }) => {
      const target = written.get(to);
      const symbol = emojiOnly(emoji, server);
      const actor = byHandle.get(by);
      return target && symbol && actor && actor.id !== target.authorId
        ? [{ messageId: target.id, byId: actor.id, emoji: symbol }]
        : [];
    }),
    start: from,
    until
  });
  insertMessages(
    channel.id,
    plan.flatMap((item) => (item.type === 'say' ? [item.message] : []))
  );
  for (const item of plan)
    if (item.type === 'react') toggleReaction(channel.id, item.messageId, item.emoji, item.byId, 'add');
}

/** Fills a forum of a public server with a page of posts. Their discussions are written when one is opened. */
export async function fetchPosts(channelId: Id): Promise<void> {
  const channel = channelOf(channelId);
  const server = serverOf(channel?.serverId);
  if (
    channel?.kind !== 'forum' ||
    server?.kind !== 'public' ||
    threadsOf(channelId).length ||
    live.get().loading[channelId]
  )
    return;
  live.set((s) => {
    s.loading[channelId] = 'initial';
    delete s.failed[channelId];
  });
  try {
    const now = clock.now();
    const people = speakersFor(channel, server, { limit: 14, everyone: true, now });
    const byHandle = new Map(people.map((actor) => [userOf(actor.id).username, actor]));
    const { posts } = await brain.json({
      task: 'discord.history',
      lane: 'live',
      system: HISTORY_SYSTEM,
      maxTokens: 5000,
      prompt: [
        factsFor(server, now),
        `<place>\n${placeText(channel, server)}\nThis is a forum channel: every entry is a post with a title and an opening message.</place>`,
        `<people>\n${people.map((actor) => personLine(actor, server, now)).join('\n')}\n</people>`,
        'Write the opening posts found there now, newest first, each by a different person with a different, concrete problem or subject of their own.'
      ].join('\n'),
      schema: z.object({
        posts: z
          .array(
            z.object({
              by: z.enum(some([...byHandle.keys()])),
              title: z.string().describe('4 to 12 words'),
              text: z
                .string()
                .describe('the opening message, 20 to 120 words, with code or logs where it helps')
            })
          )
          .describe('6 to 8')
      })
    });
    let at = now;
    for (const { by, title, text } of posts.slice(0, 9)) {
      const actor = byHandle.get(by);
      if (!actor) continue;
      at -= chaos.float(0.6, 9) * HOUR;
      keepActor(actor.id);
      const thread = createThread(channelId, { name: title, ownerId: actor.id, at });
      if (thread)
        insertMessages(thread.id, [
          {
            id: newId('msg'),
            channelId: thread.id,
            authorId: actor.id,
            at,
            kind: 'text',
            text: resolveText(clean(text, by), { server, channel }),
            provenance: 'fictional'
          }
        ]);
    }
  } catch (error) {
    live.set((s) => void (s.failed[channelId] = error instanceof BrainError ? error.problem : 'error'));
  } finally {
    live.set((s) => void delete s.loading[channelId]);
  }
}

/* ------------------------------------------------- when they get to it -------------------------------------------- */

const busy = new Set<Id>();
const waitFor = (error: unknown): { retryIn: Ms } | void => {
  if (!(error instanceof BrainError)) throw error;
  if (error.problem === 'rate_limited' || error.problem === 'network') return { retryIn: MINUTE };
  if (
    error.problem === 'budget' ||
    error.problem === 'no_key' ||
    error.problem === 'no_credit' ||
    error.problem === 'bad_key'
  )
    return { retryIn: 20 * MINUTE };
};

/** What is about to be talked about per channel: two things at once become one conversation, not the last one only. */
const soon = new Map<Id, { causes: string[]; about: UserId[] }>();

/** Something happened that people here will talk about, in a moment. */
export function talkSoon(
  channelId: Id,
  input: { cause?: string; about?: UserId[]; in?: Ms; ambient?: boolean } = {}
): void {
  const open = soon.get(channelId) ?? { causes: [], about: [] };
  if (input.cause) open.causes.push(input.cause);
  open.about = [...new Set([...open.about, ...(input.about ?? [])])];
  soon.set(channelId, open);
  schedule(
    'discord.talk',
    {
      channelId,
      cause: open.causes.slice(-5).join('\nAlso: ') || undefined,
      about: open.about,
      ambient: input.ambient
    },
    { in: input.in ?? chaos.float(2, 4.5) * SECOND, key: `discord:talk:${channelId}` }
  );
}

/** They have spoken since then, or are about to. */
const answeredSince = (channelId: Id, id: UserId, since: Ms): boolean =>
  messagesIn(channelId).some(({ at, authorId }) => at > since && authorId === id) ||
  !!talk
    .get()
    .pending[channelId]?.some(
      (item) => item.type === 'say' && item.message.authorId === id && item.at > since
    );

/** Whoever the player addressed but is asleep answers when they are back. */
function answerLater(channelId: Id, message: Message, people: UserId[]): void {
  const now = clock.now();
  for (const id of people.slice(0, 4)) {
    if (isAround(id, now)) continue;
    let at = now;
    while (!isAround(id, at) && at < now + 40 * HOUR) at += 25 * MINUTE;
    schedule(
      'discord.talk',
      {
        channelId,
        about: [id],
        since: message.at,
        cause: `${userOf(id).username} just came online and sees what the player wrote earlier: "${message.text.slice(0, 200)}"`
      },
      { at: at + chaos.float(1, 18) * MINUTE, key: `${LATER}${channelId}:${id}` }
    );
  }
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** Among people who know each other a name is enough, and the short form somebody goes by. */
function calledByName(message: Message, server: Server | undefined): UserId[] {
  const channel = channelOf(message.channelId);
  const ids = server ? Object.keys(server.members) : channel ? othersIn(channel) : [];
  if (ids.length > 40) return [];
  const said = new Set(wordsOf(message.text));
  const opening = message.text.split('\n').flatMap((line) => wordsOf(line).slice(0, 2));
  const before = new Set(
    messagesIn(message.channelId)
      .slice(-60)
      .flatMap(({ text, authorId }) => (authorId === myId() ? [] : wordsOf(text)))
  );
  return ids.filter((id) => {
    const user = userOf(id);
    const [first] = wordsOf(nameIn(server, id));
    if (said.has(user.username.toLowerCase()) || (first?.length > 2 && said.has(first))) return true;
    return opening.some(
      (word) => word.length > 2 && !!first?.startsWith(word) && (word.length > 3 || before.has(word))
    );
  });
}

/** Who a message of the player is meant for. */
export function addressees(message: Message): UserId[] {
  const mentioned = [...message.text.matchAll(/<@([\w:.-]+)>/g)].map(([, id]) => id);
  const replied = messageOf(message.channelId, message.replyToId)?.authorId;
  const server = serverOf(channelOf(message.channelId)?.serverId);
  const inRoles = [...message.text.matchAll(/<@&([\w:.-]+)>/g)].flatMap(([, roleId]) =>
    Object.entries(server?.members ?? {}).flatMap(([id, { roleIds }]) =>
      roleIds.includes(roleId) ? [id] : []
    )
  );
  return [
    ...new Set([...mentioned, ...(replied ? [replied] : []), ...calledByName(message, server), ...inRoles])
  ].filter((id) => id !== myId() && getActor(id));
}

/** What somebody's work was waiting for is in the player's words: they go on with it. */
function answerStuck(message: Message, about: UserId[]): void {
  const force = tryService('workforce');
  for (const item of force?.work() ?? []) {
    if (item.status !== 'blocked' || !about.some((id) => employeeOf(id)?.id === item.employeeId)) continue;
    if (overlap(message.text, `${item.title} ${item.result ?? ''}`) > 0.35)
      force!.clarify(item.id, message.text);
  }
}

function onPlayerMessage(message: Message): void {
  const channel = channelOf(message.channelId);
  if (!channel || channel.kind === 'dm') return;
  const server = serverOf(channel.serverId);
  const about = addressees(message);
  if (server?.kind === 'company') answerStuck(message, about);
  dropUnsaid(channel.id);
  const people = speakersFor(channel, server, { about, limit: 20 });
  if (!people.length) {
    // Nobody is there right now. In a small round somebody reads it when they are back.
    const [next] = speakersFor(channel, server, { limit: 1, everyone: true });
    if (next && server?.kind !== 'public') answerLater(channel.id, message, [next.id]);
    return;
  }
  const first = about.find((id) => isAround(id));
  talkSoon(channel.id, { about, in: chaos.float(2.2, 5) * SECOND });
  if (first && brainAvailable('react'))
    setTimeout(
      () => channelOf(channel.id) && showTyping(channel.id, first, 12 * SECOND),
      1800 + chaos.next() * 2500
    );
  answerLater(channel.id, message, about);
}

/* --------------------------------------------- the place lives on its own ----------------------------------------- */

const DAILY = { calm: 14, normal: 40, busy: 110 };
const PAUSE = { calm: 2.2, normal: 1, busy: 0.55 };

/** Leaves room in the budget: a few unprompted conversations per day, more where the player is looking. */
function mayChat(): boolean {
  if (!brainAvailable('ambient')) return false;
  const key = new Date(clock.now()).toDateString();
  const { day } = talk.get();
  return day.key !== key || day.bursts < DAILY[settings.get().activity];
}
const countBurst = (): void =>
  talk.set((s) => {
    const key = new Date(clock.now()).toDateString();
    s.day = { key, bursts: s.day.key === key ? s.day.bursts + 1 : 1 };
  });

/** Something happened that a channel would talk about even if the player says nothing. Counts against the day. */
export function talkUnprompted(channelId: Id, input: { cause: string; about?: UserId[]; in?: Ms }): void {
  if (!mayChat()) return;
  countBurst();
  talkSoon(channelId, { ...input, ambient: true });
}

/** Runs every half minute. Only channels the player has open, or looked at in the last day and a half, stay alive. */
export function chatter(now: Ms): void {
  if (!myId() || !mayChat()) return;
  const { visitedAt, nextAt, pending } = talk.get();
  const { openId } = live.get();
  const looking = openId && !document.hidden ? openId : null;
  const due = Object.entries(visitedAt).filter(([id, at]) => {
    const channel = channelOf(id);
    if (!channel || now - at > 36 * HOUR || pending[id]?.length || (nextAt[id] ?? 0) > now) return false;
    return ['text', 'group', 'thread'].includes(channel.kind);
  });
  const pick = due.find(([id]) => id === looking)?.[0] ?? due.sort((a, b) => b[1] - a[1])[0]?.[0];
  const channel = channelOf(pick);
  if (!pick || !channel) return;
  const pace = PAUSE[settings.get().activity];
  const server = serverOf(channel.serverId);
  const open = pick === looking;
  // First time around: only set the clock, so opening a channel does not make everyone start talking at once.
  const wait =
    (open ? chaos.float(2.5, 7) * MINUTE : chaos.float(1.5, 5) * HOUR) *
    pace *
    (server?.kind === 'public' ? 1 : 1.8);
  talk.set((s) => void (s.nextAt[pick] = now + wait));
  if (!nextAt[pick]) return;
  const people = speakersFor(channel, server, { limit: 6, now });
  if (people.length < (server ? 2 : 1)) return;
  // Among colleagues nothing starts in the middle of the night, even if two of them happen to be awake.
  const up = (actor: Actor): boolean => {
    const { hour } = localTime(zoneOf(actor), now);
    return !!employeeOf(actor.id) && hour >= 7 && hour < 23;
  };
  if (server?.kind === 'company' && people.filter(up).length < 2) return;
  countBurst();
  void (async () => {
    const quiet = now - (messagesIn(pick).at(-1)?.at ?? 0) > 30 * MINUTE;
    const news = server?.kind === 'public' && quiet ? await newsFor(server) : [];
    const fact = news.length ? chaos.pick(news) : undefined;
    const open = server?.causes.find((cause) => !cause.raised);
    talkSoon(pick, {
      ambient: true,
      in: 0,
      cause: open
        ? `the event listed last in <happened>: ${open.text}`
        : fact
          ? `the channel was quiet. Someone may bring up this news: "${fact.title}" (${fact.source}, ${fact.url}), or something of their own.`
          : quiet
            ? 'the channel was quiet for a while. Someone may start on something of their own: what they are in the middle of, their day, something they saw, a question to a colleague. What already stands here and waits for the player is known, and saying it once more would only sound whiny; if there is nothing else, nobody writes.'
            : 'the conversation goes on, without the player having said anything new.'
    });
  })().catch(() => undefined);
}

/** The player opens a channel: whatever happened there in the meantime is there. */
export function visit(channelId: Id): void {
  const channel = channelOf(channelId);
  if (!channel) return;
  const now = clock.now();
  const before = talk.get().visitedAt[channelId];
  talk.set((s) => void (s.visitedAt[channelId] = now));
  bus.emit('discord.opened', { channelId });
  const server = serverOf(channel.serverId);
  if (server && server.kind !== 'public') {
    const since = missed(channel, server, before);
    // Without them the channel is only quiet.
    if (since) {
      talk.set((s) => void (s.nextAt[channelId] = now + chaos.float(4, 12) * MINUTE));
      void tellDays(channel, server, since).catch(() => undefined);
    }
    return;
  }
  if (!server || !brainAvailable('live')) {
    if (server && !saidIn(channelId).length) live.set((s) => void (s.failed[channelId] = 'no_key'));
    return;
  }
  if (channel.kind === 'forum') return void fetchPosts(channelId);
  if (channel.kind !== 'text' && channel.kind !== 'thread' && channel.kind !== 'announcement') return;
  const said = saidIn(channelId);
  const last = said.at(-1)?.at ?? 0;
  const few = channel.kind === 'thread' && said.length < 2;
  if (!last || few || (now - last > 45 * MINUTE && now - (before ?? 0) > 20 * MINUTE))
    void fetchHistory(channelId, 'initial');
}

/** Some of those who read along open a link. The player's own sites count who comes. */
function followLinks({ channelId, text }: Message): void {
  const server = serverOf(channelOf(channelId)?.serverId);
  const readers = server ? Object.keys(server.members).length + server.extraMembers : 2;
  for (const url of new Set(linksIn(text)))
    tryService('web')?.sendVisitors(url, {
      source: 'discord.com',
      visitors: Math.min(readers / 3, readers ** 0.7),
      overMs: 12 * HOUR,
      why: `A message on Discord${server ? ` in the server "${server.name}"` : ''}: "${text.slice(0, 400)}"`
    });
}

export function startTalk(): Unsubscribe[] {
  return [
    bus.on('discord.message', (message) => {
      if (message.kind === 'text') followLinks(message);
      if (message.authorId === myId() && message.kind === 'text') onPlayerMessage(message);
    }),
    keepPace(hasten),
    onTask('discord.deliver', ({ channelId }) => deliver(channelId)),
    onTask('discord.talk', async ({ channelId, cause, about, ambient, since }) => {
      const channel = channelOf(channelId);
      if (!channel || (since && about?.every((id) => answeredSince(channelId, id, since)))) return;
      if (busy.has(channelId)) return { retryIn: 4 * SECOND };
      // Small talk was only wanted because nobody said anything.
      if (ambient && talk.get().pending[channelId]?.length) return;
      busy.add(channelId);
      soon.delete(channelId);
      try {
        await askChannel(channelId, {
          cause,
          about,
          lane: ambient ? 'ambient' : 'react',
          max: ambient ? 7 : 6,
          task: ambient ? 'discord.ambient' : 'discord.chat'
        });
      } catch (error) {
        // Nobody finds out later that they missed small talk.
        if (ambient) return;
        return waitFor(error);
      } finally {
        busy.delete(channelId);
      }
    })
  ];
}
