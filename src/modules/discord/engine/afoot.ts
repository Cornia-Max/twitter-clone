import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp } from '@/kernel/rng';
import { onTask, pendingTasks, schedule, waitedFor } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { addCause, communityServers, factsFor } from './facts';
import { castAs, employeeOf, userOf } from './people';
import { permissionsIn } from './permissions';
import { personLine, placeText, speakersFor, transcriptOf } from './prompt';
import { addMember, channelsOf, inviteWorks, memberCount } from './servers';
import { channelOf, serverOf } from './state';
import { enqueue, talkSoon } from './talk';
import type { Planned } from './burst';
import type { Channel, Server } from './types';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';

/* What is brewing in a community of the player: who has become a nuisance, who comes with something in mind, who gangs up. */

const AFOOT = `You know a Discord community from the inside: its members, what they wrote, what became known about the person who runs it. You tell what is brewing there now, if anything.
On most days nothing is: people read, a few chat. The larger the place, the more it is talked about and the worse it is kept, the more draws in people who want something from it: somebody who sells, somebody who begs, one who writes to members in private pretending to be staff, one with a "free" link, an old enemy, a joker who tests how far he can go, a rival who fishes for members, a journalist who only listens. And there are the good ones: somebody who answers everybody's questions and would like a role, two who start building something together, one who writes a guide. Members fall out with each other or with the way the place is run, and take others with them.
Everything follows from what is given. A place nobody has heard of with a handful of people is not raided; a crowd comes when something the player did or said has made people angry or is funny to them.
what: one or two sentences of plain fact: who does what, to whom, and what they want out of it.
kind: member (somebody who is there), newcomer (one person who comes now, described in newcomer), raid (a group that has arranged to come and flood the place).
raid messages: 4 to 10 of the lines they throw in, as crude, silly or angry as such people write, but no slurs. newcomer: invented, never somebody famous.`;

const FLOOD_NAMED = 9;

const Newcomer = z.object({
  name: z.string(),
  handle: z.string(),
  about: z.string().describe('age, what they do, how they write'),
  wants: z.string().describe('what they are after here, which they do not say openly when it is nothing good')
});

function plan(server: Server, after: Ms = clock.now()): void {
  const size = memberCount(server);
  const days = size > 1000 ? 0.7 : size > 150 ? 1.4 : size > 25 ? 2.4 : 4;
  schedule(
    'discord.afoot',
    { serverId: server.id },
    { at: after + chaos.float(0.6, 1.4) * days * DAY, key: `afoot:${server.id}` }
  );
}

const frontOf = (server: Server): Channel | undefined =>
  channelOf(server.systemChannelId) ?? channelsOf(server.id).find(({ kind }) => kind === 'text');

async function look(server: Server, at: Ms): Promise<void> {
  const front = frontOf(server);
  if (!front) return;
  const people = speakersFor(front, server, { limit: 12, everyone: true, now: at });
  if (people.length < 3) return;
  const handles = people.map(({ id }) => userOf(id).username) as [string, ...string[]];
  const busiest = channelsOf(server.id)
    .filter(({ kind }) => kind === 'text')
    .map((channel) => transcriptOf(channel, server, { count: 14 }).text)
    .filter((text) => text !== '(nothing yet)')
    .slice(0, 3);
  const { afoot } = await brain.json({
    task: 'discord.afoot',
    lane: 'ambient',
    system: AFOOT,
    maxTokens: 1400,
    prompt: [
      factsFor(server, at),
      `<place>\n${placeText(front, server)}\nMembers: ${memberCount(server)}. Known by: ${server.sources.length ? `invite links published ${[...new Set(server.sources.map(({ kind }) => (kind === 'site' ? 'on the website' : 'on X')))].join(' and ')}` : 'nobody but those who were invited'}. Rules: ${server.rules?.join(' / ') || 'none written down'}. People with a role that lets them moderate: ${moderators(server) || 'only the player'}.\n</place>`,
      `<people>\n${people.map((actor) => personLine(actor, server, at)).join('\n')}\n</people>`,
      ...busiest.map((text) => `<messages>\n${text}\n</messages>`)
    ].join('\n'),
    schema: z.object({
      afoot: z
        .array(
          z.object({
            kind: z.enum(['member', 'newcomer', 'raid']),
            what: z.string(),
            member: z.enum(handles).nullable(),
            newcomer: Newcomer.nullable(),
            raid: z
              .object({
                accounts: z.number().describe('how many come'),
                names: z.array(z.string()).describe('5 to 9 of the names they use'),
                messages: z.array(z.string())
              })
              .nullable()
          })
        )
        .describe('0 or 1, rarely 2')
    })
  });
  for (const one of afoot.slice(0, 2)) {
    const what = oneLine(one.what).slice(0, 400);
    const current = serverOf(server.id);
    if (!current || !what) continue;
    if (one.kind === 'member') {
      const actor = people.find(({ id }) => userOf(id).username === one.member);
      if (!actor) continue;
      follow(current, front, actor.id, what);
    } else if (one.kind === 'newcomer' && one.newcomer && isOpen(current)) {
      const { name, handle, about, wants } = one.newcomer;
      const actor = castAs(`afoot:${newId('who')}`, {
        name: oneLine(name).slice(0, 40),
        handles: { discord: handleOf(handle || name) },
        bio: '',
        occupation: oneLine(about).slice(0, 160),
        interests: []
      });
      addMember(current.id, actor.id);
      follow(current, front, actor.id, `${what} What they are after: ${oneLine(wants).slice(0, 240)}`);
    } else if (one.kind === 'raid' && one.raid && isOpen(current)) flood(current, front, what, one.raid);
  }
}

