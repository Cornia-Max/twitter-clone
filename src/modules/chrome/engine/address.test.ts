import { describe, expect, it } from 'vitest';
import { destination, fileNameOf, isDownload, parseInput, queryOf, shownAddress } from './address';

const url = (text: string): string | undefined => {
  const intent = parseInput(text);
  return intent?.kind === 'url' ? intent.url : undefined;
};

describe('what was typed: an address or a search', () => {
  it.each([
    ['huggingface.co', 'https://huggingface.co/'],
    ['x.com/AnthropicAI', 'https://x.com/AnthropicAI'],
    ['  Example.COM  ', 'https://example.com/'],
    ['http://example.com/a b', 'http://example.com/a%20b'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['192.168.0.1/admin', 'http://192.168.0.1/admin'],
    ['my-lab.vercel.app?x=1', 'https://my-lab.vercel.app/?x=1'],
    ['intranet.corp/start', 'https://intranet.corp/start'],
    ['chrome://history', 'chrome://history'],
    ['about:blank', 'chrome://newtab']
  ])('%s is an address', (text, expected) => expect(url(text)).toBe(expected));

  it.each([
    'anthropic',
    'what is a gpu',
    'node.js',
    '3.14',
    '12*7.5',
    'alex@example.com',
    'site:runpod.io pricing',
    'how to use x.com',
    '999.1.1.1',
    'chrome://nonsense',
    'a..b.com',
    'c++'
  ])('%s is a search', (text) => expect(parseInput(text)).toEqual({ kind: 'search', query: text }));

  it('does nothing with an empty line', () => expect(parseInput('   ')).toBeNull());

  it('encodes searches the way Google does', () => {
    expect(destination('a&b c')).toBe('https://www.google.com/search?q=a%26b+c');
    expect(queryOf(destination('a&b c')!)).toBe('a&b c');
    expect(queryOf('https://example.com/search?q=x')).toBeNull();
  });
});

describe('how addresses are shown', () => {
  it('leaves out scheme, www and the lone slash', () => {
    expect(shownAddress('https://www.anthropic.com/')).toEqual({ host: 'anthropic.com', rest: '' });
    expect(shownAddress('https://a.com/caf%C3%A9?q=1#x')).toEqual({ host: 'a.com', rest: '/café?q=1#x' });
    expect(shownAddress('chrome://newtab')).toEqual({ host: '', rest: '' });
  });
  it('knows what is downloaded and how it is called', () => {
    expect(isDownload('https://a.com/data/train.csv?raw=1')).toBe(true);
    expect(isDownload('https://a.com/data')).toBe(false);
    expect(fileNameOf('https://a.com/x/report%20final.pdf')).toBe('report final.pdf');
    expect(fileNameOf('https://arxiv.org/pdf/2305.18290')).toBe('2305.18290.html');
    expect(fileNameOf('https://a.com/x/all.7z')).toBe('all.7z');
    expect(fileNameOf('https://a.com/x', 'A/B: test')).toBe('A B test.html');
  });
});
