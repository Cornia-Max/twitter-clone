import { brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, SECOND } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { publicServer } from './catalogue';
import { newsEmbed } from './facts';
import { insertMessages } from './messages';
import { keepActor } from './people';
import { describe, learnAbout, orgBehind, renew, settleHouse, willBeWritten } from './place';
import { channelsOf } from './servers';
import { channelOf, live, messagesIn, myId, serverOf } from './state';
import { fetchHistory, visit } from './talk';
import type { PublicServer } from './catalogue';
import type { Channel, Message, Server } from './types';
import type { Id, Ms } from '@/contracts/common';

/*
 * What happens when the player opens a channel. Everywhere but in servers of the real Discord that is `visit`. There, the
 * rooms in which only the team writes bring what is really theirs: the rules, the greeting, the organisation's own posts
 * and news. Nobody invents an announcement.
 */

const NO_NEWS =
  /\b(careers?|jobs?|(interest|contact|application) form|log ?in|sign ?up|pricing|help cent(er|re)|terms|polic(y|ies)|cookies?)\b/i;

/** Longest wait for what the place is like before people start talking in the rooms any such server has. */
const PATIENCE = 40 * SECOND;

const onlyTeam = (channel: Channel): boolean =>
  channel.overwrites.some(({ id, deny }) => id === channel.serverId && deny.includes('send'));

/** Returns what to do when the channel is closed again. */
export function openChannel(channelId: Id): () => void {
  const channel = channelOf(channelId);
  const server = serverOf(channel?.serverId);
  const entry = publicServer(server?.catalogueId);
  if (!channel || !server || !entry || server.kind !== 'public') {
    visit(channelId);
    return () => undefined;
  }
  if (channel.kind === 'rules') {
    bus.emit('discord.opened', { channelId });
    postOnce(server, channel, rulesText(server));
    return () => undefined;
  }
  if (!entry.real) {
    visit(channelId);
    return () => undefined;
  }
  let open = true;
  settleHouse(server.id);
  renew(entry);
  const still = (): boolean => open && !!channelOf(channelId);
  if (channel.kind === 'announcement') {
    bus.emit('discord.opened', { channelId });
    if (willBeWritten(entry)) void describe(entry.id);
    void announce(channel, entry);
  } else if (channel.kind === 'text' && onlyTeam(channel)) {
    bus.emit('discord.opened', { channelId });
    const greet = (): void => {
      const now = publicServer(entry.id);
      const home = serverOf(server.id);
      const place = channelOf(channelId);
      if (now?.welcome && home && place && isLanding(home, place)) postOnce(home, place, now.welcome);
    };
    greet();
    if (willBeWritten(entry)) {
      waiting(channelId, true);
      void describe(entry.id).finally(() => (waiting(channelId, false), still() && greet()));
    }
  } else if (willBeWritten(entry) && !messagesIn(channelId).length) {
    bus.emit('discord.opened', { channelId });
    // The people who are about to talk are still being thought up.
    waiting(channelId, true);
    void Promise.race([
      Promise.all([describe(entry.id), learnAbout(entry)]),
      new Promise((resolve) => setTimeout(resolve, PATIENCE))
    ]).finally(() => {
      waiting(channelId, false);
      if (still()) arrive(channelId);
    });
  } else if (channel.kind === 'text' || channel.kind === 'thread' || channel.kind === 'forum') {
    bus.emit('discord.opened', { channelId });
    const empty = !messagesIn(channelId).length;
    if (empty) waiting(channelId, true);
    void learnAbout(entry).finally(() => {
      if (empty) waiting(channelId, false);
      if (still()) arrive(channelId);
    });
  } else visit(channelId);
  return () => {
    open = false;
    waiting(channelId, false);
  };
}

/** Whoever is quick has written before the room was there. What the others said until then is written all the same. */
function arrive(channelId: Id): void {
  const said = messagesIn(channelId);
  visit(channelId);
  const { kind } = channelOf(channelId) ?? {};
  if (
    kind === 'text' &&
    said.length &&
    said.every(({ authorId }) => authorId === myId()) &&
    brainAvailable('live')
  )
    void fetchHistory(channelId, 'older');
}

/** Shows the grey lines of a channel that is still loading. */
function waiting(channelId: Id, on: boolean): void {
  live.set((s) => {
    if (on) {
      s.loading[channelId] = 'initial';
      delete s.failed[channelId];
    } else if (s.loading[channelId]) delete s.loading[channelId];
  });
}

const isLanding = (server: Server, channel: Channel): boolean =>
  channel.position === 0 || (/welcome|start|lobby|verif/i.test(channel.name) && !!server.rules);