const handleOf = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '')
    .slice(0, 32) || 'user';
const isOpen = (server: Server): boolean => server.invites.some(({ code }) => inviteWorks(server, code));
const moderators = (server: Server): string =>
  Object.keys(server.members)
    .filter((id) => id !== server.ownerId && permissionsIn(server, id).has('manage_messages'))
    .slice(0, 6)
    .map((id) => userOf(id).username)
    .join(', ');

/** They act on it: in the channel in front of everybody, and in whatever other way they like. */
function follow(server: Server, front: Channel, actorId: Id, what: string): void {
  talkSoon(front.id, {
    about: [actorId],
    ambient: true,
    in: chaos.float(1, 20) * MINUTE,
    cause: `${what} Whoever says something openly about it says it now; what is done behind the back of the others is not said here.`
  });
  if (!employeeOf(actorId))
    tryService('agency')?.stir({
      actorIds: [actorId],
      about: `In ${playerName()}'s Discord server "${server.name}": ${what}`,
      within: 5 * HOUR
    });
}

/** They come within a minute or two and write over each other, as far as the settings of the server let them. */
function flood(
  server: Server,
  front: Channel,
  what: string,
  raid: { accounts: number; names: string[]; messages: string[] }
): void {
  const now = clock.now();
  const total = Math.round(clamp(raid.accounts, 4, 60));
  const names = [...new Set(raid.names.map((name) => oneLine(name).slice(0, 32)))].filter(Boolean);
  const ids = names.slice(0, Math.min(FLOOD_NAMED, total)).map((name) => {
    const { id } = castAs(`raid:${newId('who')}`, {
      name,
      handles: { discord: handleOf(name) },
      bio: '',
      occupation: 'came with a group to disrupt the server',
      interests: []
    });
    return id;
  });
  ids.forEach((id, i) => addMember(server.id, id, { at: now + i * 900 }));
  record({
    text: `${total} accounts raided ${playerName()}'s Discord server "${server.name}": ${what}`,
    weight: 0.35,
    at: now
  });
  addCause(server.id, `raid:${now}`, what, now);
  const lines = raid.messages.map((text) => text.trim().slice(0, 400)).filter(Boolean);
  if (!ids.length || !lines.length) return;
  let at = now + 6 * SECOND;
  const messages = Array.from({ length: Math.min(26, total) }, (_, i): Planned => {
    at += chaos.float(0.6, 5) * SECOND;
    const authorId = ids[i % ids.length];
    return {
      type: 'say',
      at,
      typingFrom: at - SECOND,
      message: {
        id: newId('msg'),
        channelId: front.id,
        authorId,
        at,
        kind: 'text',
        text: lines[i % lines.length],
        provenance: 'fictional'
      }
    };
  });
  const current = serverOf(server.id);
  // The settings of the server decide whether anybody gets to read it.
  if (current?.verification !== 'high') enqueue(front.id, messages);
  talkSoon(front.id, {
    in: 25 * SECOND,
    cause: `a raid is under way: ${what} The raiders write on their own, nobody writes for them. Members see it happen, moderators act.`
  });
}

/** Every community has its next look planned, also one that was only just made. */
export function keepAfoot(): void {
  const planned = new Set(pendingTasks('discord.afoot').map(({ payload }) => payload.serverId));
  for (const server of communityServers()) if (!planned.has(server.id)) plan(server);
}

export function startAfoot(): Unsubscribe[] {
  keepAfoot();
  return [
    onTask('discord.afoot', async ({ serverId }, task) => {
      const server = serverOf(serverId);
      if (!server) return;
      const late = waitedFor(task) > DAY;
      if (!brainAvailable('ambient') && !late) return { retryIn: 3 * HOUR };
      try {
        if (brainAvailable('ambient')) await look(server, clock.now());
      } catch (error) {
        if (!(error instanceof BrainError)) throw error;
        if (!late) return { retryIn: HOUR };
      }
      const current = serverOf(serverId);
      if (current) plan(current, Math.max(task.at, clock.now() - DAY));
    })
  ];
}
