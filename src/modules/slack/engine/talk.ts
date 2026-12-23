import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor, noteAbout } from '@/world/actors';
import { atComputer, inOneSitting, WHAT_HANDS_DO } from '@/world/hands';
import { lookUp } from '@/world/lookup';
import { look, saidWithout } from '@/world/pictures';
import { insert } from './messages';
import { fromMarkdown, plain, resolve } from './markup';
import { atWork, awake, findMember, nextShift, staffOf, userOf } from './people';
import { dropUnsaid, enqueue, pendingIn, typingMs } from './plan';
import {
  companyBlock,
  factBlock,
  factsOf,
  nowText,
  personLine,
  placeOf,
  speakersIn,
  STYLE,
  textOf,
  WHO_DECIDES,
  transcript
} from './prompt';
import { workingHere } from './hands';
import { channelOf, editWs, live, messageOf, messagesIn, open, slack, wsOf } from './state';
import { ME } from './types';
import type { Lane } from '@/brain';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Numbers } from './prompt';
import type { Channel, Message, Planned, UserId, Workspace } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** Somebody has read what was written, or something happened that people there talk about. */
    'slack.talk': { channelId: Id; thread?: Id; cause?: string; about?: UserId[]; ambient?: boolean };
    /** The place goes on for a while. */
    'slack.live': { ws: Id; channelIds: Id[]; from: Ms; to: Ms; count: number; first?: boolean };
  }
}

const some = <T extends string>(items: T[]): [T, ...T[]] => items as [T, ...T[]];
/** What somebody answers. Nobody opens a thread under a grey line. */
const rootOf = (
  n: number | null,
  { byNumber }: Numbers,
  written: Map<number, Message>
): Message | undefined => {
  const message = n ? (byNumber.get(n) ?? written.get(n)) : undefined;
  return message?.kind === 'text' ? message : undefined;
};
const emojiOnly = (text: string): string | undefined =>
  /^\p{Extended_Pictographic}[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]*$/u.test(text.trim())
    ? text.trim()
    : undefined;

/** Small models like to repeat who speaks: 'maya.chen: hello'. */
const clean = (text: string, handle: string): string =>
  text
    .trim()
    .replace(new RegExp(`^@?${handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s+`, 'i'), '')
    .slice(0, 3000);

/* --------------------------------------------------- a stretch of life ------------------------------------------- */

const LIFE = `You write what the people of a company write to each other in their Slack over a stretch of time while the boss is not part of it. One answer covers several channels at once.
${STYLE}
How a stretch looks
- "minute" counts from the beginning of the stretch. Most happens during working hours of those who speak; exchanges come in bursts of a few minutes with long silences between them. Nobody writes while they are asleep, few when they are off work.
- Channels differ: a team channel goes on about one or two things for hours, the company-wide channel is quiet and mostly announcements, the social ones are silly. Not every channel has something every time.
- Whoever answers a message does it in its thread, with "thread" set to the number of that message; what is new stands in the channel. A good argument is a thread with many replies.
- Go on with what is already there: open questions get answered, promises are kept or broken, a joke comes back. Do not repeat a subject that is closed, and do not let everybody talk about the same fact.
- When a fact or a problem gives somebody a reason, they turn to the boss: @mention them in the channel, or write to them alone (to_boss). At most once in a stretch, often not at all. It is always about something concrete that this person wants, needs or fears, in their own words.
- Numbers: messages given are numbered. Your lines go on from <next>, one by one in the order you write them, and "thread" and reactions can point at those too.`;

export interface Stretch {
  channels: Channel[];
  from: Ms;
  to: Ms;
  count: number;
  lane: Lane;
  /** There is nothing yet: this is what somebody finds who scrolls up. */
  first?: boolean;
}