const rulesText = (server: Server): string =>
  (server.rules ?? []).map((rule, i) => `**${i + 1}.** ${rule}`).join('\n');

/** One standing message by whoever runs the server. A new text replaces the old one. */
function postOnce(server: Server, channel: Channel, text: string): void {
  if (!text || messagesIn(channel.id).some((message) => message.text === text)) return;
  if (messagesIn(channel.id).some(({ kind }) => kind === 'text')) return;
  keepActor(server.ownerId);
  insertMessages(channel.id, [
    {
      id: `msg_${channel.id}_standing`,
      channelId: channel.id,
      authorId: server.ownerId,
      at: server.createdAt + DAY,
      kind: 'text',
      text,
      provenance: 'simulated'
    }
  ]);
}

/* -------------------------------------------------- announcements ------------------------------------------------- */

const MOST = 12;
const readAt = new Map<Id, number>();

/**
 * The organisation's real posts and what its own newsroom published, as links with their preview. A server with several
 * such rooms has the posts in the first and the newsroom in the second, not everything twice.
 */
async function announce(channel: Channel, entry: PublicServer): Promise<void> {
  const channelId = channel.id;
  if (!entry.org || Date.now() - (readAt.get(channelId) ?? 0) < HOUR / 2) return;
  const empty = !messagesIn(channelId).length;
  if (empty) waiting(channelId, true);
  try {
    // Met properly first: that is how their address on X is known.
    const org =
      (await tryService('agency')
        ?.meet(entry.org)
        .catch(() => null)) ?? orgBehind(entry);
    if (!org) return;
    const handle = org.handles.x;
    const [page, articles] = await Promise.all([
      handle ? mirror.xPosts(handle).catch(() => null) : null,
      mirror.news({ query: `site:${entry.org}`, limit: 10 }).catch(() => [])
    ]);
    const now = clock.now();
    const from: Ms = now - 60 * DAY;
    const posts = (page?.posts ?? [])
      .filter(({ repostOfId, replyToId, text }) => !repostOfId && !replyToId && text.trim().length > 20)
      .map((post): Message => {
        const url = `https://x.com/${post.handle}/status/${post.id}`;
        return {
          id: `msg_${channelId}_x${post.id}`,
          channelId,
          authorId: org.id,
          at: post.createdAt,
          kind: 'text',
          text: url,
          embeds: [
            {
              url,
              author: { name: `${post.name} (@${post.handle})`, iconUrl: post.avatarUrl },
              description: post.text,
              imageUrl:
                post.media.find(({ kind }) => kind === 'image')?.url ??
                post.media.find(({ posterUrl }) => posterUrl)?.posterUrl ??
                post.card?.imageUrl,
              large: true,
              color: '#1d9bf0',
              footer: 'X',
              provenance: 'mirrored'
            }
          ],
          provenance: 'mirrored'
        };
      });
    const news = articles
      .filter(({ sourceDomain }) => sourceDomain === entry.org || sourceDomain === `www.${entry.org}`)
      // Their whole site is in the feed, also the pages that are no news.
      .filter(({ title }) => title.trim().split(/\s+/).length > 3 && !NO_NEWS.test(title))
      .map((item): Message => ({
        id: `msg_${channelId}_n${item.id}`,
        channelId,
        authorId: org.id,
        at: item.publishedAt,
        kind: 'text',
        text: `**${item.title}**\n${item.url}`,
        embeds: [newsEmbed({ ...item, at: item.publishedAt })],
        provenance: 'mirrored'
      }));
    const there = messagesIn(channelId);
    const known = new Set(there.map(({ id }) => id));
    // Posts and news are read apart: X may not have answered when the news came in.
    const fromX = (id: Id): boolean => id.startsWith(`msg_${channelId}_x`);
    const newest = (x: boolean): Ms =>
      there.filter(({ id, provenance }) => provenance === 'mirrored' && fromX(id) === x).at(-1)?.at ?? from;
    const rooms = channelsOf(channel.serverId ?? '').filter(({ kind }) => kind === 'announcement');
    const room = rooms.findIndex(({ id }) => id === channelId);
    const mine =
      room === 0
        ? posts.length && rooms.length > 1
          ? posts
          : [...posts, ...news]
        : room === 1 && posts.length
          ? news
          : [];
    const fresh = mine
      .filter(({ id, at }) => !known.has(id) && at > Math.max(from, newest(fromX(id))) && at <= now)
      .sort((a, b) => a.at - b.at)
      .slice(-MOST);
    if ((page && !page.failed) || (!handle && articles.length)) readAt.set(channelId, Date.now());
    if (channelOf(channelId)) insertMessages(channelId, fresh);
  } finally {
    if (empty) waiting(channelId, false);
  }
}
