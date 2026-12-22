import { expect, it } from 'vitest';
import { blocksOf, flat, fromMarkdown, piecesOf } from './markup';

it('reads what Slack messages are made of', () => {
  expect(piecesOf('*bold* and _it_ a_b_c 2*3*4').map(({ type }) => type)).toEqual([
    'bold',
    'text',
    'italic',
    'text'
  ]);
  expect(piecesOf('see <https://a.b/c|the page>, https://x.y/z.')).toMatchObject([
    { text: 'see ' },
    { type: 'link', url: 'https://a.b/c', text: 'the page' },
    { text: ', ' },
    { type: 'link', url: 'https://x.y/z' },
    { text: '.' }
  ]);
  expect(piecesOf('10:30 is not :tada: code')).toMatchObject([
    { text: '10:30 is not ' },
    { type: 'emoji', name: 'tada' },
    {}
  ]);
});
it('knows an address without its beginning, and a mail address when it sees one', () => {
  expect(piecesOf("it's live: anthropic.com/news/a-word. Write to a@b.com or v5.6")).toMatchObject([
    {},
    { type: 'link', url: 'https://anthropic.com/news/a-word', text: 'anthropic.com/news/a-word' },
    { text: '. Write to a@b.com or v5.6' }
  ]);
});
it('keeps code as it is', () => {
  expect(blocksOf('look\n```\nconst a = *b*;\n```\nok').map(({ type }) => type)).toEqual([
    'line',
    'code',
    'line'
  ]);
  expect(blocksOf('> one\n> two\n• a\n• b').map(({ type }) => type)).toEqual(['quote', 'list']);
});
it('reads Markdown and gives plain lines', () => {
  expect(fromMarkdown('**hi** [here](https://a.b)')).toBe('*hi* <https://a.b|here>');
  expect(flat('*hi* `x` _there_', undefined)).toBe('hi x there');
});