/** Writes for several channels in one go. What lies in the past is there at once, the rest arrives when its time comes. */
export async function goOn(wsId: Id, { channels, from, to, count, lane, first }: Stretch): Promise<number> {
  const ws = wsOf(wsId);
  if (!ws || !channels.length) return 0;
  const now = clock.now();
  const names = channels.map(({ name }) => name);
  const people = new Set<UserId>();
  for (const channel of channels)
    for (const id of speakersIn(ws, channel, { now: Math.min(now, to), anyTime: true, limit: first ? 9 : 7 }))
      if (people.size < 22) people.add(id);
  if (!people.size) return 0;
  const byHandle = new Map([...people].map((id) => [userOf(ws, id).handle, id]));
  const handles = [...byHandle.keys()];
  const numbers: Numbers = { byNumber: new Map(), next: 1 };
  const said = channels.map((c) => {
    const inside = [...people]
      .filter((id) => c.all || c.members.includes(id))
      .map((id) => userOf(ws, id).handle);
    return `<channel name="${c.name}">\n${placeOf(ws, c)}\nIn it: ${inside.join(', ')}\n${transcript(ws, c, numbers, { count: first ? 4 : 12 }) || '(nothing yet)'}\n</channel>`;
  });
  const facts = factsOf(ws, now);
  const links = facts.filter(({ url }) => url);
  const start = numbers.next;
  const span = Math.max(1, Math.round((to - from) / MINUTE));

  const since = tryService('hq')?.inside(ws.id)?.since;
  const answer = await brain.json({
    task: first ? 'slack.first' : 'slack.life',
    lane,
    system: LIFE,
    maxTokens: 6500,
    prompt: [
      companyBlock(ws, now, names.join(' ')),
      factBlock(facts),
      `<people>\n${[...people].map((id) => personLine(ws, id, now)).join('\n')}\n</people>`,
      ...said,
      `<next>${start}</next>`,
      `The stretch begins ${nowText(from)} and lasts ${span} minutes, until ${nowText(to)} (time of the boss).`,
      first
        ? 'This is the first thing the boss will ever read here, so it has to be plain at once what this company does and who these people are. The boss is new and people know it.'
        : '',
      since && since > from
        ? `${ws.name} got its new boss only ${nowText(since)}, ${Math.round((since - from) / MINUTE)} minutes into the stretch. Before that minute nobody knew who it would be, and nobody speaks to them or of them.`
        : ''
    ]
      .filter(Boolean)
      .join('\n'),
    schema: z.object({
      lines: z
        .array(
          z.object({
            in: z.enum(some(names)),
            by: z.enum(some(handles)),
            minute: z.number().describe(`0 to ${span}`),
            text: z.string(),
            thread: z
              .number()
              .nullable()
              .describe('number of the message it answers, null when it stands alone'),
            link: z
              .enum(some(['none', ...links.map(({ id }) => id)]))
              .describe('a fact whose address is attached, nearly always none')
          })
        )
        .describe(`about ${count}, in order of time`),
      reactions: z
        .array(
          z.object({
            to: z.number(),
            emoji: z.string().describe('one emoji'),
            by: z.array(z.enum(some(handles)))
          })
        )
        .describe(`0 to ${Math.ceil(count / 3)}`),
      to_boss: z
        .array(z.object({ by: z.enum(some(handles)), minute: z.number(), text: z.string() }))
        .describe('0 or 1, usually 0'),
      statuses: z
        .array(
          z.object({
            by: z.enum(some(handles)),
            emoji: z.string(),
            text: z.string().describe('under 6 words, empty to clear it')
          })
        )
        .describe('0 to 2 people whose status line changes')
    })
  });
  const still = wsOf(wsId);
  if (!still || !open(wsId)) return 0;

  const written = new Map<number, Message>();
  const plan = new Map<Id, Planned[]>();
  const past = new Map<Id, Message[]>();
  let last = from;
  answer.lines.slice(0, count + 14).forEach((line, i) => {
    const root = rootOf(line.thread, numbers, written);
    const by = byHandle.get(line.by);
    // An answer stands under what it answers, whatever channel was written down for it.
    const channel = channels.find(({ id, name }) => (root ? id === root.channelId : name === line.in));
    const text = clean(line.text, line.by);
    if (!channel || !by || !text) return;
    const minute = Number.isFinite(line.minute) ? clamp(line.minute, 0, span) : span;
    // Whoever wrote them down in order meant them in order.
    const at = Math.min(
      to,
      Math.max(from + minute * MINUTE + chaos.float(0, 50) * SECOND, last + 4 * SECOND)
    );
    if (!awake(still, by, at) && !atWork(still, by, at)) return;
    last = at;
    const link = links.find(({ id }) => id === line.link);
    const message: Message = {
      id: newId('m'),
      channelId: channel.id,
      by,
      at,
      kind: 'text',
      text: resolve(fromMarkdown(text), still),
      ...(root && { thread: root.thread ?? root.id }),
      ...(link?.url && { card: { title: link.title ?? link.text, url: link.url, app: link.app } }),
      provenance: 'fictional'
    };
    written.set(start + i, message);
    if (at <= clock.now()) past.set(channel.id, [...(past.get(channel.id) ?? []), message]);
    else plan.set(channel.id, [...(plan.get(channel.id) ?? []), { type: 'say', at, message, ambient: true }]);
  });
  for (const { to: n, emoji, by } of answer.reactions.slice(0, 20)) {
    const target = numbers.byNumber.get(n) ?? written.get(n);
    const symbol = emojiOnly(emoji);
    if (!target || !symbol) continue;
    const who = [...new Set(by)].flatMap((h) => byHandle.get(h) ?? []).filter((id) => id !== target.by);
    const fresh = [...past.values()].flat().find(({ id }) => id === target.id);
    if (fresh)
      fresh.reactions = [...(fresh.reactions ?? []), { emoji: symbol, by: who }].filter((r) => r.by.length);
    else
      for (const [i, id] of who.slice(0, 8).entries())
        plan.set(target.channelId, [
          ...(plan.get(target.channelId) ?? []),
          {
            type: 'react',
            at: Math.max(clock.now(), target.at) + chaos.float(0.4, 6) * MINUTE * (i + 1),
            messageId: target.id,
            by: id,
            emoji: symbol,
            ambient: true
          }
        ]);
  }
  for (const [id, list] of past) insert(id, list);
  for (const [id, items] of plan) enqueue(id, items);
  for (const { by, minute, text } of answer.to_boss.slice(0, 1)) {
    const id = byHandle.get(by);
    const at = Math.max(from + clamp(minute || 0, 0, span) * MINUTE, now + 20 * SECOND);
    if (id && text.trim()) writeAlone(still, id, clean(text, by), at);
  }
  editWs(wsId, (w) => {
    for (const { by, emoji, text } of answer.statuses.slice(0, 3)) {
      const id = byHandle.get(by);
      if (!id) continue;
      const profile = (w.profiles[id] ??= {});
      const symbol = emojiOnly(emoji);
      if (text.trim() && symbol) profile.status = { emoji: symbol, text: text.trim().slice(0, 60) };
      else delete profile.status;
    }
    for (const { id } of channels) w.writtenUntil[id] = Math.max(w.writtenUntil[id] ?? 0, to);
  });
  return written.size;
}

