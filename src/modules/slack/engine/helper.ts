import { bus } from '@/kernel/bus';
import { getActor } from '@/world/actors';
import { helpIn } from '@/world/helper';
import { standing } from '@/world/holdings';
import { inWords } from '@/world/pictures';
import { playerName } from '@/world/player';
import { plain } from './markup';
import { nameOf } from './notify';
import { userOf } from './people';
import { send } from './player';
import { channelOf, inChannel, messagesIn, open, pathOf, slack, wsOf } from './state';
import { ME } from './types';
import type { Unsubscribe } from '@/contracts/common';

/** A GIF or a picture is part of what was said; a paper is something handed over with it. */
const saysSomething = ({ kind }: { kind: string }): boolean => /^(?:gif|image|video)$/.test(kind);

/** Slack for the player's assistant. `ref` is '<channel>' or '<channel>/<first message of the thread>'. */
export const startHelping = (): Unsubscribe =>
  helpIn('slack', {
    read: (ref) => {
      const [channelId, thread] = ref.split('/');
      const channel = channelOf(channelId);
      const ws = wsOf(channel?.ws);
      if (!channel || !ws) return undefined;
      const all = messagesIn(channelId)
        .filter((m) => (thread ? m.id === thread || m.thread === thread : inChannel(m)))
        .filter(({ text, files }) => text.trim() || files?.length)
        .slice(-40);
      const newest = all.findLast(({ by }) => by !== ME);
      const who = newest && userOf(ws, newest.by);
      const direct = channel.kind !== 'channel';
      const people = channel.members.filter((id) => id !== ME).slice(0, 12);
      return {
        app: 'slack',
        companyId: ws.id,
        ref,
        with: who?.name ?? nameOf(ws, channel),
        actorId: newest && getActor(newest.by)?.id,
        subject: direct ? undefined : `#${nameOf(ws, channel).replace(/^#/, '')}`,
        lines: all.map((m) => ({
          mine: m.by === ME,
          name: userOf(ws, m.by).name,
          text: inWords(plain(m.text, ws), m.files?.filter(saysSomething)),
          at: m.at,
          files: m.files?.filter((file) => !saysSomething(file)).map(({ name }) => name ?? 'a file')
        })),
        stamp: all.at(-1)?.id ?? 'new',
        place:
          'A Slack message to colleagues: one to four short sentences, no greeting, no name at the end. The person in <me> is the boss here, so a question for a decision gets a decision and who does what.',
        facts: [
          `Slack of ${ws.name}. ${standing(ws.id)} ${playerName()} leads ${ws.name} and is in this Slack by right: what they decide here is done.`,
          !direct &&
            `Read by everybody in the channel: ${people.map((id) => `${userOf(ws, id).name}${userOf(ws, id).title ? ` (${userOf(ws, id).title})` : ''}`).join(', ')}.`
        ]
          .filter(Boolean)
          .join('\n')
      };
    },
    send: (ref, text) => {
      const [channelId, thread] = ref.split('/');
      return send(channelId, { text, thread }) ? undefined : 'This channel is gone.';
    },
    path: (ref) => {
      const [id, thread] = ref.split('/');
      return pathOf({ id }, thread);
    },
    waiting: (since) =>
      Object.values(slack.get().byId)
        .filter(({ id }) => open(id))
        .flatMap((ws) => Object.values(ws.channels))
        .flatMap((channel) => {
          const all = messagesIn(channel.id).filter(({ onlyMe, kind }) => !onlyMe && kind !== 'event');
          const last = all.at(-1);
          if (!last || last.at < since) return [];
          if (channel.kind === 'dm') return last.by === ME ? [] : [{ ref: channel.id, at: last.at }];
          // Where somebody calls for the boss by name in a channel, the answer goes below it.
          return all
            .filter((m) => m.at >= since && m.by !== ME && m.text.includes(`<@${ME}>`))
            .map((m) => ({ root: m.thread ?? m.id, at: m.at }))
            .filter(({ root, at }) => !all.some((m) => m.by === ME && m.thread === root && m.at > at))
            .map(({ root, at }) => ({ ref: `${channel.id}/${root}`, at }));
        })
        .sort((a, b) => b.at - a.at)
        .slice(0, 8)
        .map(({ ref }) => ref),
    // In a channel people mostly talk to each other; only what is written to the player alone is answered for them.
    hears: (ref) => channelOf(ref)?.kind === 'dm',
    listen: (arrived) =>
      bus.on('slack.message', (m) => {
        const channel = channelOf(m.channelId);
        if (channel?.kind === 'dm' && m.by !== ME && open(channel.ws)) arrived(m.channelId);
      })
  });
