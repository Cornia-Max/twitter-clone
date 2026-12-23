import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { oneLine } from '@/brain/quote';
import { helpIn } from '@/world/helper';
import { accountById, actorOfAccount, viewAccount } from './accounts';
import { conversationOf, lineOf, messagesOf, sendMessage } from './dms';
import { seePictures, withPictures } from './pictures';
import { ancestorsOf, authorOf, storedPost } from './posts';
import { block, createPost, lengthLimit } from './publish';
import { dms, isMine, myId, posts, xNotifications } from './state';
import type { Id, Unsubscribe } from '@/contracts/common';
import type { XPost } from '@/contracts/social';
import type { Line, Step } from '@/world/helper';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Somebody has written into one of the player's chats. */
    'x.dm.received': { conversationId: Id };
  }
}

/* X for the player's assistant: 'x' answers a post (`ref` its id, or 'new'), 'x_dm' a chat. */

const lineFor = (post: XPost): Line => {
  const author = authorOf(post);
  const quoted = storedPost(post.quoteId);
  return {
    mine: isMine(post.authorId),
    name: author ? `${author.name} (@${author.handle})` : 'Somebody',
    text: [withPictures(post), quoted && `[quotes @${authorOf(quoted)?.handle}: ${quoted.text}]`]
      .filter(Boolean)
      .join('\n'),
    at: post.createdAt
  };
};

const followersOf = (id: Id | undefined): number => {
  const account = accountById(id ?? '');
  return account ? viewAccount(account).followers : 0;
};

/** Replies, quotes and mentions without an answer of the player's: nobody answers all of them, so the loudest. */
function unanswered(since: number): Id[] {
  const answered = new Set(
    Object.values(posts.get().byId).flatMap((p) => (p.replyToId && isMine(p.authorId) ? [p.replyToId] : []))
  );
  return xNotifications
    .get()
    .items.flatMap((n) => {
      const post = ['reply', 'mention', 'quote'].includes(n.kind) ? storedPost(n.postId) : undefined;
      return n.at >= since &&
        n.accountId === myId() &&
        post?.status === 'live' &&
        !isMine(post.authorId) &&
        withPictures(post).trim().length > 12 &&
        !answered.has(post.id)
        ? [{ id: post.id, ears: followersOf(post.authorId) + post.metrics.likes * 50 }]
        : [];
    })
    .sort((a, b) => b.ears - a.ears)
    .slice(0, 4)
    .map(({ id }) => id);
}

const blockStep = (accountId: Id, handle: string): Step => ({
  id: 'block',
  label: `Block @${handle}`,
  what: `blocks @${handle}: they can no longer answer or write`,
  run: () => {
    block(accountId);
    return `@${handle} is blocked.`;
  }
});

export const startHelping = (): Unsubscribe[] => [
  helpIn('x', {
    read: async (ref) => {
      const post = storedPost(ref);
      await seePictures([post, storedPost(post?.replyToId)]);
      const maxLength = lengthLimit(myId());
      const me = accountById(myId());
      const facts =
        me && `You write as @${me.handle} (${viewAccount(me).followers.toLocaleString('en-US')} followers).`;
      if (!post)
        return {
          app: 'x',
          ref,
          with: 'everybody',
          lines: [],
          stamp: 'new',
          place: 'A post on X, one or two sentences, no hashtags.',
          maxLength,
          open: true,
          facts
        };
      const author = authorOf(post);
      const seen = author && viewAccount(author);
      return {
        app: 'x',
        ref,
        with: author ? `@${author.handle}` : 'them',
        actorId: actorOfAccount(author)?.id,
        lines: [...ancestorsOf(post, 6), post].map(lineFor),
        stamp: post.id,
        place:
          'A public reply on X: one or two sentences, as people type there, no hashtags, no greeting. It goes under their post, so do not repeat it and do not begin with their handle.',
        maxLength,
        open: true,
        facts: [
          facts,
          seen &&
            `@${seen.handle}: ${oneLine(seen.bio)}, ${seen.followers.toLocaleString('en-US')} followers. Their post has ${post.metrics.likes.toLocaleString('en-US')} likes.`
        ]
          .filter(Boolean)
          .join('\n'),
        steps: author && !isMine(author.id) ? [blockStep(author.id, author.handle)] : []
      };
    },
    send: (ref, text) => {
      if (!storedPost(ref)) return 'This post is gone.';
      createPost({ text, replyToId: ref });
      return undefined;
    },
    path: (ref) => {
      const post = storedPost(ref);
      return post ? `/${authorOf(post)?.handle ?? 'i'}/status/${post.id}` : '/';
    },
    waiting: (since) => unanswered(Math.max(since, clock.now() - 1.5 * DAY))
  }),
  helpIn('x_dm', {
    read: (ref) => {
      const conversation = conversationOf(ref);
      if (!conversation) return undefined;
      const all = messagesOf(ref).slice(-40);
      const others = conversation.memberIds.filter((id) => id !== conversation.accountId);
      const other = accountById(others[0]);
      return {
        app: 'x_dm',
        ref,
        with: conversation.name ?? other?.name ?? 'them',
        actorId: others.length === 1 ? actorOfAccount(other)?.id : undefined,
        lines: all.map((m) => ({
          mine: isMine(m.fromId),
          name: accountById(m.fromId)?.name,
          text: lineOf(m, conversation).text,
          at: m.at
        })),
        stamp: all.at(-1)?.id ?? 'new',
        place: 'A direct message on X: one to three short sentences, no greeting, no name at the end.',
        facts:
          other &&
          `@${other.handle}: ${oneLine(other.bio)}, ${viewAccount(other).followers.toLocaleString('en-US')} followers.`,
        steps: other && others.length === 1 ? [blockStep(other.id, other.handle)] : []
      };
    },
    send: async (ref, text) => {
      const conversation = conversationOf(ref);
      if (!conversation) return 'This chat is gone.';
      try {
        await sendMessage({ accountId: conversation.accountId, toId: ref, text });
        return undefined;
      } catch (error) {
        return error instanceof Error ? error.message : 'It could not be sent.';
      }
    },
    path: (ref) => `/messages/${ref}`,
    waiting: (since) => {
      const { conversations, messages } = dms.get();
      const last = new Map(messages.map((m) => [m.conversationId, m]));
      return [...last]
        .flatMap(([id, m]) => {
          const chat = conversations[id];
          return chat?.accountId === myId() && !chat.muted && m.at >= since && !isMine(m.fromId)
            ? [{ id, ears: followersOf(m.fromId), at: m.at }]
            : [];
        })
        .sort((a, b) => b.ears - a.ears || b.at - a.at)
        .slice(0, 8)
        .map(({ id }) => id);
    },
    listen: (arrived) => bus.on('x.dm.received', ({ conversationId }) => arrived(conversationId))
  })
];
