import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { isScheduled, onTask, schedule } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { mimeOf } from '@/ui/mime';
import { parseVfsUrl } from '@/ui/media-url';
import { activeEmployees, companies, currentCompany } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { actorCard } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { playerName } from '@/world/player';
import { addCause, companyServers } from './facts';
import { receive } from './messages';
import {
  addMember,
  channelsOf,
  createChannel,
  createRole,
  createServer,
  inviteFor,
  moveChannel,
  removeMember
} from './servers';
import { lineText, playerHandle } from './prompt';
import { account, channelOf, guilds, messagesIn, myId, serverOf, setServer, talk } from './state';
import { room as discordRoom } from './hands';
import { talkSoon } from './talk';
import { COMPANY, roomFor, workChannel } from './templates';
import { userOf } from './people';
import type { Channel, Server } from './types';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Employee } from '@/contracts/company';
import type { Machine, MachineStatus } from '@/contracts/compute';
import type { DeskFile } from '@/contracts/hands';
import type { WorkItem } from '@/contracts/workforce';

export const channelNamed = (server: Server, name: string): Channel | undefined => {
  const channels = channelsOf(server.id);
  return (
    channels.find((c) => c.name === name && c.kind !== 'category') ??
    channels.find(({ id }) => id === server.systemChannelId) ??
    channels.find(({ kind }) => kind === 'text')
  );
};

/** The team's server: the one of the current company, made the day the first person starts. */
export function companyServer(create = false): Server | undefined {
  const company = currentCompany();
  const known = companyServers().find(({ companyId }) => !company || companyId === company.id || !companyId);
  if (known || !create || !account()) return known;
  return createServer({
    name: company?.name ?? `${playerName()}'s team`,
    template: COMPANY,
    iconUrl: company?.logoUrl,
    kind: 'company',
    companyId: company?.id,
    description: company?.description
  });
}

/** The channel for a kind of work. Who has none of its own talks in #general, support also where it used to be. */
function workRoom(server: Server, skill: string): Channel | undefined {
  const names = channelsOf(server.id).map(({ name }) => name);
  const own = workChannel(skill);
  return channelNamed(server, own === 'support' && !names.includes(own) ? 'growth' : own);
}
/** The first person of a department gets a place to talk about their work. */
function openRoom(server: Server, department: string): void {
  const room = roomFor(department);
  if (!room || workRoom(server, department)?.name !== 'general') return;
  let work = channelsOf(server.id).find(({ kind, name }) => kind === 'category' && name === 'Work');
  if (!work) {
    work = createChannel(server.id, { name: 'Work', kind: 'category' });
    // Above the voice channels.
    moveChannel(work.id, -1);
  }
  createChannel(server.id, { name: room.name, topic: room.topic, kind: 'text', parentId: work.id });
}

const DEPARTMENT_COLORS = [
  '#5865f2',
  '#3ba55c',
  '#e67e22',
  '#e91e63',
  '#1abc9c',
  '#9b59b6',
  '#f1c40f',
  '#3498db'
];
function departmentRole(server: Server, department: string): Id | undefined {
  const name = department.trim();
  if (!name) return undefined;
  const known = server.roles.find((role) => role.name.toLowerCase() === name.toLowerCase());
  if (known) return known.id;
  return createRole(server.id, {
    name,
    color: DEPARTMENT_COLORS[(server.roles.length - 1) % DEPARTMENT_COLORS.length],
    hoist: true,
    mentionable: true
  }).id;
}

const ASK_SYSTEM = `You write one short email from a new employee to the founder who hired them. The team has no chat yet, because the founder has no Discord account. Ask them, in the employee's own voice, to create one at the address given so the team can meet there. Two to four sentences, plain text, signed with the first name.`;