let writeAlone: (ws: Workspace, by: UserId, text: string, at: Ms) => void = () => {};
export const whoWritesAlone = (how: typeof writeAlone): void => void (writeAlone = how);

/* ------------------------------------------------- answers to the player ----------------------------------------- */

const ANSWER = `The boss of a company, or an event, has just made people in one Slack channel look up. You write what the people there write now.
${STYLE}
How they answer the boss
- ${WHO_DECIDES}
- Whoever is asked, mentioned, or responsible answers, in the way they are and with what they really think. Others only when they have something to add. Zero lines is right when nobody would write anything; a reaction is often enough.
- They are paid to work there, not to please. A clear and sensible order gets a short yes and is done. A vague one gets a question back. A bad one gets an objection from whoever would have to carry it out or live with it. What is illegal, dangerous, dishonest or plainly ruinous is refused, by name and in the open if need be. A threat, an insult or a careless line changes the room: silence, a dry joke, somebody who says it out loud.
- When two sides have been fighting and the boss decides, the loser does not cheer.
- "thread" is the number of the message they answer in its thread. A question of the boss is answered in its thread unless the channel is in the middle of a live exchange; in a thread everything stays in the thread.
- "wait" is the seconds before they begin to type: 2 to 20 for whoever is on it, up to 900 for somebody who comes back from a meeting.
- Nobody says that something is done, looked at, sent or changed unless a fact or a message says so. Whoever takes something on gets an entry in computer or plans; without it nothing happens.`;

