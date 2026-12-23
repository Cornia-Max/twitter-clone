import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { strikesOf } from '@/world/actors';
import { inHomeTime } from '@/world/brief';
import { publicServer } from './catalogue';
import { plainText } from './markdown';
import { permissionsIn } from './permissions';
import { employeeOf, isAround, localTime, nameIn, onShift, presenceOf, userOf, zoneOf } from './people';
import { canSee } from './servers';
import { channelOf, messagesIn, myId } from './state';
import { othersIn } from './dms';
import { workChannel } from './templates';
import { readable } from '@/world/pay';
import { look, saidWithout, shown } from '@/world/pictures';
import { getPlayer } from '@/world/player';
import { insideMark } from '@/world/story/door';
import { standMark } from '@/world/fans/mark';
import type { Channel, Message, Server, UserId } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';

export const CHAT_SYSTEM = `You write the next stretch of conversation in ONE Discord channel. You get who is around, the messages so far (numbered) and what is true in this world. You decide who says something, what, in which order and how long after the previous message.

Who speaks
- Only people from <people>, by handle. Most people who are online say nothing. Zero messages is right when nobody would answer or everything is said.
- If the player asked, mentioned or replied to someone, or said something that is that person's business, that person answers unless they have a reason not to. Others join only if they have something to add, a joke, or a different opinion.
- People talk to each other, not only to the player. They interrupt, drift, disagree, answer only half, correct themselves in a second message, or leave a question hanging. One person may send two or three short messages in a row.
- "wait" is the seconds of silence before they start typing: 2 to 15 in a live exchange, 30 to 300 when someone comes back to it.

How they write
- Discord chat, not posts or mail: mostly one line, often a fragment, lowercase if that is their voice. No greetings unless they just arrived, no sign-offs, no headings, no bullet lists in casual talk.
- Use Discord formatting only where a person would: backticks for commands and values, code blocks with a language for code or logs, > quotes, ||spoilers||. Mention people as @handle and channels as #channel when they would really ping.
- Keep each person's voice, temper and history with the player. Nobody flatters the player, nobody summarises, nobody speaks for others.

What is true
- Use only the facts given. Never invent outages, measurements, results, prices, releases, dates or news. People can be wrong or unsure in ways others correct, and they can talk freely about their own day, taste and past experience.
- What was done at a computer stands in <at_their_computers>, and nothing else was. Nobody writes that they opened, read, cloned, ran, tried, checked, saw, fixed, pushed or renewed something that does not stand there next to their own name, not even in passing: they have not looked. Whoever has not looked can guess and say that it is a guess, ask, or go and look. A commit, a number, an error or a file is only named the way it stands there or in the messages.
- A key or token belongs to the player. Only the player can delete or renew it, and somebody who was sent one in private never gives a lecture about it.
- Real companies and public figures may be discussed the way fans and critics do, but never quoted or credited with things not in the facts.

Kinds of server
- company: the people are paid staff with jobs. They know the product, talk about the work listed, push back on bad ideas and unclear requests, ask who decides, say when something is late or broken, and also just chat. The player is their boss, not their idol.
- community: strangers and users who came because of what the player made. They ask questions, report problems that are in the facts, help each other, complain about prices and changes, sometimes troll. Moderators keep order.
- public: a community that exists without the player. To them the player is just another member unless they remember them. New faces get no special attention.

reactions: an emoji somebody puts on a message, by its number. Your own first message has the number given as <next>, the following ones count up from there, and replyTo and reactions can use those too.
memory: only when someone learned something about the player worth remembering for weeks. feeling is how much it moved them, usually -3 to 3.`;

export const HISTORY_SYSTEM = `You write a stretch of conversation that ALREADY took place in ONE Discord channel, as it would be found when scrolling up: oldest message first.
It is real chat between people who know each other a little: several subjects, some overlapping, some dropped, jokes, a question that got a proper answer, a question nobody answered. Vary length wildly, most messages are one short line. One person may send several messages in a row. Nobody is introduced or explained.
Only people from <people> speak, by handle, each in their own voice. "wait" is the seconds that passed since the message before: 5 to 60 inside an exchange, hundreds or thousands between subjects.
Discord formatting only where a person would use it: backticks for commands and values, code blocks for logs, > quotes, ||spoilers||.
Use only the facts and news lines given. Never invent news, releases, measurements of real products or quotes of real people; people can talk freely about their own life, projects, purchases, taste and problems. When a message shares one of the <news> lines set "link" to its id, and write what a person would say about it, not the headline.
The player is not part of it and is not mentioned.`;

