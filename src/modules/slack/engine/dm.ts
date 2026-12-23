import { brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { converse, getActor } from '@/world/actors';
import { claimIn, unfounded, waysAt } from '@/world/house-ways';
import { openPayRoom } from '@/world/pay';
import { look } from '@/world/pictures';
import { fromMarkdown, resolve } from './markup';
import { showTyping } from './messages';
import { around, atWork, awake, nextShift, userOf, zoneName, zoneOf } from './people';
import { dropUnsaid, enqueue, typingMs } from './plan';
import { factsOf, textOf, transcript, WHO_DECIDES } from './prompt';
import { dmWith } from './setup';
import { talkSoon, whoWritesAlone } from './talk';
import { channelOf, live, messagesIn, open, wsOf } from './state';
import { ME } from './types';
import type { Ability, TranscriptLine } from '@/contracts/actors';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Channel, Message, Planned, UserId, Workspace } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody opens what the player wrote to them alone. */
    'slack.dm': { channelId: Id; thread?: Id; happened?: string };
  }
}

export const dmTranscript = (channel: Channel, ws: Workspace, thread?: Id): TranscriptLine[] =>
  messagesIn(channel.id)
    .filter(
      (m) =>
        m.kind === 'text' && !m.onlyMe && (!thread || m.thread === thread || m.id === thread || !m.thread)
    )
    .slice(-26)
    .map((m) => ({ from: m.by === ME ? 'player' : 'actor', text: textOf(m, ws), at: m.at }));

