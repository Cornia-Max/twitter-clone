import { z } from 'zod';
import { brain, BrainError } from '@/brain';
import { chaos } from '@/kernel/rng';
import { clock, HOUR } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { restrictAccount } from '@/world/accounts';
import { openDesk } from '@/world/desks';
import { record } from '@/world/journal';
import { grantPowers } from '@/world/powers';
import { notify } from '@/world/comms';
import { say } from './dm';
import { relationTo, setRelation, takesDms } from './dms';
import { communityServers, companyServers } from './facts';
import { isEmployee, userOf } from './people';
import { lineText, transcriptOf } from './prompt';
import { addMember, boostCount, channelsOf, deleteServer, memberCount, removeMember } from './servers';
import { account, channelOf, me, messages, messagesIn, myId, serverOf, setServer, talk } from './state';
import { talkSoon } from './talk';
import type { Server } from './types';
import type { Power } from '@/world/powers';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';

const playerServers = (): Server[] =>
  [...communityServers(), ...companyServers()].filter(({ ownerId }) => ownerId === myId());

/** What anyone can do on Discord by their own choice, inside a conversation or out of the blue. */
function powers(actor: Actor): Power[] {
  if (!account() || !actor.simulatable) return [];
  const inside = playerServers().filter(({ members }) => members[actor.id]);
  const list: Power[] = [];
  const [server] = inside;
  if (server) {
    const front = channelOf(server.systemChannelId);
    if (front)
      list.push({
        id: 'say_in_discord',
        when: 'alone',
        what: `bring something up in the player's Discord server "${server.name}": a question, a complaint, a find, a joke, an argument with someone. text: the subject and their attitude, one sentence.`,
        allow: ({ text }) => (text ? true : 'say what it is about'),
        run: ({ text = '' }) => {
          talkSoon(front.id, {
            about: [actor.id],
            cause: `${userOf(actor.id).username} brings something up: ${text}`,
            in: chaos.float(5, 60) * 1000
          });
          return '';
        }
      });
    if (!isEmployee(actor.id))
      list.push({
        id: 'leave_discord',
        what: `leave the player's Discord server "${server.name}" without saying anything. People do this when they are annoyed, bored or done with it.`,
        run: () => {
          removeMember(server.id, actor.id);
          return `${actor.name} left the Discord server "${server.name}".`;
        }
      });
    list.push({
      id: 'report_discord',
      what: `report the player's Discord server "${server.name}" to Discord Trust & Safety, for something that really happened there and breaks the rules (harassment, scams, stolen data, hate). text: what happened.`,
      allow: ({ text }) => (text && text.length > 10 ? true : 'a report has to say what happened'),
      run: ({ text = '' }, moment) => {
        talk.set(
          (s) =>
            void (s.reports = [
              ...s.reports,
              { serverId: server.id, byId: actor.id, text, at: moment?.at ?? clock.now() }
            ].slice(-60))
        );
        schedule(
          'discord.review',
          { serverId: server.id },
          { in: chaos.float(3, 30) * HOUR, key: `discord:review:${server.id}` }
        );
        return `${actor.name} reported the Discord server "${server.name}" to Discord: ${text}`;
      }
    });
  } else {
    const open = playerServers().find(
      (s) => s.kind === 'own' && s.sources.length && !s.bans.some(({ userId }) => userId === actor.id)
    );
    if (open)
      list.push({
        id: 'join_discord',
        what: `join the player's Discord community "${open.name}" (${memberCount(open)} members) through the public invite.`,
        run: () => {
          addMember(open.id, actor.id);
          return `${actor.name} joined the Discord server "${open.name}".`;
        }
      });
  }
  if (
    actor.kind === 'persona' &&
    (server || relationTo(actor.id) === 'friend' || actor.relation.familiarity > 8) &&
    takesDms(actor.id)
  )
    list.push({
      id: 'message_on_discord',
      when: 'alone',
      what: 'write the player a direct message on Discord. text: the message itself, the way they chat.',
      allow: ({ text }) => (text ? true : 'an empty message is no message'),
      run: ({ text = '' }, moment) => {
        say(actor.id, text, moment?.at);
        return `${actor.name} wrote to the player on Discord: "${text.slice(0, 200)}"`;
      }
    });
  if (server && !relationTo(actor.id))
    list.push({
      id: 'friend_on_discord',
      when: 'alone',
      what: 'send the player a friend request on Discord.',
      run: () => {
        setRelation(actor.id, 'incoming');
        const { name, avatarUrl } = userOf(actor.id);
        notify({
          appId: 'discord',
          title: name,
          body: `${name} sent you a friend request.`,
          path: '/channels/@me/friends/pending',
          avatarUrl,
          group: 'discord:friends'
        });
        return '';
      }
    });
  if (relationTo(actor.id) === 'friend')
    list.push({
      id: 'unfriend_on_discord',
      what: 'remove the player from their friends on Discord, silently.',
      run: () => {
        setRelation(actor.id, null);
        return `${actor.name} removed the player as a friend on Discord.`;
      }
    });
  return list;
}

/* --------------------------------------------------- Trust & Safety ---------------------------------------------- */

const REVIEW_SYSTEM = `You are a reviewer at Discord Trust & Safety. You read reports about a server and what was really written there, and decide on the merits under Discord's Community Guidelines.
Reports can be exaggerated, malicious or simply wrong. Rude talk, criticism, competition, high prices and bad moderation are not violations. Harassment campaigns, scams, malware, stolen personal data, threats, hate and content that endangers people are, if they are visible in the messages or beyond doubt.
nothing: close the reports. warn: tell the owner what has to change. remove_server: the server exists for the violation or the owner takes part in it. suspend_account: the owner's own messages are a serious violation.
reason is addressed to the owner: one or two sentences, factual, naming what was found.`;