/** Who could speak here now, most relevant first. */
export function speakersFor(
  channel: Channel,
  server: Server | undefined,
  options: { about?: UserId[]; limit?: number; everyone?: boolean; now?: Ms } = {}
): Actor[] {
  const { about = [], limit = 12, everyone = false, now = clock.now() } = options;
  const recent = messagesIn(channel.id).slice(-20);
  const last = recent.at(-1);
  const ids = server ? Object.keys(server.members) : othersIn(channel);
  const home = channel.kind === 'thread' ? channelOf(channel.parentId) : channel;
  return ids
    .flatMap((id) => {
      if (id === myId()) return [];
      const { actor } = userOf(id);
      if (!actor?.simulatable || actor.relation.blockedPlayer) return [];
      if (server && (!home || !permissionsIn(server, id, home, now).has('send'))) return [];
      if (server && !canSee(server, channel, id)) return [];
      const around = isAround(id, now);
      const wanted = about.includes(id);
      if (!around && !wanted && !everyone && server) return [];
      const spoke = recent.findLastIndex(({ authorId }) => authorId === id);
      const employee = employeeOf(id);
      const score =
        (wanted ? 100 : 0) +
        (last?.text.includes(`<@${id}>`) ? 60 : 0) +
        (spoke >= 0 ? 12 + spoke : 0) +
        (around ? 8 : 0) +
        actor.traits.activity * 10 +
        (employee && workChannel(employee.department || employee.title) === home?.name ? 14 : 0) +
        (server?.members[id].roleIds.length ? 4 : 0) +
        ((now / 1000 + id.length * 7919) % 5);
      return [{ actor, score }];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ actor }) => actor);
}

const level = (value: number, low: string, high: string): string =>
  value < 0.3 ? low : value > 0.7 ? high : '';

export function personLine(actor: Actor, server: Server | undefined, now: Ms): string {
  const employee = employeeOf(actor.id);
  const { hour } = localTime(zoneOf(actor), now);
  const clockTime = `${Math.floor(hour)}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
  const roles = server?.roles
    .filter(
      ({ id, name }) =>
        id !== server.id && name !== 'Regular' && server.members[actor.id]?.roleIds.includes(id)
    )
    .map(({ name }) => name);
  const { traits: t, relation } = actor;
  const mood = [
    level(t.warmth, 'cold', 'warm'),
    level(t.temper, 'patient', 'short fuse'),
    level(t.humor, 'serious', 'jokes a lot'),
    level(t.skepticism, 'trusting', 'sceptical')
  ]
    .filter(Boolean)
    .join(', ');
  const strikes = strikesOf(actor, now);
  return [
    `${userOf(actor.id).username} = ${nameIn(server, actor.id)}`,
    employee
      ? `${employee.title} at the player's company${employee.currentTask ? `, busy with: ${employee.currentTask}` : ''}${employee.morale < 0.4 ? ', unhappy at work' : ''}${onShift(actor, now) ? ', at work' : ', off work'}`
      : [actor.occupation, actor.age].filter(Boolean).join(', '),
    `local time ${clockTime}, ${presenceOf(actor.id, now)}`,
    `writes: ${actor.voice}`,
    mood,
    employee && server?.kind === 'company' && tryService('workforce')?.mindOf(employee.id),
    actor.interests.length > 0 && !employee && `into ${actor.interests.slice(0, 3).join(', ')}`,
    roles?.length ? `role: ${roles.join(', ')}` : '',
    relation.familiarity >= 3 || relation.notes.length
      ? `knows the player (feels ${Math.round(relation.sentiment)} of 100)${
          relation.notes.length
            ? `, remembers: ${relation.notes
                .slice(-2)
                .map(({ text }) => text)
                .join(' ')}`
            : ''
        }`
      : '',
    strikes > 3 ? 'fed up with the player' : '',
    insideMark(actor),
    !employee && standMark(actor)
  ]
    .filter(Boolean)
    .join('; ');
}

