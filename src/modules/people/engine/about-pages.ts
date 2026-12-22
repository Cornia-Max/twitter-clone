import { isAbout, tellTalk } from '@/world/buzz';
import { plural } from '@/ui/format';
import { nameOf, posts } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** What was posted about a page on LinkedIn, by others. */
export const startPageTalk = (): Unsubscribe =>
  tellTalk('linkedin', (subject) =>
    posts
      .get()
      .items.filter(
        ({ deleted, authorId, text, article, at }) =>
          !deleted && authorId !== 'me' && isAbout(`${text} ${article?.url ?? ''}`, at, subject)
      )
      .map(({ id, authorId, text, at, comments }) => ({
        id,
        brand: 'linkedin',
        where: 'LinkedIn',
        who: nameOf(authorId),
        text,
        at,
        ...(comments.length > 0 && { more: plural(comments.length, 'comment') }),
        open: { app: 'linkedin', path: `/feed/update/${id}` }
      }))
  );