const REACTS = `memory: only when somebody learned something about the boss worth remembering for weeks.`;

export interface Ask {
  thread?: Id;
  cause?: string;
  about?: UserId[];
  lane: Lane;
}

const trouble = (channelId: Id, problem?: BrainError['problem'] | 'error'): void =>
  live.set((s) => {
    if (problem) s.trouble[channelId] = problem;
    else delete s.trouble[channelId];
  });

/** Lets those in a conversation react to where it stands. */
export async function ask(channelId: Id, { thread, cause, about, lane }: Ask): Promise<number> {
  const channel = channelOf(channelId);
  const ws = wsOf(channel?.ws);
  if (!channel || !ws) return 0;
  const now = clock.now();
  const busy = workingHere(channelId, thread);
  const people = speakersIn(ws, channel, {
    about: [...(about ?? []), ...(channel.kind === 'group' ? channel.members : [])],
    now,
    limit: 13
  }).filter((id) => !busy.includes(id));
  if (!people.length) return 0;
  const pictures = messagesIn(channelId)
    .slice(-6)
    .flatMap((m) => m.files ?? []);
  if (pictures.length) await look(pictures.slice(-3));
  const byHandle = new Map(people.map((id) => [userOf(ws, id).handle, id]));
  const handles = [...byHandle.keys()];
  const numbers: Numbers = { byNumber: new Map(), next: 1 };
  const said = transcript(ws, channel, numbers, { count: 18, thread });
  const start = numbers.next;
  const free = handles.filter((h) => {
    const actor = getActor(byHandle.get(h)!);
    return actor && atComputer(actor, { app: 'slack', ref: placeRef(channelId, thread) });
  });
  const wide = channel.kind === 'channel';
  const lastOfMe = messagesIn(channelId).findLast((m) => m.by === ME && m.kind === 'text');
  const mine = [...numbers.byNumber].find(([, m]) => m.id === lastOfMe?.id)?.[0];
  live.set((s) => void (s.asking[channelId] = true));
  try {
    const checked =
      lane === 'ambient'
        ? ''
        : await lookUp({
            who: { name: ws.name, about: placeOf(ws, channel).slice(0, 500) },
            talk: channelId,
            lane,
            transcript: [...numbers.byNumber.values()].slice(-6).map((m) => ({
              from: m.by === ME ? ('player' as const) : ('other' as const),
              name: userOf(ws, m.by).handle,
              text: plain(m.text, ws)
            }))
          });
    const answer = await brain.json({
      task: lane === 'ambient' ? 'slack.event' : 'slack.answer',
      lane,
      system: `${ANSWER}\n${REACTS}`,
      maxTokens: 3500,
      prompt: [
        companyBlock(ws, now, lastOfMe && plain(lastOfMe.text, ws)),
        factBlock(factsOf(ws, now)),
        `<place>\n${placeOf(ws, channel)}${thread ? '\nThey are in a thread of this channel.' : ''}\n</place>`,
        `<people>\n${people.map((id) => personLine(ws, id, now)).join('\n')}\n</people>`,
        checked,
        `<messages>\n${said || '(nothing yet)'}\n</messages>`,
        busy.length > 0 &&
          `At their computer because of something asked here, they come back with it themselves and nobody speaks for them: ${busy.map((id) => userOf(ws, id).handle).join(', ')}`,
        `<next>${start}</next>`,
        cause
          ? `What makes them write now: ${cause}`
          : `React to the last message of the boss${mine ? `, number ${mine}. Answers to it carry ${mine} in "thread", also when they are about something further up` : ''}. ${lastOfMe ? saidWithout(textOf(lastOfMe, ws)) : ''}`
      ]
        .filter(Boolean)
        .join('\n'),
      schema: z.object({
        lines: z
          .array(
            z.object({
              by: z.enum(some(handles)),
              text: z.string(),
              thread: z.number().nullable(),
              wait: z.number().describe('seconds')
            })
          )
          .describe('0 to 6'),
        reactions: z
          .array(
            z.object({ by: z.enum(some(handles)), to: z.number(), emoji: z.string().describe('one emoji') })
          )
          .describe('0 to 6'),
        computer: free.length
          ? z
              .array(
                z.object({
                  by: z.enum(some(free)),
                  what: z
                    .string()
                    .describe(
                      'what exactly they set out to do, with every name, address and wish it takes: the whole order of the boss, also the part somebody had a doubt about'
                    ),
                  minutes: z.number().describe('in how many minutes they start, 0 for right away')
                })
              )
              .describe(
                `empty unless the boss wants something done that one person can do in one sitting. Somebody who now goes to ${WHAT_HANDS_DO}. They can also change the company's website, and do everything on its accounts there: on X post, delete, pin, edit, answer, repost, follow and change the profile; on Hugging Face, GitHub, Discord, LinkedIn, YouTube and in the app store publish, change, gate, hide, archive, answer and delete.`
              )
          : z.array(z.object({ by: z.string(), what: z.string(), minutes: z.number() })).describe('empty'),
        plans: z
          .array(
            z.object({
              by: z.enum(some(handles)),
              wanted: z.string().describe('what the boss wants, 3 to 9 words'),
              what: z
                .string()
                .describe('what exactly will be done, by whom, what could go wrong; under 50 words'),
              costUsd: z
                .number()
                .describe('all the company pays for it, at real prices, 0 when it is only their time'),
              days: z.number().describe('working days it really takes')
            })
          )
          .describe(
            'usually empty. For what takes days, money or several people: the one responsible puts a plan under their message that the boss approves or declines with a button.'
          ),
        deeds: z
          .array(
            z.object({
              by: z.enum(some(handles)),
              what: z.string().describe('one sentence: what they do, to whom, why')
            })
          )
          .describe(
            'almost always empty. Something of consequence somebody now goes and does outside this chat because of it: resigns, calls a lawyer, writes to a journalist, organises the staff.'
          ),
        memory: z
          .array(
            z.object({
              by: z.enum(some(handles)),
              note: z.string(),
              feeling: z.number().describe('-10 to 10')
            })
          )
          .describe('0 to 2'),
        round: z
          .object({
            mood: z.number().describe('-10 to 10: how it moves the whole company'),
            words: z.string().describe('how it goes round, in one sentence as colleagues tell it'),
            leaks: z
              .enum(['no', 'x', 'press'])
              .describe(
                'somebody passes a screenshot to the outside; only for something outsiders would gasp or laugh at'
              ),
            post: z
              .string()
              .nullable()
              .describe('for x: what the anonymous account writes above the screenshot, else null')
          })
          .nullable()
          .describe(
            'null for ordinary messages. Only when what the boss just wrote is something people tell each other: careless, cruel, generous, brave, embarrassing.'
          )
      })
    });
    trouble(channelId);
    if (!channelOf(channelId) || !open(ws.id)) return 0;

    const items: Planned[] = [];
    const written = new Map<number, Message>();
    let at = clock.now();
    let before: UserId | undefined;
    answer.lines.slice(0, 7).forEach((line, i) => {
      const by = byHandle.get(line.by);
      const text = clean(line.text, line.by);
      if (!by || !text) return;
      const meant = rootOf(line.thread, numbers, written);
      // The boss looks for the answer under what they wrote, not under what it is about.
      const root = meant && lastOfMe && !cause && meant.at < lastOfMe.at ? lastOfMe : meant;
      const typing = typingMs(text, by);
      const wait = clamp(Number.isFinite(line.wait) ? line.wait : 6, 0, items.length ? 900 : 40) * SECOND;
      const typingFrom = at + (before === by ? SECOND : wait * (items.length ? 1 : 0.4));
      at = Math.max(at + SECOND, typingFrom + typing * (before && before !== by ? 0.7 : 1));
      before = by;
      const message: Message = {
        id: newId('m'),
        channelId,
        by,
        at,
        kind: 'text',
        text: resolve(fromMarkdown(text), ws),
        ...(thread ? { thread } : root && wide ? { thread: root.thread ?? root.id } : {}),
        provenance: 'fictional'
      };
      written.set(start + i, message);
      items.push({ type: 'say', at, typingFrom, message });
    });
    const lastWords = (by: UserId): Ms =>
      items.findLast((x) => x.type === 'say' && x.message.by === by)?.at ?? clock.now() + 4 * SECOND;
    for (const { by, to, emoji } of answer.reactions.slice(0, 8)) {
      const id = byHandle.get(by);
      const target = numbers.byNumber.get(to) ?? written.get(to);
      const symbol = emojiOnly(emoji);
      if (id && target && symbol && target.by !== id)
        items.push({
          type: 'react',
          at: Math.max(clock.now(), target.at) + chaos.float(3, 70) * SECOND,
          messageId: target.id,
          by: id,
          emoji: symbol
        });
    }
    for (const { by, what, minutes } of inOneSitting<{ by: string; what: string; minutes: number }>(
      answer.computer
    ).slice(0, 2)) {
      const id = byHandle.get(by);
      if (id && what.trim().length > 8)
        items.push({
          type: 'act',
          at: lastWords(id) + 2 * SECOND,
          by: id,
          act: 'hands',
          args: { goal: what.trim(), minutes: clamp(minutes || 0, 0, 24 * 60), thread }
        });
    }
    for (const { by, wanted, what, costUsd, days } of answer.plans.slice(0, 1)) {
      const id = byHandle.get(by);
      if (id && what.trim().length > 8)
        items.push({
          type: 'act',
          at: lastWords(id) + 3 * SECOND,
          by: id,
          act: 'plan',
          args: { wanted, what, cost: costUsd, days, thread: thread ?? rootFor(written, id) ?? lastOfMe?.id }
        });
    }
    for (const { by, what } of answer.deeds.slice(0, 1)) {
      const id = byHandle.get(by);
      if (id && what.trim().length > 10)
        items.push({
          type: 'act',
          at: lastWords(id) + MINUTE,
          by: id,
          act: 'deed',
          args: { text: what.trim() }
        });
    }
    if (answer.round && wide && lastOfMe && now - lastOfMe.at < HOUR && !cause)
      items.push({
        type: 'act',
        at: clock.now() + 2 * MINUTE,
        by: people[0],
        act: 'round',
        args: {
          mood: clamp(answer.round.mood || 0, -10, 10),
          words: answer.round.words,
          leaks: answer.round.leaks,
          post: answer.round.post ?? undefined,
          message: lastOfMe.id
        }
      });
    if (lane === 'ambient') for (const item of items) item.ambient = true;
    enqueue(channelId, items);
    for (const { by, note, feeling } of answer.memory.slice(0, 3)) {
      const id = byHandle.get(by);
      if (id && note.trim()) noteAbout(id, note.trim().slice(0, 240), clamp(feeling || 0, -10, 10), 3);
    }
    return written.size;
  } finally {
    live.set((s) => void delete s.asking[channelId]);
  }
}