/** The latest pictures are looked at before anybody answers them. `lineText` then tells what they say. */
export const seeFiles = (channelId: Id): Promise<void> =>
  look(
    messagesIn(channelId)
      .slice(-5)
      .flatMap(({ attachments = [] }) => attachments)
      .filter(({ kind }) => kind !== 'file' && kind !== 'audio')
      .slice(-4)
  );

/** What a GIF without a word says to the room, for the end of the question. */
export function wordless(message: Message | undefined): string {
  const file = message?.text.trim() ? undefined : message?.attachments?.at(-1);
  return file && file.kind !== 'file' ? saidWithout(`[${shown(file)}]`) : '';
}

export function lineText(message: Message, server: Server | undefined): string {
  const text = readable(
    plainText(message.text, {
      user: (id) => (id === myId() ? playerHandle() : userOf(id).username),
      role: (id) => server?.roles.find((role) => role.id === id)?.name ?? 'role',
      channel: (id) => channelOf(id)?.name ?? 'channel'
    })
  );
  const extras = [
    ...(message.attachments ?? []).map((file) => {
      const shows = file.kind === 'file' ? file.alt?.slice(0, 1500) : shown(file);
      // A GIF from the search is called what it shows; its name says nothing more.
      const name = file.kind === 'gif' && file.name === file.alt ? undefined : (file.name ?? file.alt);
      const what = [name, shows !== name && shows].filter(Boolean).join(', ');
      return `[${file.kind}: ${what || 'attachment'}]`;
    }),
    message.poll &&
      `[poll: ${message.poll.question} (${message.poll.options.map((o) => `${o.text}: ${o.votes.length}`).join(', ')})]`,
    ...(message.embeds ?? []).map(
      (embed) => `[link preview: ${[embed.site, embed.title].filter(Boolean).join(': ').slice(0, 160)}]`
    )
  ];
  return [text.length > 1200 ? `${text.slice(0, 1200)} […]` : text, ...extras].filter(Boolean).join(' ');
}
export const playerHandle = (): string => userOf(myId()).username || 'player';

/** The numbered transcript, and which number is which message. */
export function transcriptOf(
  channel: Channel,
  server: Server | undefined,
  options: { count?: number; before?: Ms } = {}
): { text: string; numbers: Map<number, Message> } {
  const { count = 24, before = Infinity } = options;
  const all = messagesIn(channel.id).filter(({ ephemeral, at }) => !ephemeral && at < before);
  const latest = all.slice(-count);
  const numbers = new Map<number, Message>();
  const zone = getPlayer()?.home.timezone;
  let day = '';
  const lines = latest.flatMap((message, i) => {
    const n = i + 1;
    numbers.set(n, message);
    const date = new Date(message.at);
    const today = date.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      timeZone: zone
    });
    const header = today !== day ? [`-- ${today} --`] : [];
    day = today;
    const time = date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone });
    const who =
      message.authorId === myId() ? `${playerHandle()} (player)` : userOf(message.authorId).username;
    const reply = message.replyToId ? latest.findIndex(({ id }) => id === message.replyToId) + 1 : 0;
    const reactions = message.reactions?.length
      ? ` {${message.reactions.map((r) => `${r.emoji.replace(/<a?:(\w+):[^>]+>/, ':$1:')}${r.by.length}`).join(' ')}}`
      : '';
    const body =
      message.kind === 'text' || message.kind === 'app'
        ? `${who}: ${lineText(message, server)}`
        : message.kind === 'join'
          ? `(${who} joined the server)`
          : message.kind === 'boost'
            ? `(${who} boosted the server)`
            : `(${who}: ${message.kind})`;
    return [...header, `#${n} [${time}] ${reply ? `(reply to #${reply}) ` : ''}${body}${reactions}`];
  });
  return { text: lines.join('\n') || '(nothing yet)', numbers };
}

