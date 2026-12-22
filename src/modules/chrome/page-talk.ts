import { clock } from '@/kernel/clock';
import { isAbout, tellTalk } from '@/world/buzz';
import { plural } from '@/ui/format';
import { hn } from './hn/state';
import { press } from './press/state';
import type { Unsubscribe } from '@/contracts/common';

/** Threads on Hacker News and articles of this world that are about a page. */
export const startPageTalk = (): Unsubscribe[] => [
  tellTalk('hn', (subject) =>
    hn
      .get()
      .threads.filter(
        ({ title, url, facts, at }) =>
          at <= clock.now() && isAbout(`${title} ${url} ${facts.slice(0, 600)}`, at, subject)
      )
      .map(({ id, title, by, at, comments }) => ({
        id,
        brand: 'hackernews',
        where: 'Hacker News',
        who: by,
        text: title,
        // The thread is as new as the last thing said in it.
        at: comments.reduce((latest, one) => Math.max(latest, one.at), at),
        more: plural(comments.length, 'comment'),
        open: { url: `https://news.ycombinator.com/item?id=${id}` }
      }))
  ),
  tellTalk('press', (subject) => {
    const news = new Set(subject.news.map(({ id }) => id));
    return press
      .get()
      .articles.filter(
        ({ headlineId, title, dek, body, publishedAt }) =>
          (headlineId && news.has(headlineId)) ||
          isAbout(
            `${title} ${dek} ${typeof body === 'string' ? body.slice(0, 1200) : ''}`,
            publishedAt,
            subject
          )
      )
      .map(({ id, outlet, title, url, publishedAt, comments }) => ({
        id,
        brand: 'news',
        where: outlet,
        who: outlet,
        text: title,
        at: publishedAt,
        ...(comments.length > 0 && { more: plural(comments.length, 'comment') }),
        open: { url }
      }));
  })
];
