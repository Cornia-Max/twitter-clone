import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { activeEmployees, companies, currentCompany } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { actorCard } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { playerName } from '@/world/player';
import { addCause, companyServers } from './facts';
import { receive } from './messages';
import { addMember, channelsOf, createRole, createServer, inviteFor, removeMember } from './servers';
import { account, guilds, myId, setServer, talk } from './state';
import { talkSoon } from './talk';
import { COMPANY, workChannel } from './templates';
import { userOf } from './people';
import type { Channel, Server } from './types';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { Employee } from '@/contracts/company';
import type { Machine, MachineStatus } from '@/contracts/compute';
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

/** Everybody on the payroll who is not in the server yet, for example because the player had no account before. */
export function bringEveryoneIn(): void {
  const server = companyServer();
  for (const employee of activeEmployees())
    if (employee.startsAt <= clock.now() && !server?.members[employee.actorId])
      schedule(
        'discord.onboard',
        { employeeId: employee.id },
        { in: chaos.float(1, 6) * MINUTE, key: `discord:onboard:${employee.id}` }
      );
}

function onWork(item: WorkItem): void {
  const server = companyServer();
  const employee = companies.get().employees[item.employeeId];
  if (!server || !employee || !server.members[employee.actorId]) return;
  const channel = channelNamed(server, workChannel(item.skill));
  if (!channel) return;
  if (item.status === 'done' && item.result) {
    const text = item.result.length > 1500 ? `${item.result.slice(0, 1500).trimEnd()} […]` : item.result;
    const message = receive({
      channelId: channel.id,
      authorId: employee.actorId,
      kind: 'text',
      text: `**${item.title}** is done.\n${text}`,
      provenance: 'fictional'
    });
    talkSoon(channel.id, {
      in: chaos.float(30, 150) * 1000,
      cause: `${userOf(employee.actorId).username} just posted the result of "${item.title}". Colleagues whose work it touches look at it with a critical eye.`,
      about: [message.authorId]
    });
  } else if (item.status === 'blocked')
    talkSoon(channel.id, {
      in: chaos.float(5, 40) * 1000,
      about: [employee.actorId],
      cause: `${userOf(employee.actorId).username} cannot continue with "${item.title}" (${item.detail})${item.result ? `: ${item.result}` : ''}. They say what is in the way and ask the player for the decision they need, with a mention.`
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
  const channel = server && channelNamed(server, 'infra');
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
    bus.on('work.done', onWork),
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
      if (login.service === 'discord') bringEveryoneIn();
    }),
    bus.on('account.signedIn', (login) => {
      if (login.service === 'discord') bringEveryoneIn();
    })
  ];
}

/** The invite for a server's front door, for people who are told about it elsewhere. */
export const frontInvite = (server: Server): string | undefined =>
  server.vanity ??
  (server.systemChannelId && guilds.get().channels[server.systemChannelId]
    ? inviteFor(server.systemChannelId)?.code
    : undefined);
