import { bus } from '@/kernel/bus';
import { oneLine } from '@/brain/quote';
import { helpIn } from '@/world/helper';
import { accountById, actorOfAccount, viewAccount } from './accounts';
import { conversationOf, lineOf, messagesOf, sendMessage } from './dms';
import { ancestorsOf, authorOf, storedPost } from './posts';
import { block, createPost, lengthLimit } from './publish';
import { isMine, myId } from './state';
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
  const media = post.media.map(({ kind, alt }) => `[${kind}${alt ? `: ${oneLine(alt)}` : ''}]`).join(' ');
  const quoted = storedPost(post.quoteId);
  return {
    mine: isMine(post.authorId),
    name: author ? `${author.name} (@${author.handle})` : 'Somebody',
    text: [post.text, media, quoted && `[quotes @${authorOf(quoted)?.handle}: ${quoted.text}]`]
      .filter(Boolean)
      .join('\n'),
    at: post.createdAt
  };
};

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
    read: (ref) => {
      const post = storedPost(ref);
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
    }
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
    listen: (arrived) => bus.on('x.dm.received', ({ conversationId }) => arrived(conversationId))
  })
];
