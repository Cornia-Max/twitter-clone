import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { inHomeTime } from '@/world/brief';
import { journal } from '@/world/journal';
import { getPlayer, playerName } from '@/world/player';
import { factsFor } from './facts';
import { insertMessages, markUnread } from './messages';
import { keepActor, localTime, userOf } from './people';
import { personLine, placeText, speakersFor, transcriptOf } from './prompt';
import { resolveText } from './resolve-text';
import { live, messagesIn } from './state';
import type { Channel, Message, Server } from './types';
import type { Ms } from '@/contracts/common';

/* The player did not look in for a while: the others went on, and what they told each other stands in the channel. */

const AWAY = `You know ONE Discord channel from the inside and tell what was written there on the days when the player, who runs the place, did not look in. It is read by scrolling: oldest first, with day and time.
These are particular people with lives of their own, not a cast around the player. Days differ: one with a whole exchange, some with a single line, some with nothing, weekends mostly empty among colleagues. They ask each other things and get an answer or none, tell what is going on with them, share what they are stuck with, joke, get on each other's nerves, make up. What they have against the player they may say in front of each other, hint at, or keep to themselves; it is a channel the player can read.
In a company the subject is mostly the work that is given and how it goes; in a community what brought people there, and whatever comes up among people who meet there.
- Only people from <people>, by handle, each in their own voice and at hours when they are up. Nobody answers themselves. No two people write alike.
- Chat, not mail: mostly one short line, often a fragment, no greetings and sign-offs, no lists.
- The facts are what <diary>, <work> and the rest give, with their dates: before its day nobody knows a thing, and what only one person knows the others do not. Nobody claims to have finished, tested, sent, fixed, posted or paid something that does not stand there. They may talk freely about their own day, family, food, weather, taste and plans.
- Nothing already said is said again, and nobody waits for the player in every line: whoever has asked once goes on with their life.`;

const LONGEST = 14 * DAY;

/** When a clock at home showed this hour of this day. */
function momentAt(day: Ms, time: string): Ms | null {
  const [, h, m] = /^(\d{1,2}):(\d{2})/.exec(time.trim()) ?? [];
  if (!h || Number(h) > 23) return null;
  const zone = getPlayer()?.home.timezone ?? 'UTC';
  return day + (Number(h) + Number(m) / 60 - localTime(zone, day).hour) * HOUR;
}

/** What happened in that time to the people here, and who of them knows it. */
function diaryOf(server: Server, from: Ms, until: Ms): string {
  const here = (id: string): boolean => !!server.members[id];
  return journal
    .get()
    .entries.filter(({ at, who }) => at > from && at < until && who.some(here))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 24)
    .sort((a, b) => a.at - b.at)
    .map((entry) => {
      const day = inHomeTime(entry.at, { weekday: 'short', month: 'short', day: 'numeric' });
      const knows = entry.who.filter(here).map((id) => userOf(id).username);
      return `- ${day}: ${oneLine(entry.text).slice(0, 240)}${entry.public ? '' : ` (only ${knows.join(' and ')} know${knows.length > 1 ? '' : 's'})`}`;
    })
    .join('\n');
}

/** Whether days went by here that nobody has told yet. `before`: when the player was here last. */
export function missed(channel: Channel, server: Server, before: Ms | undefined): Ms | null {
  const now = clock.now();
  if (!before || now - before < 20 * HOUR || channel.kind !== 'text' || !brainAvailable('react')) return null;
  const all = messagesIn(channel.id).filter(({ kind }) => kind === 'text');
  // Somewhere people never talked they did not begin to because the player is away.
  if (channel.id !== server.systemChannelId && all.length < 6) return null;
  const from = Math.max(before, now - LONGEST);
  return all.filter(({ at }) => at > from).length < 1 + (now - from) / DAY ? from : null;
}

export async function tellDays(channel: Channel, server: Server, from: Ms): Promise<void> {
  if (live.get().loading[channel.id]) return;
  const until = clock.now() - 10 * MINUTE;
  const people = speakersFor(channel, server, { limit: 10, everyone: true, now: until });
  if (people.length < 2) return;
  live.set((s) => void (s.loading[channel.id] = 'initial'));
  try {
    const handles = people.map(({ id }) => userOf(id).username) as [string, ...string[]];
    const days = new Map<string, Ms>();
    for (let at = from; at < until + DAY; at += DAY) {
      const day = Math.min(at, until);
      days.set(inHomeTime(day, { weekday: 'short', month: 'short', day: 'numeric' }), day);
    }
    const labels = [...days.keys()] as [string, ...string[]];
    const wanted = Math.round(Math.min(22, 2 + labels.length * (server.kind === 'company' ? 1.6 : 1.2)));
    const diary = diaryOf(server, from, until);
    const { lines } = await brain.json({
      task: 'discord.away',
      lane: 'react',
      system: AWAY,
      maxTokens: 3500,
      prompt: [
        factsFor(server, until),
        `<place>\n${placeText(channel, server)}\n</place>`,
        `<people>\n${people.map((actor) => personLine(actor, server, until)).join('\n')}\n</people>`,
        diary && `<diary>\n${diary}\n</diary>`,
        `<messages>\n${transcriptOf(channel, server, { count: 16 }).text}\n</messages>`,
        `${playerName()} was last here on ${inHomeTime(from, { weekday: 'long', month: 'short', day: 'numeric' })}. Now it is ${inHomeTime(until, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. Tell what was written between the messages above and now, up to ${wanted} lines.`
      ]
        .filter(Boolean)
        .join('\n'),
      schema: z.object({
        lines: z.array(
          z.object({
            by: z.enum(handles),
            day: z.enum(labels),
            time: z.string().describe('HH:MM, 24 hours'),
            text: z.string(),
            replyTo: z
              .number()
              .nullable()
              .describe('which of your own lines this answers directly, counted from 1')
          })
        )
      })
    });
    const written: (Message | undefined)[] = [];
    for (const line of lines.slice(0, 26)) {
      const actor = people[handles.indexOf(line.by)];
      const at = momentAt(days.get(line.day)!, line.time);
      const joined = server.members[actor.id]?.joinedAt ?? 0;
      const text = line.text.replace(new RegExp(`^@?${line.by}:\\s*`, 'i'), '').trim();
      if (at === null || at <= Math.max(from, joined) || at > until || !text) {
        written.push(undefined);
        continue;
      }
      const target = line.replyTo ? written[line.replyTo - 1] : undefined;
      written.push({
        id: newId('msg'),
        channelId: channel.id,
        authorId: actor.id,
        at: at + chaos.next() * MINUTE,
        kind: 'text',
        text: resolveText(text, { server, channel }),
        replyToId: target && target.authorId !== actor.id && target.at < at ? target.id : undefined,
        provenance: 'fictional'
      });
      keepActor(actor.id);
    }
    const told = written.filter((message) => message !== undefined).sort((a, b) => a.at - b.at);
    insertMessages(channel.id, told);
    if (told.length) markUnread(told[0]);
  } finally {
    live.set((s) => void delete s.loading[channel.id]);
  }
}