const termsOf = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** What the player told them here longer ago about what is being talked about now: whoever is asked again can scroll up. */
export function saidEarlier(channel: Channel, server: Server | undefined, last = 24): string {
  const all = messagesIn(channel.id).filter(({ ephemeral }) => !ephemeral);
  const first = all.at(-last);
  if (!first) return '';
  const topic = termsOf(
    [
      ...all.slice(-12).map(({ text }) => text),
      ...(server?.kind === 'company' ? (tryService('workforce')?.work() ?? []) : [])
        .filter(({ status }) => status === 'doing' || status === 'blocked')
        .map(({ title, result }) => `${title} ${result ?? ''}`)
    ].join(' ')
  );
  // Only what says something: a question tells nobody anything, and a word that is in every message says nothing either.
  const told = all
    .slice(0, -last)
    .filter(({ authorId, text }) => authorId === myId() && !text.trim().endsWith('?'))
    .map((message) => ({ message, terms: termsOf(message.text) }));
  const often = new Map<string, number>();
  for (const { terms } of told) for (const term of terms) often.set(term, (often.get(term) ?? 0) + 1);
  return told
    .map(({ message, terms }) => {
      const shared = [...terms].filter((term) => topic.has(term));
      return {
        message,
        shared: shared.length,
        fits:
          shared.reduce((sum, term) => sum + Math.log(1 + told.length / often.get(term)!), 0) /
          Math.sqrt(terms.size)
      };
    })
    .filter(({ shared }) => shared > 1)
    .sort((a, b) => b.fits - a.fits || b.message.at - a.message.at)
    .slice(0, 8)
    .sort((a, b) => a.message.at - b.message.at)
    .map(
      ({ message }) =>
        `- ${inHomeTime(message.at, { month: 'short', day: 'numeric' })}: ${lineText(message, server).slice(0, 400)}`
    )
    .join('\n');
}

export function placeText(channel: Channel, server: Server | undefined): string {
  if (!server) {
    const names = othersIn(channel).map((id) => userOf(id).username);
    return `A private group chat${channel.name ? ` named "${channel.name}"` : ''} of the player (${playerHandle()}) and ${names.join(', ')}.`;
  }
  const kind = server.kind === 'company' ? 'company' : server.kind === 'own' ? 'community' : 'public';
  const home = channel.kind === 'thread' ? channelOf(channel.parentId) : undefined;
  const entry = publicServer(server.catalogueId);
  const owner = server.ownerId === myId() ? 'The player owns it.' : '';
  const real = entry?.real;
  const role = server.members[myId()]?.roleIds
    .map((id) => server.roles.find((r) => r.id === id)?.name)
    .filter(Boolean);
  const joined = server.members[myId()]?.joinedAt;
  return [
    `Server: "${server.name}" (kind: ${kind}). ${owner} ${entry?.vibe ?? server.description ?? ''}`.trim(),
    real
      ? `It is a copy of the Discord server of that name with its ${real.members} members, ${real.online} online: strangers who mostly do not know each other. Everybody here is invented; nobody is, quotes or claims to be a real employee, founder or creator. Staff know what is public about their organisation and speak only as far as staff on Discord would: careful with plans, dates and other people's accounts, "can't share anything on that" when it is so, a link to support where that is what they would do. Members answer questions about the product as well as they know it.`
      : '',
    kind === 'public' && server.rules?.length
      ? `Rules here: ${server.rules
          .slice(0, 9)
          .map((rule, i) => `${i + 1}. ${rule.slice(0, 110)}`)
          .join(' ')}`
      : '',
    home
      ? `Channel: ${home.kind === 'forum' ? 'the post' : 'the thread'} "${channel.name}" in #${home.name}${home.topic ? ` (${home.topic})` : ''}`
      : `Channel: #${channel.name}${channel.topic ? ` (${channel.topic})` : ''}`,
    `The player's handle is ${playerHandle()}${role?.length ? `, role ${role.join(', ')}` : ''}${kind === 'public' && joined && clock.now() - joined < 2 * DAY ? ', joined recently' : ''}.`,
    server.emojis.length
      ? `Custom emoji: ${server.emojis
          .slice(0, 20)
          .map(({ name }) => `:${name}:`)
          .join(' ')}`
      : ''
  ]
    .filter(Boolean)
    .join('\n');
}