/** What somebody who works there can do for the boss with a few words. */
export function dmAbilities(ws: Workspace, actorId: UserId, thread?: Id): Ability[] {
  const channels = Object.values(ws.channels).filter(
    (c) => c.kind === 'channel' && !c.archived && (c.all || c.members.includes(actorId))
  );
  return [
    {
      id: 'propose_plan',
      what: 'put a plan on the table that the boss approves or declines with one tap. For what takes days, money or several people, and only when you are the one to answer for it. text: "What the boss wants in 3 to 9 words | what exactly will be done and by whom | working days it takes, a number". amount: what the company pays for it in dollars, 0 when it is only your time',
      allow: ({ text = '' }) => (text.split('|')[1]?.trim() ? true : 'the plan has to say what will be done'),
      run: () => ''
    },
    {
      id: 'post_in_channel',
      what: `write a message in a channel under your own name, when the boss asks for it or it follows from what was agreed. text: "#channel | the message". Channels you are in: ${channels.map(({ name }) => `#${name}`).join(', ')}`,
      allow: ({ text = '' }) => {
        const [name, message] = text.split('|');
        if (!message?.trim()) return 'there is no message';
        return channels.some((c) => c.name === name.trim().replace(/^#/, ''))
          ? true
          : `you are not in a channel called ${name.trim()}`;
      },
      run: () => ''
    }
  ].filter(({ id }) => id !== 'post_in_channel' || (channels.length > 0 && !thread));
}

function situation(ws: Workspace, actorId: UserId): string {
  const hq = tryService('hq');
  const facts = factsOf(ws, clock.now());
  const me = userOf(ws, ME);
  const mine = Object.values(ws.channels)
    .filter(
      (c) =>
        c.kind === 'channel' &&
        messagesIn(c.id).some((m) => m.by === actorId && clock.now() - m.at < 20 * HOUR)
    )
    .slice(0, 2)
    .map((c) => `#${c.name}:\n${transcript(ws, c, { byNumber: new Map(), next: 1 }, { count: 7 })}`);
  return [
    `You work at ${ws.name}. You are ${hq?.insider(actorId) ?? ''}. ${me.name} is your boss's boss: the one who runs the company.`,
    `The boss wrote to you alone, in a direct message in the company's Slack. It is ${zoneName(zoneOf(ws, actorId), clock.now())} where you are and you are ${atWork(ws, actorId) ? 'at work' : 'off work'}.`,
    `<company>\n${hq?.facts(ws.id) ?? ws.name}\n</company>`,
    facts.length
      ? `<facts>\n${facts.map((f) => f.text + (f.url ? ` ${f.url}` : '')).join('\n')}\n</facts>`
      : '',
    mine.length ? `<channels>\nWhat was said lately where you are:\n${mine.join('\n')}\n</channels>` : '',
    'You are paid to work there, not to please: say what you think, ask when an order is unclear, refuse what is illegal, dishonest or ruinous and say why. Never talk about how the training of a model goes, scores of models in tests, or how many people use a model or call an API; nobody discusses those here.',
    "You can also change pages of the company's website when you sit down at your computer, and do everything on its accounts there: on X post, delete, pin, edit, answer, repost, follow and change the profile. post_on_x goes out from your own private account, so nothing for the company is done with it. Nobody else has to be asked for access.",
    waysAt(ws.id),
    'Write like on Slack: short, often several small messages. Slack markup only: *bold*, _italic_, `code`.',
    WHO_DECIDES,
    'What you take on you begin with this very answer: at_computer when it is something you can do yourself today, propose_plan only for what costs money or takes several days. Words alone change nothing, and a draft for somebody else to look at is not what was ordered. What goes out under the name of the boss is said in their words, and they answer for it, not you.'
  ]
    .filter(Boolean)
    .join('\n');
}

async function answer(channelId: Id, thread?: Id, happened?: string): Promise<void> {
  const channel = channelOf(channelId);
  const ws = wsOf(channel?.ws);
  const actorId = channel?.members[0];
  if (!channel || !ws || !actorId || !userOf(ws, actorId).active) return;
  const now = clock.now();
  const list = messagesIn(channelId);
  const last = list.findLast((m) => m.by === ME && m.kind === 'text');
  if (!last && !happened) return;
  const here = around(ws, actorId, now);
  const chatting = list.some((m) => m.by === actorId && now - m.at < 10 * MINUTE);
  if (here) showTyping(channelId, actorId, 25 * SECOND);
  live.set((s) => void (s.asking[channelId] = true));
  try {
    const pictures = list.slice(-6).flatMap((m) => m.files ?? []);
    if (pictures.length) await look(pictures.slice(-3), 'live');
    const answers = (more = ''): ReturnType<typeof converse> =>
      converse({
        actorId,
        channel: 'work_chat',
        transcript: dmTranscript(channel, ws, thread),
        situation: happened
          ? `${situation(ws, actorId)}\n${happened}\nWhether you write anything about it now is up to you.`
          : situation(ws, actorId) + more,
        mustReply: !happened,
        place: { app: 'slack', ref: thread ? `${channelId}/${thread}` : channelId },
        abilities: dmAbilities(ws, actorId, thread)
      });
    let result = await answers();
    // What happened comes from the world itself. Everything else they say is done, somebody has to have done.
    const claim = !happened && !result.actions?.length && claimIn(result.messages);
    if (claim) result = await answers(`\n${unfounded(claim)}`);
    live.set((s) => {
      delete s.trouble[channelId];
      delete s.typing[channelId]?.[actorId];
    });
    // The boss of the whole company does not wait for hours while somebody sits in front of it.
    const delay = Math.min(result.delayMs, here ? (chatting ? 8 : 40) * SECOND : 20 * MINUTE);
    let at = clock.now() + delay;
    const items: Planned[] = result.messages.map((text, i) => {
      const typingFrom = at + (i ? SECOND : 0);
      at = typingFrom + typingMs(text, actorId);
      return {
        type: 'say',
        at,
        typingFrom,
        message: {
          id: newId('m'),
          channelId,
          by: actorId,
          at,
          kind: 'text',
          text: resolve(fromMarkdown(text), ws),
          ...(thread && { thread }),
          provenance: 'fictional'
        }
      };
    });
    if (result.reaction && last && !happened)
      items.push({
        type: 'react',
        at: clock.now() + Math.min(delay, 3 * SECOND),
        by: actorId,
        messageId: last.id,
        emoji: result.reaction
      });
    for (const { abilityId, args } of result.actions ?? [])
      items.push({ type: 'act', at: at + SECOND, by: actorId, act: abilityId, args: { ...args, thread } });
    enqueue(channelId, items);
  } finally {
    live.set((s) => void delete s.asking[channelId]);
  }
}

function onMine(message: Message): void {
  const channel = channelOf(message.channelId);
  const ws = wsOf(channel?.ws);
  if (message.by !== ME || message.kind !== 'text' || message.onlyMe || channel?.kind !== 'dm' || !ws) return;
  const [other] = channel.members;
  if (!other || !getActor(other) || !userOf(ws, other).active) return;
  dropUnsaid(channel.id);
  live.set((s) => void delete s.trouble[channel.id]);
  const now = clock.now();
  // Asleep people read it in the morning. In the evening most look at what the boss writes.
  const at =
    awake(ws, other, now) || atWork(ws, other, now)
      ? now + (around(ws, other, now) ? chaos.float(1.6, 3.4) * SECOND : chaos.float(2, 14) * MINUTE)
      : nextShift(ws, other, now) - chaos.float(5, 50) * MINUTE;
  schedule(
    'slack.dm',
    { channelId: channel.id, thread: message.thread },
    { at: Math.max(now, at), key: `slack:dm:${channel.id}` }
  );
}

/** Somebody writes to the player alone. */
export function writeAlone(
  ws: Workspace,
  by: UserId,
  text: string,
  at: Ms = clock.now(),
  extra: Partial<Message> = {}
): void {
  const channel = dmWith(ws, by);
  const message: Message = {
    id: newId('m'),
    channelId: channel.id,
    by,
    at,
    kind: 'text',
    text: resolve(fromMarkdown(text), ws),
    provenance: 'fictional',
    ...extra
  };
  enqueue(channel.id, [{ type: 'say', at, message, ambient: true }]);
}

export function startDms(): Unsubscribe[] {
  whoWritesAlone(writeAlone);
  return [
    bus.on('slack.message', onMine),
    openPayRoom('slack', ({ ref, happened, actorId }) => {
      const [channelId, thread] = ref.split('/');
      const channel = channelOf(channelId);
      if (channel?.kind === 'dm') return answer(channelId, thread, happened);
      if (channel)
        talkSoon(channelId, `Only ${userOf(wsOf(channel.ws), actorId).handle} knows this: ${happened}`, {
          about: [actorId],
          thread
        });
    }),
    onTask('slack.dm', async ({ channelId, thread, happened }, task) => {
      const channel = channelOf(channelId);
      if (!channel || !open(channel.ws)) return;
      if (!brainAvailable('react')) {
        live.set((s) => void (s.trouble[channelId] = 'budget'));
        return { retryIn: 15 * MINUTE };
      }
      try {
        await answer(channelId, thread, happened);
      } catch (error) {
        const problem = error instanceof BrainError ? error.problem : 'error';
        live.set((s) => void (s.trouble[channelId] = problem));
        if (error instanceof BrainError && clock.now() - (task.since ?? task.at) < 24 * HOUR)
          return {
            retryIn: ['rate_limited', 'network', 'bad_output'].includes(problem) ? MINUTE : 15 * MINUTE
          };
        throw error;
      }
    })
  ];
}
