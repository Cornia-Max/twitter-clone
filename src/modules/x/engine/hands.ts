import { z } from 'zod';
import { clock, MINUTE, SECOND } from '@/kernel/clock';
import { getActor } from '@/world/actors';
import { notify } from '@/world/comms';
import { offerTools, openDoor, openRoom, parcel } from '@/world/hands';
import { accountById, accountOfActor, actorOfAccount } from './accounts';
import { conversationOf, deliver, lineOf, messagesOf } from './dms';
import { lentTo, notePosted } from './delegates';
import { postAs } from './ambient';
import { storedPost } from './posts';
import { createPost } from './publish';
import { isMine, isSilenced, relationsOf } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { XConversation } from '@/contracts/social';
import type { Room, Tool, ToolResult } from '@/contracts/hands';

/* Chats on X as a place where people come back with what they did. */

const UPLOADS = 'x_uploads';

/** The account they write with in this chat. */
const writerIn = (conversation: XConversation, actorId: Id): Id | undefined => {
  const found = conversation.memberIds.find((id) => {
    const account = accountById(id);
    return !!account && !account.isPlayer && actorOfAccount(account)?.id === actorId;
  });
  const actor = getActor(actorId);
  return found ?? (actor && accountOfActor(actor).id);
};

const room: Room = {
  app: 'x_dm',
  where: ({ actorId, ref }) => {
    const conversation = conversationOf(ref);
    const me = conversation && accountById(writerIn(conversation, actorId))?.handle;
    const group = (conversation?.memberIds.length ?? 2) > 2;
    return `${group ? 'a group chat on X, where all of its members read along' : 'direct messages on X'}; their name there is @${me}. Pictures and videos go along, no other files`;
  },
  refuses: ({ mime, sizeBytes }) =>
    !/^(image|video)\//.test(mime)
      ? 'messages on X carry pictures and videos only'
      : mime.startsWith('image/') && sizeBytes > 15 * 1024 * 1024
        ? 'it is too big'
        : null,
  say: async ({ actorId, ref, text, files, at }) => {
    const conversation = conversationOf(ref);
    const writer = conversation && writerIn(conversation, actorId);
    if (!conversation || !writer || getActor(actorId)?.relation.blockedPlayer) return false;
    const account = accountById(writer);
    if (!account || isSilenced(account) || relationsOf(conversation.accountId).blocked[writer]) return false;
    const media = await Promise.all(files.map((file) => parcel(file, UPLOADS)));
    const parts = text
      .split(/\n{2,}/)
      .map((part) => part.trim())
      .filter(Boolean);
    const lines = parts.length > 3 ? [...parts.slice(0, 2), parts.slice(2).join('\n\n')] : parts;
    if (!lines.length && !media.length) return false;
    const late = clock.now() - at > MINUTE;
    deliver(ref, writer, lines.length ? lines : [''], late ? at : clock.now() + 3 * SECOND, media);
    return true;
  },
  heard: ({ actorId, ref, after }) => {
    const conversation = conversationOf(ref);
    const writer = conversation && writerIn(conversation, actorId);
    return conversation
      ? messagesOf(ref)
          .filter(({ at }) => at > after)
          .map((message) => ({
            ...lineOf(message, conversation),
            from: isMine(message.fromId) ? 'player' : message.fromId === writer ? 'actor' : 'other'
          }))
      : [];
  },
  files: ({ ref, after }) =>
    messagesOf(ref)
      .filter(({ at, fromId }) => at > after && isMine(fromId))
      .flatMap(({ media = [] }) =>
        media.map(({ id, kind, name, url }) => ({
          name: name ?? `${id}.${kind === 'video' ? 'mp4' : 'png'}`,
          url
        }))
      )
};

/* ------------------------------------------------------- posts ----------------------------------------------------- */

const refuse = (text: string): ToolResult => ({ text, failed: true });
const statusIn = (text: string): Id | undefined =>
  /status\/(\w+)/.exec(text)?.[1] ?? /^\w+$/.exec(text.trim())?.[0];

const post: Tool<{ as: string; text: string; files: string[]; answers: string }> = {
  name: 'x_post',
  what: 'Posts on X, for everybody to see: with their own account, or in the name of an account of the player that they are a delegate of.',
  input: z.object({
    as: z.string().describe('handle of the account it is posted with'),
    text: z.string(),
    files: z.array(z.string()).describe('pictures or videos on their computer that go with it, at most four'),
    answers: z.string().describe('address of the post it replies to, otherwise empty')
  }),
  run: async ({ as, text, files, answers }, { actor, desk }) => {
    const handle = as.trim().replace(/^@/, '').toLowerCase();
    const own = accountOfActor(actor);
    const lent = lentTo(actor.id)
      .map((id) => accountById(id))
      .find((account) => account?.handle.toLowerCase() === handle);
    if (!lent && own.handle.toLowerCase() !== handle)
      return refuse(
        `They are not signed in as @${as.replace(/^@/, '')}. They have: ${[own, ...lentTo(actor.id).map((id) => accountById(id))].map((one) => `@${one?.handle}`).join(', ')}`
      );
    const media = [];
    for (const path of files.slice(0, 4)) {
      const file = await desk.file(path);
      if (!file) return refuse(`${path}: No such file or directory`);
      if (!/^(image|video)\//.test(file.mime)) return refuse(`${path} is neither a picture nor a video.`);
      media.push(await parcel(file, UPLOADS));
    }
    const replyToId = answers.trim() ? statusIn(answers) : undefined;
    if (answers.trim() && !storedPost(replyToId)) return refuse(`There is no post at ${answers}.`);
    try {
      const made = lent
        ? createPost({ text, media, replyToId }, lent.id)
        : postAs({ actorId: actor.id, text, media, replyToId });
      if (!made) return refuse('X did not take the post.');
      const by = lent ?? own;
      const url = `https://x.com/${by.handle}/status/${made.id}`;
      if (lent) {
        notePosted(lent.id, actor.id, made.id);
        notify({
          appId: 'x',
          title: `${actor.name} posted as @${lent.handle}`,
          body: text.slice(0, 140) || 'A picture',
          path: `/${lent.handle}/status/${made.id}`
        });
      }
      return {
        text: `Posted: ${url}`,
        did: `posted on X as @${by.handle}: "${text.slice(0, 160)}" (${url})`,
        minutes: 3
      };
    } catch (error) {
      return refuse(error instanceof Error ? error.message : 'X did not take the post.');
    }
  }
};

export const startHandsRoom = (): Unsubscribe[] => [
  openRoom(room),
  openDoor({
    service: 'x',
    // Nobody is let in with a key here, X does it with names.
    keysIn: () => [],
    rights: (actor) =>
      lentTo(actor.id).map(
        (id) =>
          `a delegate of the player's X account @${accountById(id)?.handle}: they can post and reply in its name`
      )
  }),
  offerTools('x', ({ actor, job }) =>
    lentTo(actor.id).length ||
    job.place?.app === 'x_dm' ||
    /\bX\b|\btweet|\btwitter|x\.com|\bpost(?:s|ed|ing)?\b/i.test(job.goal)
      ? [post]
      : []
  )
];