const rootFor = (written: Map<number, Message>, by: UserId): Id | undefined =>
  [...written.values()].findLast((m) => m.by === by && m.thread)?.thread;

/** One conversation, or one thread in it, as an address for whoever works for it at their computer. */
export const placeRef = (channelId: Id, thread?: Id): Id => (thread ? `${channelId}/${thread}` : channelId);

const talkKey = (channelId: Id, thread?: Id): string => `slack:talk:${placeRef(channelId, thread)}`;

function onMine(message: Message): void {
  const channel = channelOf(message.channelId);
  if (message.by !== ME || message.kind !== 'text' || message.onlyMe || !channel || channel.kind === 'dm')
    return;
  const ws = wsOf(channel.ws);
  if (!ws) return;
  dropUnsaid(channel.id);
  trouble(channel.id);
  const called = [...message.text.matchAll(/<@([^>]+)>/g)].flatMap(([, id]) => (id === ME ? [] : [id]));
  const now = clock.now();
  const asleep = called.filter((id) => !awake(ws, id, now) && !atWork(ws, id, now));
  // Whoever is asleep reads it in the morning; the others now.
  schedule(
    'slack.talk',
    { channelId: channel.id, thread: message.thread, about: called.filter((id) => !asleep.includes(id)) },
    { in: chaos.float(1.6, 3) * SECOND, key: talkKey(channel.id, message.thread) }
  );
  if (asleep.length)
    schedule(
      'slack.talk',
      {
        channelId: channel.id,
        thread: message.thread ?? message.id,
        about: asleep,
        cause: `${asleep.map((id) => userOf(ws, id).handle).join(' and ')} slept when the boss wrote "${plain(message.text, ws).slice(0, 200)}" and sees it now, unless it was answered already.`
      },
      { at: nextShift(ws, asleep[0], now) + 9 * MINUTE, key: `slack:later:${message.id}` }
    );
}