async function review(serverId: Id): Promise<void> {
  const server = serverOf(serverId);
  const login = account();
  const reports = talk.get().reports.filter((report) => report.serverId === serverId);
  if (!server || !login || !reports.length) return;
  const excerpts = channelsOf(serverId)
    .map((channel) => ({ channel, list: messagesIn(channel.id) }))
    .filter(({ list }) => list.length)
    .sort((a, b) => (b.list.at(-1)?.at ?? 0) - (a.list.at(-1)?.at ?? 0))
    .slice(0, 3);
  const { decision, reason } = await brain.json({
    task: 'discord.review',
    lane: 'react',
    system: REVIEW_SYSTEM,
    prompt: [
      `<server>\n${server.name}, ${memberCount(server)} members. Owner: ${userOf(server.ownerId).username}\n</server>`,
      `<reports>\n${reports.map(({ byId, text }) => `- ${userOf(byId).username}: ${text}`).join('\n')}\n</reports>`,
      ...excerpts.map(
        ({ channel }) =>
          `<messages channel="${channel.name.replace(/"/g, '')}">\n${transcriptOf(channel, server, { count: 30 }).text}\n</messages>`
      )
    ].join('\n'),
    schema: z.object({
      decision: z.enum(['nothing', 'warn', 'remove_server', 'suspend_account']),
      reason: z.string()
    })
  });
  talk.set((s) => void (s.reports = s.reports.filter((report) => report.serverId !== serverId)));
  if (decision === 'nothing') return;
  record({
    text: `Discord Trust & Safety: ${decision.replace('_', ' ')} for the server "${server.name}". ${reason}`,
    weight: decision === 'warn' ? 0.2 : 0.6
  });
  if (decision === 'suspend_account')
    return restrictAccount(login.id, {
      kind: 'suspended',
      reason,
      label: 'Discord',
      contact: 'support@discord.com'
    });
  notify({
    appId: 'discord',
    title: 'Discord',
    body:
      decision === 'warn'
        ? `Warning about "${server.name}": ${reason}`
        : `"${server.name}" was removed: ${reason}`,
    path: '/channels/@me'
  });
  if (decision === 'remove_server') deleteServer(serverId);
}

export function startGrants(): Unsubscribe[] {
  return [
    grantPowers('discord', powers),
    openDesk({
      id: 'discord.trust',
      org: 'Discord',
      addresses: ['support@discord.com', 'discord.com'],
      service: 'discord',
      role: 'Discord Support and Trust & Safety. They answer with a first name, a day or so later, politely and by the book. Appeals are decided on what really happened: a credible explanation of a mistake is accepted once, excuses for harassment or scams are not. They cannot hand out vanity links or other people’s data. Free boosts go only to servers in good standing that are really in use.',
      facts: () => {
        const login = account();
        if (!login) return 'No Discord account is signed in.';
        const said = Object.values(messages.get().byChannel)
          .flat()
          .filter(({ authorId, kind }) => authorId === login.id && kind === 'text')
          .sort((a, b) => a.at - b.at)
          .slice(-12);
        return [
          `Account ${login.username} (${login.email ?? 'no email'}), created ${new Date(login.createdAt).toDateString()}.`,
          login.restriction
            ? `Restriction: ${login.restriction.kind}, since ${new Date(login.restriction.since).toDateString()}. Reason: ${login.restriction.reason}`
            : 'In good standing.',
          `Servers they own: ${
            playerServers()
              .map((s) => `"${s.name}", ${memberCount(s)} members, ${boostCount(s)} boosts`)
              .join('; ') || 'none'
          }.`,
          `Nitro: ${me().nitro.tier === 'none' ? 'no' : me().nitro.tier}.`,
          said.length
            ? `Their latest messages:\n${said.map((m) => `- ${lineText(m, undefined).slice(0, 200)}`).join('\n')}`
            : ''
        ]
          .filter(Boolean)
          .join('\n');
      },
      abilities: () => {
        const own = playerServers();
        if (!own.length || account()?.restriction) return [];
        return [
          {
            id: 'give_server_boosts',
            what: `put free boosts on a server of theirs, for a community in the partner or student program or after an outage: 2 are level 1, 7 level 2, 14 level 3. text: the server (${own.map(({ name }) => name).join(', ')}). amount: boosts, 1 to 14.`,
            allow: ({ text = '', amount = 0 }) =>
              !own.some(({ name }) => text.toLowerCase().includes(name.toLowerCase()))
                ? 'needs the name of a server of theirs'
                : amount >= 1 && amount <= 14
                  ? true
                  : 'between 1 and 14 boosts',
            run: ({ text = '', amount = 2 }) => {
              const server =
                own.find(({ name }) => text.toLowerCase().includes(name.toLowerCase())) ?? own[0];
              setServer(server.id, (s) => void (s.extraBoosts = (s.extraBoosts ?? 0) + Math.round(amount)));
              return `The server "${server.name}" got ${Math.round(amount)} free boosts.`;
            }
          }
        ];
      }
    }),
    onTask('discord.review', async ({ serverId }) => {
      try {
        await review(serverId);
      } catch (error) {
        if (error instanceof BrainError) return { retryIn: 2 * HOUR };
        throw error;
      }
    })
  ];
}