/** Without a Discord account of the player there is nowhere to meet yet: the first hire asks for one, once. */
async function askToRegister(employee: Employee): Promise<void> {
  if (talk.get().invitedToRegister) return;
  const { name, actor } = userOf(employee.actorId);
  if (!actor) return;
  const { subject, text } = await brain.json({
    task: 'discord.invite_mail',
    lane: 'react',
    system: ASK_SYSTEM,
    prompt: `${worldBrief({ news: 0 })}\n<you>\n${actorCard(actor)}\nJob: ${employee.title}\n</you>\n<address>https://discord.com/register</address>`,
    schema: z.object({ subject: z.string(), text: z.string() })
  });
  talk.set((s) => void (s.invitedToRegister = true));
  deliverEmail({
    from: { name, email: actor.handles.email ?? `${userOf(employee.actorId).username}@example.com` },
    actorId: employee.actorId,
    subject,
    text: text.includes('discord.com/register') ? text : `${text}\n\nhttps://discord.com/register`,
    category: 'primary',
    provenance: 'fictional'
  });
}

async function onboard(employee: Employee): Promise<void> {
  if (!account()) return askToRegister(employee);
  const fresh = !companyServer();
  const server = companyServer(true);
  if (!server || server.members[employee.actorId]) return;
  if (!server.roles.some(({ name }) => name.toLowerCase() === employee.department.trim().toLowerCase()))
    openRoom(server, employee.department || employee.title);
  const roleId = departmentRole(server, employee.department);
  addMember(server.id, employee.actorId, { roleIds: roleId ? [roleId] : [] });
  const general = channelNamed(server, 'general');
  if (!general) return;
  const { username } = userOf(employee.actorId);
  talkSoon(general.id, {
    about: [employee.actorId],
    in: chaos.float(20, 70) * 1000,
    cause: `${username} just joined the server on their first day as ${employee.title}. They introduce themselves in their own way.${fresh ? ' They are the first one here besides the player.' : ' Colleagues who are around react.'}`
  });
}

/**
 * Everybody on the payroll who is not in the server yet, for example because the player had no account before. `anew`: also
 * whoever is still waiting for that account.
 */
export function bringEveryoneIn(anew = false): void {
  const server = companyServer();
  for (const employee of activeEmployees()) {
    const key = `discord:onboard:${employee.id}`;
    if (employee.startsAt > clock.now() || (!anew && isScheduled(key))) continue;
    // Whoever the player threw out comes back with an invite only.
    if (server?.members[employee.actorId] || server?.thrownOut?.includes(employee.actorId)) continue;
    schedule('discord.onboard', { employeeId: employee.id }, { in: chaos.float(1, 6) * MINUTE, key });
  }
}

/** Where this person writes about work of that kind. Undefined for whoever is not in the server. */
function roomOf(
  employeeId: Id,
  skill: string
): { server: Server; channel: Channel; actorId: Id } | undefined {
  const server = companyServer();
  const actorId = companies.get().employees[employeeId]?.actorId;
  if (!server || !actorId || !server.members[actorId]) return undefined;
  const channel = workRoom(server, skill);
  return channel && { server, channel, actorId };
}

async function asAttachment({ name, url }: { name: string; url: string }): Promise<DeskFile[]> {
  const at = parseVfsUrl(url);
  const stat = at && (await vfs.stat(at.volume, at.path).catch(() => null));
  return at && stat ? [{ path: at.path, name, url, mime: mimeOf(name), sizeBytes: stat.size }] : [];
}

/** Somebody handed over what they made. Whoever works with them has an opinion on it. */
function lookAtIt(channel: Channel, actorId: Id, what: string): void {
  const server = serverOf(channel.serverId);
  if (server?.kind !== 'company') return;
  const others = Object.keys(server.members).filter((id) => id !== actorId && id !== myId());
  if (others.length)
    talkSoon(channel.id, {
      in: chaos.float(40, 170) * 1000,
      cause: `${userOf(actorId).username} just posted the result of "${what}". Colleagues whose work it touches look at it with a critical eye.`,
      about: [actorId]
    });
}

/** Where they were asked for it, or else where the team talks about such things. */
function placeOf(item: WorkItem): { channel: Channel; actorId: Id } | undefined {
  const asked = item.place?.app === 'discord' ? channelOf(item.place.ref) : undefined;
  const actorId = companies.get().employees[item.employeeId]?.actorId;
  // What is still open between them is talked over where the team is.
  const there = asked && (asked.kind !== 'dm' || item.status === 'done');
  return there && actorId ? { channel: asked, actorId } : roomOf(item.employeeId, item.skill);
}

