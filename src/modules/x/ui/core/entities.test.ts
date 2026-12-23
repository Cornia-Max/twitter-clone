import { describe, expect, it } from 'vitest';
import { cutText, dropLastLink, parseText, shortLink, splitReplyNames } from './entities';
import { internalPath, parseRoute, to } from './routes';

const kinds = (text: string): string[] =>
  parseText(text)
    .filter((part) => part.kind !== 'text')
    .map((part) => `${part.kind}:${part.kind === 'link' ? part.url : part.text}`);

describe('text entities', () => {
  it('finds mentions, tags, cashtags and links', () => {
    expect(kinds('Hi @OpenAI, see #GPT6 and $NVDA at https://openai.com/jobs.')).toEqual([
      'mention:@OpenAI',
      'tag:#GPT6',
      'tag:$NVDA',
      'link:https://openai.com/jobs'
    ]);
  });
  it('leaves mail addresses, prices, issue numbers and versions alone', () => {
    expect(kinds('write a@b.com, pay $500, fix #42, v1.2 e.g. this')).toEqual([]);
  });
  it('links bare domains without swallowing the sentence', () => {
    expect(kinds('We launched on example.com! Docs: docs.acme.dev/start, enjoy.')).toEqual([
      'link:https://example.com',
      'link:https://docs.acme.dev/start'
    ]);
  });
  it('keeps balanced brackets in links and drops the ones around them', () => {
    expect(kinds('(https://en.wikipedia.org/wiki/X_(social_network))')).toEqual([
      'link:https://en.wikipedia.org/wiki/X_(social_network)'
    ]);
  });
  it('gives back the whole text', () => {
    const text = 'a @b #c https://d.com/e, f.\n$TSLA 日本 #日本語';
    const joined = parseText(text)
      .map((p) => (p.kind === 'link' ? p.url : p.text))
      .join('');
    expect(joined).toBe(text);
  });
  it('shortens links like X', () => {
    expect(shortLink('https://www.nasa.gov/')).toBe('nasa.gov');
    expect(shortLink('https://www.nasa.gov/image-article/nasa-looks-ahead')).toBe(
      'nasa.gov/image-article/nasa…'
    );
  });
  it('separates the names a reply starts with', () => {
    expect(splitReplyNames('@a @b_c hello @d')).toEqual({ names: ['a', 'b_c'], rest: 'hello @d' });
    // Whoever is only called in stays in the text.
    expect(splitReplyNames('@a @grok is that so', new Set(['a']))).toEqual({
      names: ['a'],
      rest: '@grok is that so'
    });
    expect(splitReplyNames('hello @d')).toEqual({ names: [], rest: 'hello @d' });
  });
  it('drops only a trailing link that is drawn below', () => {
    expect(dropLastLink('read this https://a.com/b', () => true)).toBe('read this');
    expect(dropLastLink('read this https://a.com/b', () => false)).toBe('read this https://a.com/b');
    expect(dropLastLink('https://a.com/b is good', () => true)).toBe('https://a.com/b is good');
  });
  it('cuts long posts at a word', () => {
    expect(cutText('short')).toBeNull();
    expect(cutText(`${'word '.repeat(50)}https://example.com/${'a'.repeat(200)}`)).toBeNull();
    const cut = cutText('word '.repeat(100)) ?? '';
    expect(cut.length).toBeLessThanOrEqual(280);
    expect(cut.endsWith('word')).toBe(true);
    expect(cutText(Array.from({ length: 30 }, (_, i) => `${i}`).join('\n'))?.split('\n')).toHaveLength(14);
  });
});

describe('routes', () => {
  it('reads the deep links other apps use', () => {
    expect(parseRoute('/')).toEqual({ screen: 'home' });
    expect(parseRoute('/OpenAI')).toEqual({ screen: 'profile', handle: 'OpenAI', tab: 'posts' });
    expect(parseRoute('/OpenAI/with_replies')).toMatchObject({ tab: 'replies' });
    expect(parseRoute('/OpenAI/status/12?s=20')).toEqual({ screen: 'post', handle: 'OpenAI', id: '12' });
    expect(parseRoute('/OpenAI/status/12/photo/2')).toMatchObject({ screen: 'photo', index: 1 });
    expect(parseRoute('/search?q=%23ai&f=live')).toEqual({ screen: 'search', query: '#ai', tab: 'live' });
    expect(parseRoute('/i/web/status/99')).toMatchObject({ screen: 'post', id: '99' });
    expect(parseRoute('/notifications/mentions')).toEqual({ screen: 'notifications', tab: 'mentions' });
    expect(parseRoute('/OpenAI/following')).toMatchObject({ screen: 'follows', tab: 'following' });
    expect(parseRoute('/what/is/this')).toEqual({ screen: 'missing' });
  });
  it('fills the composer from a share', () => {
    expect(
      parseRoute('/compose/post?text=a%26b&url=https%3A%2F%2Fx.dev&media=vfs:phone:/a.png,vfs:phone:/b.png')
    ).toEqual({
      screen: 'compose',
      text: 'a&b',
      url: 'https://x.dev',
      media: ['vfs:phone:/a.png', 'vfs:phone:/b.png'],
      replyTo: undefined,
      quote: undefined,
      draft: undefined
    });
    expect(parseRoute(to.compose({ replyTo: '5', text: 'a + b' }))).toMatchObject({
      replyTo: '5',
      text: 'a + b'
    });
  });
  it('survives broken escapes', () => {
    expect(parseRoute('/search?q=100%')).toMatchObject({ query: '100%' });
    expect(parseRoute('/i/trending/50%')).toMatchObject({ screen: 'story', title: '50%' });
  });
  it('keeps links to X inside X', () => {
    expect(internalPath('https://twitter.com/a/status/1')).toBe('/a/status/1');
    expect(internalPath('https://x.com')).toBe('/');
    expect(internalPath('https://x.com/i/broadcasts/2r')).toBeNull();
    expect(internalPath('https://fox.com/a')).toBeNull();
  });
});
