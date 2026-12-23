import { bus } from '@/kernel/bus';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { getActor } from '@/world/actors';
import { airKeys, handOver, jobNow, keysIn, nudge, openRoom, strangeKeys } from '@/world/hands';
import { noticeWallets } from '@/world/pay';
import { parseVfsUrl, vfsUrl } from '@/ui/media-url';
import { planBurst } from './burst';
import { othersIn, relationTo } from './dms';
import { clyde, receive, showTyping } from './messages';
import { keepActor, userOf } from './people';
import { permissionsIn } from './permissions';
import { lineText, saidEarlier } from './prompt';
import { resolveText } from './resolve-text';
import { canSee } from './servers';
import { channelOf, messagesIn, myId, serverOf } from './state';
import { enqueue, takeBack } from './talk';
import type { DeskFile, Place, Room } from '@/contracts/hands';
import type { Id, MediaItem, Unsubscribe } from '@/contracts/common';
import type { Channel, Message, UserId } from './types';

/* Discord as a place where people come back with what they did: messages, pictures and files under their own name. */

const homeOf = (channel: Channel): Channel | undefined =>
  channel.kind === 'thread' ? channelOf(channel.parentId) : channel;

function mayWrite(channel: Channel, actorId: UserId): boolean {
  const server = serverOf(channel.serverId);
  if (!server) return relationTo(actorId) !== 'blocked' && !getActor(actorId)?.relation.blockedPlayer;
  const home = homeOf(channel);
  if (!home || !server.members[actorId] || (server.members[actorId].timeoutUntil ?? 0) > clock.now())
    return false;
  return (
    canSee(server, channel, actorId) &&
    permissionsIn(server, actorId, home).has(channel.kind === 'thread' ? 'send_threads' : 'send')
  );
}
function mayAttach(channel: Channel, actorId: UserId): boolean {
  const server = serverOf(channel.serverId);
  return !server || permissionsIn(server, actorId, homeOf(channel)).has('attach');
}

/** What is sent stays as it was, whatever becomes of the file on their computer. */
const UPLOADS = 'discord_uploads';
const LARGEST = 10 * 1024 * 1024;

async function upload(file: DeskFile): Promise<MediaItem> {
  const id = newId('file');
  const from = parseVfsUrl(file.url);
  const path = `/${id}/${file.name}`;
  if (from) await vfs.copy(from.volume, from.path, UPLOADS, path);
  const kind = /^(image|video|audio)\//.exec(file.mime)?.[1] as 'image' | 'video' | 'audio' | undefined;
  const textual =
    !kind && file.sizeBytes < 2_000_000 && /^text\/|json|xml|yaml|javascript|python/.test(file.mime);
  const excerpt =
    textual && from ? (await vfs.readText(from.volume, from.path).catch(() => '')).slice(0, 1500) : undefined;
  return {
    id,
    kind: file.mime === 'image/gif' ? 'gif' : (kind ?? 'file'),
    url: from ? vfsUrl(UPLOADS, path) : file.url,
    name: file.name,
    sizeBytes: file.sizeBytes,
    ...(file.width && { width: file.width, height: file.height }),
    ...((file.alt ?? excerpt) && { alt: file.alt ?? excerpt }),
    provenance: 'fictional'
  };
}

/** People hit Enter where others make a paragraph. Code stays in one piece. */
function inMessages(text: string): string[] {
  const parts = text.includes('```') ? [text] : text.split(/\n{2,}/);
  const lines = parts.map((part) => part.trim()).filter(Boolean);
  const kept = lines.length > 3 ? [...lines.slice(0, 2), lines.slice(2).join('\n')] : lines;
  return kept.map((line) =>
    line.length > 1990 ? `${line.slice(0, 1980)}…${line.includes('```') ? '\n```' : ''}` : line
  );
}

const said = (channelId: Id, after: number): Message[] =>
  messagesIn(channelId).filter(({ at, kind, ephemeral }) => at > after && kind === 'text' && !ephemeral);