async function onWork(item: WorkItem): Promise<void> {
  const room = placeOf(item);
  if (!room || !item.result) return;
  const { channel, actorId } = room;
  const { username } = userOf(actorId);
  if (item.status === 'done') {
    const files = (await Promise.all((item.files ?? []).map(asAttachment))).flat();
    // What they did at their computer is listed below their words. In a chat the words are enough.
    const [words] = item.jobId ? item.result.split(/\n\n(?=- |Nothing was changed)/) : [item.result];
    const at = item.doneAt ?? clock.now();
    if (!(await discordRoom.say({ actorId, ref: channel.id, text: words, files, at }))) return;
    lookAtIt(channel, actorId, item.title);
  } else if (item.status === 'blocked')
    talkSoon(channel.id, {
      in: chaos.float(5, 40) * 1000,
      about: [actorId],
      cause: `${username} cannot continue with "${item.title}" (${item.detail}): ${item.result}. They say what is in the way and ask the player for the decision they need, with a mention.`
    });
  else if (item.status === 'dropped')
    talkSoon(channel.id, {
      in: chaos.float(20, 90) * 1000,
      about: [actorId],
      cause: `${username} will not do "${item.title}", which the player asked for: ${item.result}. They tell the player, with a mention.`
    });
}

/** The monitoring bot posts what really happened to the machines. */
function onMachine({
  machine,
  previous,
  reason
}: {
  machine: Machine;
  previous: MachineStatus | null;
  reason?: string;
}): void {
  const server = companyServer();
  const channel = server && workRoom(server, 'infra');
  if (!server || !channel || !previous || previous === machine.status) return;
  // Stopping or deleting a machine by hand comes without a reason and is nobody's alarm.
  const failed =
    machine.status === 'offline' ||
    machine.status === 'degraded' ||
    (!!reason && ['stopped', 'terminated', 'maintenance'].includes(machine.status));
  const back = machine.status === 'running' && ['offline', 'degraded', 'maintenance'].includes(previous);
  if (!failed && !back) return;
  receive({
    channelId: channel.id,
    authorId: 'app:watchtower',
    kind: 'app',
    text: '',
    app: { id: 'app:watchtower' },
    embeds: [
      {
        title: back ? `${machine.name} is up` : `${machine.name} is ${machine.status}`,
        description: reason,
        color: back ? '#3d9e60' : '#d22d39',
        fields: [
          { name: 'Provider', value: machine.provider, inline: true },
          { name: 'Was', value: previous, inline: true }
        ],
        provenance: 'system'
      }
    ],
    provenance: 'system'
  });
  if (!failed) return;
  addCause(
    server.id,
    `machine:${machine.id}:${Math.floor(clock.now() / (30 * MINUTE))}`,
    `${machine.name} (${machine.provider}) went from ${previous} to ${machine.status}${reason ? `: ${reason}` : ''}`
  );
  talkSoon(channel.id, {
    in: chaos.float(20, 120) * 1000,
    cause: `the monitoring alert about ${machine.name} right above. Whoever runs the infrastructure deals with it, others say what it means for their work.`
  });
}

