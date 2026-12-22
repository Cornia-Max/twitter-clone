import { describe, expect, it } from 'vitest';
import { findUrls } from './links';

const urls = (text: string): string[] => findUrls(text).map((found) => found.url);

describe('findUrls', () => {
  it('leaves the punctuation of the sentence outside', () => {
    expect(urls('see https://termux.dev/docs, or (http://a.b/c). Done.')).toEqual([
      'https://termux.dev/docs',
      'http://a.b/c'
    ]);
  });
  it('keeps brackets that belong to the address', () => {
    expect(urls('https://en.wikipedia.org/wiki/Bash_(Unix_shell) is long')).toEqual([
      'https://en.wikipedia.org/wiki/Bash_(Unix_shell)'
    ]);
  });
  it('ignores a scheme without a host', () => {
    expect(urls('https:// and https://. nothing')).toEqual([]);
  });
});
