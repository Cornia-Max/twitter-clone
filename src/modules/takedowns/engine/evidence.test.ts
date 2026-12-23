import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rememberActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { hostContent } from '@/world/published';
import { borrowedName, examine, lookAround, namedWorks, originOf, type Source } from './evidence';
import { takedowns } from './state';
import type { Located } from '@/world/published';
import type { SourceFile } from './compare';

const world = vi.hoisted(() => ({
  files: {} as Record<string, { path: string; text: string }[]>,
  wiki: {} as Record<string, { title: string; description: string; extract: string; url: string }>,
  hub: {} as Record<string, { license: string }>,
  raw: {} as Record<string, string>,
  search: [] as { url: string; title: string; snippet: string; site: string }[],
  asked: 0
}));
vi.mock('@/mirror', () => ({
  mirror: {
    wikiSummary: async (title: string) => world.wiki[title] ?? null,
    hfRepo: async (_: string, id: string) => world.hub[id] ?? null,
    raw: async (url: string) =>
      world.raw[url] ? { status: 200, body: world.raw[url], encoding: 'utf8' } : null,
    webSearch: async () => {
      world.asked++;
      return world.search;
    }
  }
}));
vi.mock('./things', () => ({
  volumeOf: (item: { volume?: string }) => item.volume,
  readFiles: async (volume: string) => world.files[volume] ?? [],
  versionOf: async (item: { shows: string }) => String(item.shows.length),
  picturesOf: (item: { pictures?: string[] }) => item.pictures ?? [],
  hashOf: async (url: string) => (url.startsWith('hash:') ? BigInt(`0x${url.slice(5)}`).toString() : null)
}));

const code = (seed: string, rows = 40): string =>
  Array.from(
    { length: rows },
    (_, i) =>
      `  const ${seed}${i} = await load${seed}(${i}, { retries: ${i % 7}, name: '${seed}-${i * 13}' });\n  if (!${seed}${i}) throw new Error('${seed} ${i} is not there');`
  ).join('\n');

const MIT = `MIT License

Copyright (c) 2025 Orbit Tools

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software. The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.`;

const theirs: SourceFile[] = [
  { path: 'src/queue.ts', text: code('queue') },
  { path: 'src/worker.ts', text: code('worker') },
  { path: 'LICENSE', text: MIT }
];
const orbit: Source = {
  title: 'orbit-tools/relay',
  url: 'https://github.com/orbit-tools/relay',
  ownerName: 'orbit-tools',
  volume: 'theirs',
  dir: '/'
};
const thing = (more: Partial<Located> = {}): Located => ({
  platform: 'github',
  ref: 'r1',
  url: 'https://github.com/ana/fastqueue',
  title: 'ana/fastqueue',
  kind: 'code',
  at: 2_000_000,
  shows: 'A small queue',
  volume: 'mine',
  ...more
});

beforeEach(() => {
  Object.assign(world, { files: { theirs }, wiki: {}, hub: {}, raw: {}, search: [], asked: 0 });
  takedowns.reset();
});

describe('files', () => {
  it('finds a copy without the notice the licence asks for', async () => {
    world.files.mine = [
      { path: 'lib/queue.ts', text: theirs[0].text },
      { path: 'lib/worker.ts', text: theirs[1].text }
    ];
    const found = await examine(thing(), [orbit], []);
    expect(found).toMatchObject({
      kind: 'licence',
      source: { title: 'orbit-tools/relay' },
      licence: { name: 'MIT' }
    });
    expect(found?.facts).toMatch(/2 of 2 files/);
  });
  it('asks the original for its terms when the copy on the disk lost them', async () => {
    world.files.theirs = theirs.slice(0, 2);
    world.files.mine = theirs.slice(0, 2);
    world.raw['https://raw.githubusercontent.com/orbit-tools/relay/HEAD/LICENSE'] = MIT;
    expect(await examine(thing(), [orbit], [])).toMatchObject({ licence: { name: 'MIT' } });
  });
  it('has nothing against a copy that keeps the notice', async () => {
    world.files.mine = theirs;
    expect(await examine(thing(), [orbit], [])).toBeNull();
  });
  it('has nothing against work of their own', async () => {
    world.files.mine = [
      { path: 'src/queue.ts', text: code('mailbox') },
      { path: 'src/worker.ts', text: code('clerk') }
    ];
    expect(await examine(thing(), [orbit], [])).toBeNull();
  });
});