export function startCompany(): Unsubscribe[] {
  provide('teamRoom', {
    roomFor: (employeeId, skill) => {
      const room = account() && roomOf(employeeId, skill);
      return room ? `#${room.channel.name}` : null;
    },
    placeFor: (employeeId, skill) => {
      const room = account() && roomOf(employeeId, skill);
      return room ? { app: 'discord', ref: room.channel.id } : null;
    },
    say: async (employeeId, skill, text, at) => {
      const room = account() && roomOf(employeeId, skill);
      return !!room && discordRoom.say({ actorId: room.actorId, ref: room.channel.id, text, files: [], at });
    },
    heard: (text, at) => {
      const server = companyServer();
      if (server) addCause(server.id, `week:${at}:${text.slice(0, 40)}`, text, at);
    },
    lately: (lines) => {
      const server = companyServer();
      if (!server) return '';
      return channelsOf(server.id)
        .flatMap((channel) =>
          messagesIn(channel.id)
            .slice(-lines)
            .map((message) => ({ channel, message }))
        )
        .filter(({ message }) => message.kind === 'text' && !message.ephemeral)
        .sort((a, b) => a.message.at - b.message.at)
        .slice(-lines)
        .map(
          ({ channel, message }) =>
            `#${channel.name} ${message.authorId === myId() ? `${playerHandle()} (the boss)` : userOf(message.authorId).name}: ${lineText(message, server).slice(0, 300)}`
        )
        .join('\n');
    }
  });
  return [
    bus.on('employee.joined', (employee) => {
      schedule(
        'discord.onboard',
        { employeeId: employee.id },
        { at: Math.max(clock.now() + 20_000, employee.startsAt), key: `discord:onboard:${employee.id}` }
      );
    }),
    onTask('discord.onboard', async ({ employeeId }) => {
      const employee = companies.get().employees[employeeId];
      if (employee?.status !== 'active') return;
      try {
        await onboard(employee);
      } catch (error) {
        if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
        throw error;
      }
    }),
    bus.on('employee.left', ({ employee, reason, note }) => {
      for (const server of companyServers()) {
        if (!server.members[employee.actorId]) continue;
        const { name } = userOf(employee.actorId);
        removeMember(server.id, employee.actorId);
        const general = channelNamed(server, 'general');
        const left = Object.keys(server.members).filter(
          (id) => id !== employee.actorId && id !== myId()
        ).length;
        if (general && left)
          talkSoon(general.id, {
            in: chaos.float(60, 400) * 1000,
            cause: `${name} (${employee.title}) ${reason === 'fired' ? 'was let go by the player' : 'has quit'}${note ? `: ${note}` : ''} and is no longer in the server. Those who are left notice.`
          });
      }
    }),
    bus.on('work.done', (item) => void onWork(item)),
    bus.on('hands.ended', ({ job }) => {
      const channel = job.place?.app === 'discord' ? channelOf(job.place.ref) : undefined;
      if (channel && job.status === 'done' && job.closing)
        lookAtIt(channel, job.actorId, job.goal.split('\n')[0].slice(0, 120));
    }),
    bus.on('machine.status', onMachine),
    bus.on('company.changed', ({ company, event, previous }) => {
      for (const server of companyServers()) {
        if (server.companyId && server.companyId !== company.id) continue;
        setServer(server.id, (s) => {
          s.companyId = company.id;
          if (event !== 'updated' && s.name.endsWith("'s team")) s.name = company.name;
          if (previous && s.name === previous.name) s.name = company.name;
          if (!s.iconUrl || s.iconUrl === previous?.logoUrl) s.iconUrl = company.logoUrl ?? s.iconUrl;
        });
        if (event === 'bankruptcy' || event === 'dissolved') {
          const general = channelNamed(server, 'general');
          addCause(
            server.id,
            `company:${event}`,
            `${company.legalName} ${event === 'bankruptcy' ? 'filed for bankruptcy' : 'was dissolved'}.`
          );
          if (general)
            talkSoon(general.id, {
              in: 90_000,
              cause: `the news that ${company.legalName} ${event === 'bankruptcy' ? 'filed for bankruptcy' : 'is being dissolved'}.`
            });
        }
      }
    }),
    bus.on('account.created', (login) => {
      if (login.service === 'discord') bringEveryoneIn(true);
    }),
    bus.on('account.signedIn', (login) => {
      if (login.service === 'discord') bringEveryoneIn(true);
    })
  ];
}

/** The invite for a server's front door, for people who are told about it elsewhere. */
export const frontInvite = (server: Server): string | undefined =>
  server.vanity ??
  (server.systemChannelId && guilds.get().channels[server.systemChannelId]
    ? inviteFor(server.systemChannelId)?.code
    : undefined);
