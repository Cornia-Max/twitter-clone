import { isAbout, tellTalk } from '@/world/buzz';
import { plural } from '@/ui/format';
import { accounts, isOut, posts } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** What was posted about a page, for whoever looks at the page. */
export const startPageTalk = (): Unsubscribe =>
  tellTalk('x', (subject) =>
    Object.values(posts.get().byId).flatMap((post) => {
      if (!isOut(post) || post.repostOfId || post.status !== 'live') return [];
      const { id, authorId, text, card, createdAt, metrics } = post;
      const author = accounts.get().byId[authorId];
      if (!author || author.isPlayer || !isAbout(`${text} ${card?.url ?? ''}`, createdAt, subject)) return [];
      return [
        {
          id,
          brand: 'x',
          where: 'X',
          who: `${author.name} @${author.handle}`,
          actorId: author.actorId,
          text,
          at: createdAt,
          ...(metrics.replies > 0 && { more: plural(metrics.replies, 'reply', 'replies') }),
          open: { app: 'x', path: `/${author.handle}/status/${id}` }
        }
      ];
    })
  );
