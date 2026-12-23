import { expect, it } from 'vitest';
import { HOUR } from '@/kernel/clock';
import { pressPosts } from './feed';
import type { NewsItem } from '@/contracts/mirror';

const now = Date.UTC(2026, 11, 23, 12);
const item = (n: number, sourceDomain: string, more: Partial<NewsItem> = {}): NewsItem => ({
  id: String(n),
  title: `Story ${n}`,
  url: `https://${sourceDomain}/${n}`,
  source: sourceDomain,
  sourceDomain,
  publishedAt: now - n * HOUR,
  imageUrl: 'https://example.com/a.jpg',
  snippet: `What story ${n} is about.`,
  ...more
});

it('puts one real article of each newspaper into the feed, with its picture, and never twice', () => {
  const news = [
    item(1, 'cnn.com'),
    item(2, 'cnn.com'),
    item(3, 'theverge.com', { imageUrl: undefined }),
    item(4, 'techcrunch.com'),
    item(5, 'nobody-knows.example'),
    item(80, 'wired.com')
  ];
  const posts = pressPosts(news, [], now);
  expect(posts.map(({ article }) => article?.title)).toEqual(['Story 1', 'Story 4']);
  expect(posts[0]).toMatchObject({ text: 'What story 1 is about.', provenance: 'simulated' });
  expect(pressPosts(news, posts, now).map(({ article }) => article?.title)).toEqual(['Story 2']);
});