/** Something happened that those in a channel would talk about. */
export function talkSoon(
  channelId: Id,
  cause: string,
  options: { within?: Ms; about?: UserId[]; thread?: Id } = {}
): void {
  schedule(
    'slack.talk',
    { channelId, cause, about: options.about, thread: options.thread, ambient: true },
    { in: chaos.float(0.3, 1) * (options.within ?? 4 * MINUTE), key: talkKey(channelId, options.thread) }
  );
}

/* ----------------------------------------------------- its own pace ----------------------------------------------- */

/** How far ahead a stretch is written, with Slack open and without. */
const AHEAD = { open: 100 * MINUTE, closed: 4 * HOUR };
const running = new Set<Id>();

const lookedAt = (wsId: Id): Channel | undefined => {
  const { open: at } = live.get();
  return at?.ws === wsId && document.visibilityState === 'visible' ? channelOf(at.channelId) : undefined;
};
export const isOpen = (wsId: Id): boolean =>
  live.get().open?.ws === wsId && document.visibilityState === 'visible';

/** The channels that have something to talk about, those the player looks at or lives in first. */
function pick(ws: Workspace, now: Ms, most: number): Channel[] {
  const shown = lookedAt(ws.id);
  return Object.values(ws.channels)
    .filter((c) => c.kind === 'channel' && !c.archived && (c.all || c.members.length > 1))
    .map((c) => {
      const list = messagesIn(c.id);
      const last = list.at(-1);
      const quiet = now - (last?.at ?? 0);
      const waiting = !!last && last.by !== ME && /\?\s*$/.test(last.text);
      return {
        c,
        score:
          (c.id === shown?.id ? 100 : 0) +
          (list.some((m) => m.by === ME && now - m.at < 2 * DAY) ? 20 : 0) +
          (waiting ? 10 : 0) +
          Math.min(20, quiet / HOUR) +
          (c.joined ? 8 : 0) +
          (list.length ? 6 : 0) +
          chaos.float(0, 10) -
          (pendingIn(c.id).length ? 40 : 0)
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, most)
    .map(({ c }) => c);
}

/** Somebody has the last words of the player in front of them, or the answer is on its way. */
const answering = (channelId: Id): boolean =>
  !!live.get().asking[channelId] ||
  pendingTasks('slack.talk').some(({ payload }) => payload.channelId === channelId) ||
  pendingIn(channelId).some((item) => item.type === 'say' && !item.ambient);

/** Is anybody at their desk at some time between these two? */
function anybody(ws: Workspace, from: Ms, to: Ms): boolean {
  const ids = staffOf(ws).map(({ actorId }) => actorId);
  for (let t = from; t <= to; t += 30 * MINUTE)
    if (ids.filter((id) => atWork(ws, id, t)).length > 1) return true;
  return false;
}

export function lookAround(now: Ms = clock.now()): void {
  for (const ws of Object.values(slack.get().byId)) {
    if (ws.stage !== 'ready' || !ws.entered || !open(ws.id) || running.has(ws.id)) continue;
    if (pendingTasks('slack.live').some(({ payload }) => payload.ws === ws.id)) continue;
    const here = isOpen(ws.id);
    const shown = lookedAt(ws.id);
    // The channel on the screen has gone quiet: somebody there says something, now and then.
    const quiet =
      !!shown &&
      shown.kind === 'channel' &&
      !pendingIn(shown.id).length &&
      now - (messagesIn(shown.id).at(-1)?.at ?? 0) > 12 * MINUTE &&
      now >= (ws.writtenUntil[shown.id] ?? 0) - 70 * MINUTE &&
      anybody(ws, now, now + 20 * MINUTE);
    const due = now >= ws.livedAt - 5 * MINUTE;
    if (!due && !quiet) continue;
    const from = due ? Math.max(Math.min(ws.livedAt, now), now - 14 * HOUR) : now;
    const to = now + (here ? AHEAD.open : AHEAD.closed);
    editWs(ws.id, (w) => {
      if (due) w.livedAt = to;
      if (shown) w.writtenUntil[shown.id] = to;
    });
    // Nobody works at night, and nobody writes about it.
    if (due && !quiet && !anybody(ws, from, to)) continue;
    const gap = (now - from) / HOUR;
    const channels = due ? pick(ws, now, gap > 5 ? 6 : 4) : shown ? [shown] : [];
    schedule(
      'slack.live',
      {
        ws: ws.id,
        channelIds: channels.map(({ id }) => id),
        from,
        to,
        count: due ? Math.round(clamp(12 + gap * 1.5, 12, 30)) : 7
      },
      { in: 0, key: `slack:live:${ws.id}` }
    );
  }
}

/** The player opens a channel nobody has looked into yet: it has a past. */
export function openChannel(channelId: Id): void {
  const channel = channelOf(channelId);
  const ws = wsOf(channel?.ws);
  if (!channel || !ws || channel.kind !== 'channel' || ws.stage !== 'ready') return;
  if (ws.writtenUntil[channelId] || channel.by === ME || running.has(channelId)) return;
  if (messagesIn(channelId).filter(({ kind }) => kind === 'text').length > 3) return;
  if (!brainAvailable('live')) return;
  running.add(channelId);
  trouble(channelId);
  const now = clock.now();
  live.set((s) => void (s.asking[channelId] = true));
  goOn(ws.id, {
    channels: [channel],
    from: now - 26 * HOUR,
    to: now + 40 * MINUTE,
    count: 11,
    lane: 'live',
    first: true
  })
    .catch((error: unknown) => trouble(channelId, error instanceof BrainError ? error.problem : 'error'))
    .finally(() => {
      running.delete(channelId);
      live.set((s) => void delete s.asking[channelId]);
    });
}

const later = (error: unknown): { retryIn: Ms } | undefined =>
  error instanceof BrainError
    ? { retryIn: ['rate_limited', 'network', 'bad_output'].includes(error.problem) ? MINUTE : 15 * MINUTE }
    : undefined;

export function startTalk(): Unsubscribe[] {
  return [
    bus.on('slack.message', onMine),
    onTask('slack.talk', async ({ channelId, thread, cause, about, ambient }, task) => {
      const channel = channelOf(channelId);
      if (!channel || !open(channel.ws) || (thread && !messageOf(channelId, thread))) return;
      const lane = ambient ? 'ambient' : 'react';
      if (!brainAvailable(lane)) {
        if (ambient) return;
        trouble(channelId, 'budget');
        return { retryIn: 15 * MINUTE };
      }
      if (live.get().asking[channelId]) return { retryIn: 3 * SECOND };
      try {
        await ask(channelId, { thread, cause, about, lane });
      } catch (error) {
        if (ambient) return;
        trouble(channelId, error instanceof BrainError ? error.problem : 'error');
        if (clock.now() - (task.since ?? task.at) < 12 * HOUR) return later(error);
      }
    }),
    onTask('slack.live', async ({ ws: id, channelIds, from, to, count, first }) => {
      const ws = wsOf(id);
      if (!ws || !open(id) || running.has(id)) return;
      const lane = first ? 'react' : 'ambient';
      if (!brainAvailable(lane)) return first ? { retryIn: 10 * MINUTE } : undefined;
      // Where the boss is being answered right now, a second hand would write the same answer again.
      const channels = channelIds.flatMap((c) =>
        ws.channels[c] && (first || !answering(c)) ? [ws.channels[c]] : []
      );
      if (!channels.length) return;
      running.add(id);
      try {
        await goOn(id, {
          channels,
          from,
          to: Math.max(to, clock.now()),
          count,
          lane,
          first
        });
      } catch (error) {
        if (first) return later(error);
      } finally {
        running.delete(id);
      }
    })
  ];
}
export { findMember };