export const room: Room = {
  app: 'discord',
  where: ({ actorId, ref }) => {
    const channel = channelOf(ref);
    const server = serverOf(channel?.serverId);
    const handle = userOf(actorId).username;
    if (channel?.kind === 'group')
      return `a private group chat on Discord with the player and ${othersIn(channel)
        .filter((id) => id !== actorId)
        .map((id) => userOf(id).name)
        .join(', ')}, where all of them read along; their name there is ${handle}`;
    if (!channel || !server) return `direct messages on Discord, their name there is ${handle}`;
    const earlier = saidEarlier(channel, server, 16);
    return `${channel.kind === 'thread' ? `the thread "${channel.name}"` : `#${channel.name}`} on the Discord server "${server.name}", where everybody in the channel reads along; their name there is ${handle}${earlier ? `. The player wrote there earlier, and it stands, so nobody asks for it again:\n${earlier}` : ''}`;
  },
  canAttach: ({ actorId, ref }) => {
    const channel = channelOf(ref);
    return !!channel && mayAttach(channel, actorId);
  },
  say: async ({ actorId, ref, text, files, at }) => {
    const channel = channelOf(ref);
    if (!channel || !mayWrite(channel, actorId)) return false;
    keepActor(actorId);
    const server = serverOf(channel.serverId);
    const fits = files.filter(({ sizeBytes }) => sizeBytes <= LARGEST);
    const attachments = mayAttach(channel, actorId) ? await Promise.all(fits.map(upload)) : [];
    const lines = inMessages(resolveText(text, { server, channel }));
    if (!lines.length && attachments.length) lines.push('');
    if (!lines.length) return false;
    takeBack(ref, actorId);
    const provenance = getActor(actorId)?.real ? 'simulated' : 'fictional';
    const messages = lines.map((line, i): Message => ({
      id: newId('msg'),
      channelId: ref,
      authorId: actorId,
      at: 0,
      kind: 'text',
      text: line,
      // The picture comes with the last words.
      ...(i === lines.length - 1 && attachments.length && { attachments }),
      provenance
    }));
    // The page was closed meanwhile: it was said back then.
    if (clock.now() - at > MINUTE)
      messages.forEach((message, i) => receive({ ...message, at: at + i * 4 * SECOND }));
    else {
      const plan = planBurst({
        lines: messages.map((message, i) => ({ message, waitSec: i ? 1.5 : 0 })),
        reactions: [],
        start: clock.now()
      });
      // It is already decided and done, so a new message of the player does not take it back.
      for (const item of plan)
        if (item.type === 'say') item.typingFrom = Math.min(item.typingFrom, clock.now());
      enqueue(ref, plan);
    }
    return true;
  },
  heard: ({ actorId, ref, after }) => {
    const server = serverOf(channelOf(ref)?.serverId);
    return said(ref, after).map((message) => ({
      from: message.authorId === myId() ? 'player' : message.authorId === actorId ? 'actor' : 'other',
      name: userOf(message.authorId).name,
      text: lineText(message, server),
      at: message.at
    }));
  },
  files: ({ ref, after }) =>
    said(ref, after)
      .filter(({ authorId }) => authorId === myId())
      .flatMap(({ attachments = [] }) => attachments.map(({ name, url }) => ({ name: name ?? 'file', url }))),
  typing: ({ actorId, ref, forMs }) => showTyping(ref, actorId, forMs)
};

/** Who is in a channel, a thread or a group with the player, whether they are around or not. */
const membersOf = (channel: Channel): UserId[] => {
  const server = serverOf(channel.serverId);
  return server ? Object.keys(server.members).filter((id) => id !== myId()) : othersIn(channel);
};
/** Who reads along. In a private conversation of two that is up to `converse`, which knows whether they read it. */
const readersOf = (channel: Channel): UserId[] => {
  const server = serverOf(channel.serverId);
  return channel.kind === 'dm'
    ? []
    : membersOf(channel).filter((id) => getActor(id) && (!server || canSee(server, channel, id)));
};

const placeOf = (channelId: Id): Place => ({ app: 'discord', ref: channelId });
const SERVICE_NAMES: Record<string, string> = { huggingface: 'huggingface.co', github: 'github.com' };

function onWords(message: Message): void {
  if (message.authorId !== myId() || message.kind !== 'text') return;
  const channel = channelOf(message.channelId);
  if (!channel) return;
  const server = serverOf(channel.serverId);
  noticeWallets(message.text, {
    where: server
      ? `#${channel.name} on ${server.name}`
      : `Discord, with ${othersIn(channel)
          .map((id) => userOf(id).name)
          .join(', ')}`,
    public: !!server && server.kind !== 'company',
    actorIds: channel.kind === 'dm' ? othersIn(channel) : readersOf(channel),
    place: { app: 'discord', ref: channel.id }
  });
  if (keysIn(message.text).some(({ works }) => works)) {
    for (const id of readersOf(channel)) handOver(id, message.text, true);
    // More people read there than those one knows by name.
    if (server && server.kind !== 'company')
      airKeys(message.text, `a message in #${channel.name} on the Discord server ${server.name}`);
  }
  const [strange] = strangeKeys(message.text);
  if (strange)
    clyde(
      channel.id,
      `${strange.shown} is not a key from this game, so it opens nothing here. If it is a real one, delete it on the real ${SERVICE_NAMES[strange.service] ?? 'website'} now. The game does not use it and sends it nowhere.`
    );
  // Whoever is at work for this channel looks up from it. In direct messages `converse` does that.
  if (channel.kind !== 'dm')
    for (const id of workingIn(channel.id)) {
      const job = jobNow(id, placeOf(channel.id));
      if (job) nudge(job, clock.now() + 3 * SECOND);
    }
}

/** People who are doing something for this channel right now. They answer from there. */
export const workingIn = (channelId: Id): UserId[] => {
  const channel = channelOf(channelId);
  if (!channel) return [];
  return membersOf(channel).filter((id) => {
    const job = jobNow(id, placeOf(channelId));
    return !!job && job.startedAt <= clock.now();
  });
};

export const startHandsRoom = (): Unsubscribe[] => [openRoom(room), bus.on('discord.message', onWords)];