describe('models and datasets', () => {
  const card = (text: string): void => void (world.files.mine = [{ path: 'README.md', text }]);
  it('knows the terms of the model it was made from', async () => {
    world.hub['meta-llama/Llama-3.1-8B'] = { license: 'llama3.1' };
    card('---\nbase_model: meta-llama/Llama-3.1-8B\nlicense: mit\n---\n# Tiny helper');
    const found = await examine(
      thing({ kind: 'model', platform: 'huggingface', title: 'ana/helper' }),
      [],
      []
    );
    expect(found?.kind).toBe('licence');
    expect(found?.facts).toMatch(/Llama/);
  });
  it('takes a free base for what it is', async () => {
    world.hub['Qwen/Qwen3-4B'] = { license: 'apache-2.0' };
    card('---\nbase_model: Qwen/Qwen3-4B\nlicense: apache-2.0\n---\n# Tiny helper');
    expect(await examine(thing({ kind: 'model' }), [], [])).toBeNull();
  });
  it('reads which works a card says it holds', async () => {
    world.wiki['The Glass Harbour'] = {
      title: 'The Glass Harbour',
      description: '2014 novel by somebody',
      extract: 'A novel.',
      url: 'https://en.wikipedia.org/wiki/The_Glass_Harbour'
    };
    card('# Harbour LM\nFine-tuned on the full text of "The Glass Harbour" and nothing else.');
    expect(await examine(thing({ kind: 'model' }), [], [])).toMatchObject({ kind: 'work' });
    world.wiki['The Glass Harbour'].description = '1851 novel by somebody';
    expect(await examine(thing({ kind: 'model' }), [], [])).toBeNull();
  });
  it('does not take every quoted title for training data', () => {
    expect(namedWorks('Talks like a character from "Blade Runner". Fine-tuned on my own chats.')).toEqual([]);
    expect(namedWorks('It was trained on all *Star Harbour* scripts.')).toEqual(['Star Harbour']);
  });
});

describe('posts and pictures', () => {
  const by = rememberActor({
    ...persona('ev-tara'),
    id: 'p_tara',
    name: 'Tara Quist',
    handles: { x: 'taraquist' }
  });
  const words =
    'Every scheduler I have ever written ended up as a queue with opinions, and every queue I trusted ended up as a scheduler without a manual.';
  const hers: Located = {
    platform: 'x',
    ref: '1',
    byId: by.id,
    url: 'https://x.com/taraquist/status/1',
    title: 'Post by Tara',
    kind: 'post',
    at: 1_000_000,
    shows: words,
    pictures: ['hash:ff00ff00ff00ff00']
  };
  const post = (shows: string, more: Partial<Located> = {}): Located =>
    thing({
      platform: 'x',
      kind: 'post',
      url: 'https://x.com/ana/status/2',
      shows,
      volume: undefined,
      ...more
    });
  it('finds the same words, unless they are quoted or the author is named', async () => {
    expect(await examine(post(words), [], [hers])).toMatchObject({
      kind: 'post',
      source: { ownerId: 'p_tara' }
    });
    expect(await examine(post(`"${words}" (@taraquist)`), [], [hers])).toBeNull();
    expect(await examine(post(words, { at: 500_000 }), [], [hers])).toBeNull();
    expect(await examine(post('Good morning everybody, back to work on the queue.'), [], [hers])).toBeNull();
  });
  it('finds nearly the same picture and not another one', async () => {
    const mine = (picture: string): Located => post('look at this', { pictures: [picture] });
    expect(await examine(mine('hash:ff00ff00ff00ff01'), [], [hers])).toMatchObject({ kind: 'picture' });
    expect(await examine(mine('hash:0f0f0f0f0f0f0f0f'), [], [hers])).toBeNull();
  });
});

describe('sites and names', () => {
  it('compares a saved page with the page it names', async () => {
    const text = Array.from(
      { length: 30 },
      (_, i) => `Our kitchen number ${i} bakes ${i * 3} loaves before dawn.`
    ).join(' ');
    const html = `<!-- saved from url=(0024)https://loaf-house.com/ --><html><body><p>${text}</p></body></html>`;
    expect(originOf(html)).toBe('https://loaf-house.com/');
    world.files.mine = [{ path: 'index.html', text: html }];
    world.raw['https://loaf-house.com/'] = `<html><body><p>${text}</p></body></html>`;
    const site = thing({ kind: 'website', url: 'https://bread.vercel.app', title: 'bread' });
    expect(await examine(site, [], [])).toMatchObject({ kind: 'page' });
    world.raw['https://loaf-house.com/'] = '<html><body><p>Closed for good.</p></body></html>';
    expect(await examine(site, [], [])).toBeNull();
  });
  it('knows a borrowed name from an ordinary word', () => {
    expect(borrowedName('spotify', 'spotify.vercel.app', 'Listen now')).toBe('spotify.com');
    expect(borrowedName('spotify-stats', 'spotify-stats.vercel.app', 'An unofficial page')).toBeNull();
    expect(borrowedName('meta-notes', 'meta-notes.vercel.app', '')).toBeNull();
    expect(borrowedName('my-notes', 'my-notes.vercel.app', 'better than Spotify')).toBeNull();
  });
});

describe('looking around', () => {
  let stop = (): void => undefined;
  afterEach(() => stop());
  it('looks at each version once, and what the player wrote stays here', async () => {
    const long =
      'This is a rather long post of mine about nothing in particular that goes on for more than twenty two words so that it is worth asking somebody.';
    const mine = { ...thing({ platform: 'x', kind: 'post', shows: long, volume: undefined }) };
    let read = 0;
    stop = hostContent({
      id: 'x',
      name: 'X',
      copyrightMail: 'copyright@x.com',
      mine: () => [mine],
      others: () => (read++, []),
      find: () => mine,
      takeDown: () => true,
      putBack: () => true
    });
    await lookAround();
    await lookAround();
    expect(read).toBe(1);
    mine.shows += ' And more.';
    await lookAround();
    expect(read).toBe(2);
    expect(world.asked).toBe(0);
  });
});
