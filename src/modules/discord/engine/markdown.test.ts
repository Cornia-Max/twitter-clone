import { describe, expect, it } from 'vitest';
import { isJumbo, linksIn, parseInline, parseMessage, plainText } from './markdown';

const text = (v: string) => ({ t: 'text', v });

describe('inline', () => {
  it('nests styles and leaves snake_case and maths alone', () => {
    expect(parseInline('**bold *and* __under__** ~~no~~')).toEqual([
      { t: 'b', c: [text('bold '), { t: 'i', c: [text('and')] }, text(' '), { t: 'u', c: [text('under')] }] },
      text(' '),
      { t: 's', c: [text('no')] }
    ]);
    expect(parseInline('max_new_tokens = 2 * 3 * 4')).toEqual([text('max_new_tokens = 2 * 3 * 4')]);
    expect(parseInline('_really_')).toEqual([{ t: 'i', c: [text('really')] }]);
    expect(parseInline('***both***')).toEqual([{ t: 'b', c: [{ t: 'i', c: [text('both')] }] }]);
  });

  it('does not style inside code or after a backslash', () => {
    expect(parseInline('`**x**` \\*y\\*')).toEqual([{ t: 'code', v: '**x**' }, text(' *y*')]);
    expect(parseInline('``a ` b``')).toEqual([{ t: 'code', v: 'a ` b' }]);
  });

  it('recognises mentions, emoji, timestamps and spoilers', () => {
    expect(parseInline('<@p_1> <@&r1> <#c1> <:blob:e9> <t:1700000000:R> @everyone ||x||')).toEqual([
      { t: 'user', id: 'p_1' },
      text(' '),
      { t: 'role', id: 'r1' },
      text(' '),
      { t: 'channel', id: 'c1' },
      text(' '),
      { t: 'emoji', name: 'blob', id: 'e9' },
      text(' '),
      { t: 'time', at: 1_700_000_000_000, style: 'R' },
      text(' '),
      { t: 'everyone', v: '@everyone' },
      text(' '),
      { t: 'spoiler', c: [text('x')] }
    ]);
  });

  it('keeps punctuation out of links, brackets in them, and only masks http links', () => {
    expect(parseInline('see https://a.co/x_(y), ok')).toEqual([
      text('see '),
      { t: 'link', url: 'https://a.co/x_(y)', c: [text('https://a.co/x_(y)')] },
      text(', ok')
    ]);
    expect(parseInline('[docs](https://a.co/b)')).toEqual([
      { t: 'link', url: 'https://a.co/b', c: [text('docs')] }
    ]);
    expect(parseInline('[x](javascript:alert(1))')).toEqual([text('[x](javascript:alert(1))')]);
  });
});

describe('blocks', () => {
  it('splits headings, quotes, lists and code', () => {
    expect(parseMessage('# Hi\n> one\n> two\n- a\n  - b\n- c\n-# small\n```py\nx = 1\n```\nend')).toEqual([
      { t: 'h', level: 1, c: [text('Hi')] },
      { t: 'quote', c: [{ t: 'p', c: [text('one'), { t: 'br' }, text('two')] }] },
      {
        t: 'list',
        ordered: false,
        start: 1,
        items: [
          [
            { t: 'p', c: [text('a')] },
            { t: 'list', ordered: false, start: 1, items: [[{ t: 'p', c: [text('b')] }]] }
          ],
          [{ t: 'p', c: [text('c')] }]
        ]
      },
      { t: 'sub', c: [text('small')] },
      { t: 'pre', lang: 'py', v: 'x = 1' },
      { t: 'p', c: [text('end')] }
    ]);
  });
  it('needs a space after # and quotes the rest with >>>', () => {
    expect(parseMessage('#general')).toEqual([{ t: 'p', c: [text('#general')] }]);
    expect(parseMessage('>>> a\nb')).toEqual([
      { t: 'quote', c: [{ t: 'p', c: [text('a'), { t: 'br' }, text('b')] }] }
    ]);
  });
  it('a one-line fence is code, not a language', () => {
    expect(parseMessage('```hello```')).toEqual([{ t: 'pre', lang: '', v: 'hello' }]);
  });
});

it('tells jumbo emoji from text', () => {
  expect(isJumbo('🔥')).toBe(true);
  expect(isJumbo('👨‍👩‍👧 <:blob:1>')).toBe(true);
  expect(isJumbo('🔥 nice')).toBe(false);
  expect(isJumbo('123')).toBe(false);
});

it('previews links outside code and angle brackets once', () => {
  expect(linksIn('https://a.co https://a.co. <https://b.co> `https://c.co`')).toEqual(['https://a.co']);
});

it('writes mentions out', () => {
  const names = { user: () => 'Mika', role: () => 'Team', channel: () => 'general' };
  expect(plainText('<@1> <@&2> <#3> <:x:4>', names)).toBe('@Mika @Team #general :x:');
});
