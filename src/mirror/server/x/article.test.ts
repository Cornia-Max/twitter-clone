// @vitest-environment node
import { expect, it } from 'vitest';
import { articleFromFx } from './article';

const block = (type: string, text: string, more: object = {}): object => ({ type, text, ...more });

it('turns the blocks of an article into Markdown', () => {
  const article = articleFromFx({
    title: 'On work &amp; time',
    preview_text: 'It begins',
    cover_media: { media_info: { original_img_url: 'https://pbs.twimg.com/media/cover.jpg' } },
    media_entities: [
      { media_id: '9', media_info: { original_img_url: 'https://pbs.twimg.com/media/nine.jpg' } }
    ],
    content: {
      entityMap: [
        { key: '0', value: { type: 'LINK', data: { url: 'https://example.com/a' } } },
        { key: '1', value: { type: 'MEDIA', data: { caption: 'A desk', mediaItems: [{ mediaId: '9' }] } } },
        { key: '2', value: { type: 'DIVIDER' } }
      ],
      blocks: [
        block('header-two', 'Why'),
        block('unstyled', 'It is very *odd* here', {
          inlineStyleRanges: [{ offset: 6, length: 5, style: 'Bold' }],
          entityRanges: [{ offset: 17, length: 4, key: 0 }]
        }),
        block('atomic', ' ', { entityRanges: [{ offset: 0, length: 1, key: 1 }] }),
        block('atomic', ' ', { entityRanges: [{ offset: 0, length: 1, key: 2 }] }),
        block('unordered-list-item', 'one')
      ]
    }
  });
  expect(article).toEqual({
    title: 'On work & time',
    preview: 'It begins',
    coverUrl: 'https://pbs.twimg.com/media/cover.jpg',
    body: [
      '## Why',
      'It is **very** \\*odd\\* [here](https://example.com/a)',
      '![A desk](https://pbs.twimg.com/media/nine.jpg)',
      '---',
      '- one'
    ].join('\n\n')
  });
});

it('has no text to offer when a timeline only brings how it begins', () => {
  expect(articleFromFx({ title: 'T', preview_text: 'P', cover_media: null })?.body).toBeUndefined();
  expect(articleFromFx(null)).toBeUndefined();
});
