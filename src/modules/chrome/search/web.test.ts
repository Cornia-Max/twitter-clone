import { describe, expect, it } from 'vitest';
import { missed, readLines } from './deeper';
import { kindOfPlace, localSearch } from './local';
import type { GeoPlace } from '@/contracts/common';

const place = (patch: Partial<GeoPlace>): GeoPlace => patch as GeoPlace;
const kingston = place({ city: 'Kingston', region: 'Kingston', country: 'Jamaica', countryCode: 'JM' });

describe('searches for something around here', () => {
  it('name the town for the web and only the thing for the map', () => {
    expect(localSearch('pizza near me', kingston)).toEqual({ what: 'pizza', web: 'pizza Kingston Jamaica' });
    expect(localSearch('best jerk chicken in Kingston', kingston)).toEqual({
      what: 'best jerk chicken',
      web: 'best jerk chicken in Kingston Jamaica'
    });
    expect(localSearch('pharmacy Kingston, Jamaica', kingston)?.web).toBe('pharmacy Kingston, Jamaica');
    const austin = place({ city: 'Austin', region: 'Texas', country: 'United States', countryCode: 'US' });
    expect(localSearch('nearby gym', austin)?.web).toBe('gym Austin Texas');
  });
  it('are told from everything else', () => {
    expect(localSearch('usain bolt', kingston)).toBeNull();
    expect(localSearch('Kingston', kingston)).toBeNull();
    expect(localSearch('how do i open a company account in kingston', kingston)).toBeNull();
    expect(localSearch('pizza near me', undefined)).toBeNull();
  });
  it('lose the wishes a map cannot answer', () => {
    expect(kindOfPlace('the best pizza open now')).toBe('pizza');
    expect(kindOfPlace('best')).toBe('best');
  });
});

describe('a search of the web by Claude', () => {
  const page = (title: string, url: string) => ({
    title,
    url,
    snippet: '',
    site: new URL(url).hostname
  });
  it('is only for long questions the free search did not understand', () => {
    const question = 'how to register a business in jamaica';
    const junk = ['one', 'two', 'three'].map((n) => page(`How to say ${n}`, `https://${n}.example/`));
    expect(missed(question, junk)).toBe(true);
    expect(
      missed(
        question,
        ['a', 'b', 'c'].map((n) => page('How to register a business in Jamaica', `https://${n}.example/`))
      )
    ).toBe(false);
    expect(missed('usain bolt', [])).toBe(false);
  });
  it('keeps the lines whose page was really found, each once', () => {
    const sources = [
      { title: 'Companies Office of Jamaica', url: 'https://www.orcjamaica.com/' },
      { title: 'Business Registration', url: 'https://dobusinessjamaica.com/start' }
    ];
    const text = `Here is what I found:
<https://www.orcjamaica.com/> | Register a company or a business name, forms and fees.
https://made-up.example/ | Nobody found this one.
https://www.orcjamaica.com/ | The same again.
https://dobusinessjamaica.com/start | Steps and costs.`;
    expect(readLines(text, sources)).toEqual([
      {
        url: 'https://www.orcjamaica.com/',
        title: 'Companies Office of Jamaica',
        snippet: 'Register a company or a business name, forms and fees.',
        site: 'orcjamaica.com'
      },
      {
        url: 'https://dobusinessjamaica.com/start',
        title: 'Business Registration',
        snippet: 'Steps and costs.',
        site: 'dobusinessjamaica.com'
      }
    ]);
  });
});
