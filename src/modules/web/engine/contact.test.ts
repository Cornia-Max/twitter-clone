import { describe, expect, it } from 'vitest';
import { readFields } from './contact';
import { parseSetCookie } from './storage';
import { compilePattern, fillPattern, matchPattern } from './patterns';

describe('forms and cookies', () => {
  it('reads every way a form can be sent', () => {
    const expected = [
      ['name', 'Ana B'],
      ['text', 'a\nb']
    ];
    const type = (value: string): Record<string, string> => ({ 'Content-Type': value });
    expect(
      readFields({ body: 'name=Ana+B&text=a%0Ab', headers: type('application/x-www-form-urlencoded') })
    ).toEqual(expected);
    expect(
      readFields({ body: JSON.stringify(Object.fromEntries(expected)), headers: type('application/json') })
    ).toEqual(expected);
    const multipart =
      '--XX\r\nContent-Disposition: form-data; name="name"\r\n\r\nAna B\r\n--XX\r\nContent-Disposition: form-data; name="text"\r\n\r\na\nb\r\n--XX--\r\n';
    expect(readFields({ body: multipart, headers: type('multipart/form-data; boundary=XX') })).toEqual(
      expected
    );
  });

  it('parses cookies', () => {
    expect(parseSetCookie('sid=a=b; Path=/app; HttpOnly; Max-Age=60')).toMatchObject({
      name: 'sid',
      value: 'a=b',
      path: '/app',
      httpOnly: true,
      gone: false
    });
    expect(parseSetCookie('sid=; Max-Age=0')?.gone).toBe(true);
    expect(parseSetCookie('nonsense')).toBeNull();
  });

  it('matches route patterns', () => {
    const pattern = compilePattern('/blog/:year(\\d+)/:rest*');
    expect(matchPattern(pattern, '/blog/2026/a/b')).toEqual({ year: '2026', rest: 'a/b' });
    expect(matchPattern(pattern, '/blog/x/a')).toBeNull();
    expect(fillPattern('/b/:year/:rest*', { year: '2026', rest: 'a/b' })).toBe('/b/2026/a/b');
  });
});
