import { expect, it } from 'vitest';
import { channelFrom, playFrom, shortsFrom } from './listings';

it('reads the numbers of an app out of its store page', () => {
  const app: unknown[] = [];
  app[0] = ['Acme'];
  app[13] = ['500,000,000+', 500000000, 712980350, '500M+'];
  app[51] = [
    ['4.3', 4.27],
    [null, ['5', 5], ['1', 1], ['2', 2], ['3', 3], ['50', 50]],
    ['61', 61],
    ['7', 7]
  ];
  app[68] = ['Acme Inc.'];
  const html = `<script>AF_initDataCallback({key: 'ds:4', hash: '1', data:[], sideChannel: {}});</script><script>AF_initDataCallback({key: 'ds:5', hash: '2', data:${JSON.stringify([null, [null, null, app]])}, sideChannel: {}});</script>`;
  expect(playFrom(html, 'dev.acme')).toEqual({
    id: 'dev.acme',
    title: 'Acme',
    developer: 'Acme Inc.',
    downloads: '500M+',
    rating: 4.27,
    ratings: 61,
    stars: [50, 3, 2, 1, 5]
  });
  expect(playFrom('<html>', 'dev.acme')).toBeNull();
});

it('reads what a store page shows and says, and takes pictures from Google alone', () => {
  const app: unknown[] = [];
  app[0] = ['Acme'];
  app[9] = ['Teen'];
  app[72] = [[null, 'Fast &amp; <b>small</b><br>It&#39;s free']];
  app[78] = [
    [
      [null, null, null, [null, null, 'https://play-lh.googleusercontent.com/a']],
      [null, null, null, [null, null, 'https://example.com/b.png']]
    ]
  ];
  app[145] = [[null, [1_700_000_000]]];
  const html = `AF_initDataCallback({key: 'ds:5', hash: '2', data:${JSON.stringify([null, [null, null, app]])}, sideChannel: {}});`;
  expect(playFrom(html, 'dev.acme')).toMatchObject({
    contentRating: 'Teen',
    description: "Fast & small\nIt's free",
    screenshots: ['https://play-lh.googleusercontent.com/a'],
    updatedAt: 1_700_000_000_000
  });
});

it('reads a channel with its newest videos', () => {
  const now = Date.UTC(2026, 11, 22);
  const card = (id: string, ...parts: object[]): object => ({
    lockupViewModel: {
      contentId: id,
      metadata: {
        lockupMetadataViewModel: {
          title: { content: `Film ${id}` },
          metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: parts }] } }
        }
      }
    }
  });
  const data = {
    list: [
      card(
        'aaaaaaaaaaa',
        { text: { content: '133K' }, accessibilityLabel: '133 thousand views' },
        { text: { content: '2 days ago' } }
      ),
      card('PLplaylist', { text: { content: '4 videos' } })
    ],
    label: '4.57 million subscribers, 445 videos'
  };
  const html = `<meta property="og:title" content="Acme"><script>var ytInitialData = ${JSON.stringify(data)};</script>`;
  expect(channelFrom(html, now)).toMatchObject({
    name: 'Acme',
    subscribers: '4.57M',
    videos: '445',
    latest: [{ id: 'aaaaaaaaaaa', title: 'Film aaaaaaaaaaa', views: '133K', publishedAt: now - 2 * 864e5 }]
  });
});

it('reads the Shorts of a channel, and the length printed on the picture of a video', () => {
  const page = (list: unknown[]): string =>
    `<script>var ytInitialData = ${JSON.stringify({ list })};</script>`;
  const one = (id: string, accessibilityText: string): unknown => ({
    shortsLockupViewModel: { entityId: `shorts-shelf-item-${id}`, accessibilityText }
  });
  expect(
    shortsFrom(
      page([
        one('k5Z7sFwFF7Q', 'Up, up, and away!, 109 thousand views - play Short'),
        one('aaaaaaaaaaa', 'Quiet, 812 views - play Short'),
        one('bbbbbbbbbbb', 'Something else')
      ])
    )
  ).toEqual([
    { id: 'k5Z7sFwFF7Q', title: 'Up, up, and away!', views: '109K' },
    { id: 'aaaaaaaaaaa', title: 'Quiet', views: '812' }
  ]);
  const film = {
    lockupViewModel: {
      contentId: 'aaaaaaaaaaa',
      contentImage: { overlays: [{ thumbnailBadgeViewModel: { text: '1:02:25' } }] },
      metadata: { lockupMetadataViewModel: { title: { content: 'Film' } } }
    }
  };
  expect(channelFrom(`<meta property="og:title" content="Acme">${page([film])}`)?.latest).toMatchObject([
    { seconds: 3745 }
  ]);
});
