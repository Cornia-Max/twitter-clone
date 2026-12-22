import { beforeEach, expect, it, vi } from 'vitest';
import { filledUp } from './open-search';

const answers = vi.hoisted(() => new Map<string, unknown>());
const asked = vi.hoisted(() => [] as string[]);
vi.mock('./store', () => ({
  ask: (_kind: string, url: string, _query: unknown, otherwise: unknown) => {
    asked.push(new URL(url).hostname);
    return Promise.resolve(answers.get(new URL(url).hostname) ?? otherwise);
  }
}));

const page = (n: number, title: string) => ({
  title,
  url: `https://site${n}.org/${n}`,
  snippet: '',
  site: `site${n}.org`
});

beforeEach(() => {
  asked.length = 0;
  answers.clear();
});

it('leaves a page of results alone that answers the search', async () => {
  const good = [1, 2, 3, 4, 5].map((n) => page(n, 'Python asyncio threads'));
  expect(await filledUp('python asyncio threads', good)).toBe(good);
  expect(asked).toEqual([]);
});

it('puts what the open services know above what misses the question', async () => {
  answers.set('api.stackexchange.com', {
    items: [{ title: 'Run asyncio in a thread &amp; wait', link: 'https://stackoverflow.com/q/1', score: 3 }]
  });
  answers.set('en.wikipedia.org', {
    pages: [{ key: 'Async/await', title: 'Async/await', excerpt: 'A <b>thread</b> runs asyncio in Python' }]
  });
  const poor = [1, 2, 3].map((n) => page(n, 'Python snakes'));
  const list = await filledUp('python asyncio run in thread', poor);
  expect(list.map(({ site }) => site)).toContain('stackoverflow.com');
  expect(list[0].site).not.toMatch(/^site/);
  expect(list.find(({ site }) => site === 'en.wikipedia.org')?.url).toBe(
    'https://en.wikipedia.org/wiki/Async/await'
  );
});

it('keeps the poor page when nobody knows better', async () => {
  const poor = [page(1, 'Python snakes')];
  expect(await filledUp('python asyncio run in thread', poor)).toBe(poor);
});
