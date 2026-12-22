// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  codeFromSymbol,
  distanceKm,
  hazardsFromForecast,
  hazardsFromNhc,
  hazardsFromNws,
  hazardsFromUsgs,
  placesFromOpenMeteo,
  weatherFromMetNo,
  weatherFromOpenMeteo
} from './earth';
import { imagesFromCommons } from '../commons';
import { mergeNews, parseBingNews, parseBingWeb, parseFeed, parseGoogleNews, parseTrends } from './feeds';
import { hubListUrl, repoFromHub, trimCell, untar } from './hub';
import {
  domainFromRdap,
  gpusFromRunpod,
  modelsFromOpenRouter,
  rdapBase,
  registrable,
  storiesFromAlgolia,
  summaryFromWikipedia
} from './knowledge';
import { hostOf } from './text';
import { coverage, rank } from './relevance';
import { refocus } from './websearch';
import {
  bestVariant,
  cleanText,
  fillParts,
  mergeProfiles,
  missingParts,
  postFromFx,
  postFromVx,
  profileFromFx,
  profileFromSyndication,
  profileFromVx
} from './x/embed';
import { postsFromApi, profileFromApi } from './x/official';
import type { NewsItem } from '@/contracts/mirror';

const read = (name: string): string =>
  readFileSync(path.join(import.meta.dirname, '__fixtures__', name), 'utf8');
const json = (name: string) => JSON.parse(read(name));

describe('X embeds', () => {
  const x = json('x-anthropic.json');
  const page = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(x.syndication)}</script>`;
  const vx = profileFromVx(x.vx)!;
  const fx = profileFromFx(x.fx.user)!;
  const syndication = profileFromSyndication(page)!;

  it('reads a profile from each source', () => {
    expect(vx).toMatchObject({ handle: 'AnthropicAI', name: 'Anthropic', via: 'embed', following: 2 });
    expect(vx.latest).toHaveLength(3);
    expect(vx.latest[0]).toMatchObject({ id: '2135163826941436372', replyToHandle: 'AnthropicAI' });
    expect(vx.avatarUrl).toMatch(/_400x400\.jpg$/);
    expect(fx).toMatchObject({ handle: 'AnthropicAI', verified: 'gold', followers: 2151502 });
    expect(fx.bannerUrl).toMatch(/^https:\/\/pbs\.twimg\.com\/profile_banners\//);
    expect(syndication.latest).toHaveLength(2);
  });

  it('reads link cards', () => {
    const { card } = syndication.latest.find((post) => post.card)!;
    expect(card).toMatchObject({ domain: 'anthropic.com', title: 'How AI is changing AI research' });
    expect(card?.url).toBe('https://www.anthropic.com/research/ai-changing-ai-research');
    expect(card?.imageUrl).toMatch(/^https:\/\/pbs\.twimg\.com\/card_img\//);
  });

  it('merges what the sources know, newest first', () => {
    const merged = mergeProfiles({ vx, fx, syndication })!;
    expect(merged).toMatchObject({ verified: 'gold', bannerUrl: fx.bannerUrl });
    expect(merged.latest[0].id).toBe('2135163826941436372');
    expect(merged.latest[0].card?.title).toBe('How AI is changing AI research');
    expect(new Set(merged.latest.map((post) => post.id)).size).toBe(merged.latest.length);
    expect(merged.latest.map((post) => post.createdAt)).toEqual(
      merged.latest.map((post) => post.createdAt).sort((a, b) => b - a)
    );
    expect(mergeProfiles({ vx })?.latest).toHaveLength(3);
    expect(mergeProfiles({})).toBeNull();
    expect(profileFromSyndication('<html>rate limited</html>')).toBeNull();
  });

  it('cleans post text the way X shows it', () => {
    expect(cleanText('Look &amp; see https://t.co/abc123', true)).toBe('Look & see');
    expect(cleanText('Look https://t.co/abc123', false)).toBe('Look https://t.co/abc123');
    expect(cleanText('@a @b_c yes', false, true)).toBe('yes');
    expect(cleanText('@a', false, true)).toBe('@a');
  });

  it('knows reposts, quotes and polls and asks only for the missing parts', () => {
    const repost = postFromVx({
      tweetID: '1',
      user_screen_name: 'a',
      retweetURL: 'https://twitter.com/i/status/9'
    })!;
    const quote = postFromVx({
      tweetID: '2',
      user_screen_name: 'a',
      qrtURL: 'https://twitter.com/b/status/8'
    })!;
    expect(repost).toMatchObject({ repostOfId: '9', quoteUrl: undefined });
    expect(missingParts([repost, quote])).toEqual(['9', '8']);
    const part = postFromVx({ tweetID: '9', user_screen_name: 'b', text: 'hello' })!;
    expect(fillParts([repost], new Map([['9', part]]))[0].repostOf?.text).toBe('hello');
    const poll = postFromFx({
      id: '3',
      author: { screen_name: 'a', verification: { verified: true, type: 'individual' } },
      poll: { choices: [{ label: 'Yes', count: 3 }], ends_at: '2026-01-02T00:00:00Z' },
      quote: { id: '4', author: { screen_name: 'b' }, quote: { id: '5', author: { screen_name: 'c' } } }
    })!;
    expect(poll.verified).toBe('blue');
    expect(poll.poll?.options).toEqual([{ label: 'Yes', votes: 3 }]);
    expect(poll.quote?.quote).toBeUndefined();
    expect(postFromFx({ id: '3', type: 'tombstone' })).toBeNull();
  });

  it('picks a video a phone can stream', () => {
    const variant = (bitrate: number) => ({
      content_type: 'video/mp4',
      bitrate,
      url: `https://v/${bitrate}`
    });
    expect(bestVariant([variant(10_000_000), variant(2_176_000), variant(256_000)])).toBe(
      'https://v/2176000'
    );
    expect(bestVariant([variant(9_000_000)])).toBe('https://v/9000000');
    expect(bestVariant([{ content_type: 'application/x-mpegURL', url: 'https://v/x.m3u8' }])).toBeUndefined();
  });
});

describe('X API v2', () => {
  const author = {
    id: '7',
    username: 'dev',
    name: 'Dev',
    verified_type: 'business',
    profile_image_url: 'https://pbs.twimg.com/a_normal.png',
    public_metrics: { followers_count: 10, following_count: 2, tweet_count: 3 }
  };

  it('joins posts with their authors, media and references', () => {
    const [post] = postsFromApi({
      data: [
        {
          id: '100',
          text: 'cut…',
          author_id: '7',
          created_at: '2026-05-01T00:00:00Z',
          note_tweet: { text: 'the whole long post https://t.co/q' },
          public_metrics: { like_count: 5, impression_count: 99 },
          attachments: { media_keys: ['m1'] },
          referenced_tweets: [{ type: 'quoted', id: '50' }]
        }
      ],
      includes: {
        users: [author, { id: '8', username: 'other', name: 'Other' }],
        tweets: [{ id: '50', text: 'quoted', author_id: '8' }],
        media: [{ media_key: 'm1', type: 'photo', url: 'https://pbs.twimg.com/m.jpg', alt_text: 'A cat' }]
      }
    });
    expect(post).toMatchObject({
      handle: 'dev',
      verified: 'gold',
      text: 'the whole long post',
      likes: 5,
      views: 99,
      quoteUrl: 'https://x.com/other/status/50'
    });
    expect(post.media).toMatchObject([{ kind: 'image', url: 'https://pbs.twimg.com/m.jpg', alt: 'A cat' }]);
    expect(post.quote).toMatchObject({ handle: 'other', text: 'quoted' });
    expect(postsFromApi({})).toEqual([]);
  });

  it('reads the profile', () =>
    expect(profileFromApi(author, [])).toMatchObject({
      via: 'x-api',
      verified: 'gold',
      followers: 10,
      avatarUrl: 'https://pbs.twimg.com/a_400x400.png'
    }));
});

describe('feeds', () => {
  it('reads RSS, Google News, Bing News, Bing web and trends', () => {
    const techcrunch = parseFeed(read('techcrunch.xml'), 'TechCrunch');
    expect(techcrunch).toHaveLength(2);
    expect(techcrunch[0]).toMatchObject({ source: 'TechCrunch', sourceDomain: 'techcrunch.com' });
    expect(techcrunch[0].publishedAt).toBeGreaterThan(Date.UTC(2026, 0, 1));
    expect(parseFeed(read('aljazeera.xml'), 'Al Jazeera')).toHaveLength(2);

    const google = parseGoogleNews(read('google-news.xml'));
    expect(google).toHaveLength(3);
    for (const item of google) {
      expect(item.title.endsWith(` - ${item.source}`)).toBe(false);
      expect(item.sourceDomain).toMatch(/\./);
    }

    const bing = parseBingNews(read('bing-news.xml'));
    expect(bing).toHaveLength(2);
    for (const item of bing) {
      expect(item.url).not.toContain('bing.com');
      expect(item.source).toBeTruthy();
    }

    const web = parseBingWeb(read('bing-web.xml'));
    expect(web).toHaveLength(3);
    expect(web[0].site).toBe(new URL(web[0].url).hostname.replace(/^www\./, ''));

    const trends = parseTrends(read('trends.xml'));
    expect(trends).toHaveLength(2);
    expect(trends[0].traffic).toBeGreaterThan(0);
    expect(trends[0].news[0].url).toMatch(/^https:/);
  });

  it('reads Atom and survives garbage', () => {
    const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">A &amp;amp; B</title>
      <link rel="self" href="https://a.example/self"/><link rel="alternate" href="https://a.example/post?utm_source=x"/>
      <updated>2026-02-03T04:05:06Z</updated></entry></feed>`;
    expect(parseFeed(atom, 'A')).toMatchObject([
      { title: 'A & B', url: 'https://a.example/post', publishedAt: Date.UTC(2026, 1, 3, 4, 5, 6) }
    ]);
    expect(parseFeed('<html><body>Service unavailable</body></html>', 'A')).toEqual([]);
    expect(parseFeed('', 'A')).toEqual([]);
  });

  const now = Date.UTC(2026, 5, 1, 12);
  const story = (id: string, title: string, more: Partial<NewsItem> = {}): NewsItem => ({
    id,
    title,
    url: `https://${id}.example/${id}`,
    source: id,
    publishedAt: now - 3_600_000,
    ...more
  });

  it('keeps one entry per story: the readable one, with the others’ picture', () => {
    const merged = mergeNews(
      [
        [story('g', 'Senate passes chip export bill', { url: 'https://news.google.com/rss/articles/1' })],
        [story('p', 'Senate passes the chip export bill')],
        [story('b', 'Chip export bill: Senate passes', { imageUrl: 'https://i.example/1.jpg', snippet: 's' })]
      ],
      10,
      now
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ url: 'https://b.example/b', imageUrl: 'https://i.example/1.jpg' });
  });

  it('prefers useful entries when there are too many, and shows them newest first', () => {
    const redirects = Array.from({ length: 5 }, (_, i) =>
      story(`g${i}`, `Unrelated headline number${i} about topic${i} somewhere${i}`, {
        url: `https://news.google.com/rss/articles/${i}`,
        publishedAt: now - 60_000
      })
    );
    const direct = story('d', 'Rocket lands on a barge', { imageUrl: 'https://i.example/r.jpg' });
    const future = story('f', 'From tomorrow', { publishedAt: now + 86_400_000 });
    const merged = mergeNews([redirects, [direct, future]], 3, now);
    expect(merged.map((item) => item.id)).toContain('d');
    expect(merged.map((item) => item.id)).not.toContain('f');
    expect(merged.at(-1)?.id).toBe('d');
  });
});

describe('web search', () => {
  const result = (title: string, url: string) => ({ title, url, snippet: '', site: hostOf(url) });

  it('measures how much of the question a result covers', () => {
    const lora = result('How to fine-tune Llama with LoRA', 'https://a.example/');
    expect(coverage('fine tuning llama with lora', lora)).toBe(1);
    expect(coverage('fine tuning llama with lora', result('Fine dining', 'https://b.example/'))).toBeLessThan(
      0.5
    );
  });

  it('ranks by relevance, once per address and at most three per site', () => {
    const many = Array.from({ length: 6 }, (_, i) => result('cheap gpu rental', `https://a.example/${i}`));
    const ranked = rank('cheap gpu rental', [
      { weight: 1, results: [result('Bird baths', 'https://junk.example/'), ...many] },
      { weight: 1, results: [result('cheap gpu rental', 'http://www.a.example/0/')] }
    ]);
    expect(ranked).toHaveLength(3);
    expect(ranked.some((r) => r.url.includes('junk'))).toBe(false);
  });

  it('puts the telling words first', () =>
    expect(refocus('how to register an LLC in Delaware')).toBe('Delaware LLC register'));
});

describe('Hugging Face and GitHub', () => {
  it('reads a model', () =>
    expect(repoFromHub(json('hub-model.json')[0])).toMatchObject({
      id: 'mistralai/NemoChonk-Nano-95B-A7B-Preview',
      author: 'mistralai',
      gated: false,
      likes: 2262
    }));

  it('builds list requests from known parameters only', () => {
    const url = new URL(
      hubListUrl('models', { sort: 'likes', filter: 'a,license:mit', limit: '9999', evil: '1' })
    );
    expect(url.origin + url.pathname).toBe('https://huggingface.co/api/models');
    expect(url.searchParams.getAll('filter')).toEqual(['a', 'license:mit']);
    expect(url.searchParams.get('sort')).toBe('likes');
    expect(url.searchParams.get('limit')).toBe('200');
    expect(url.searchParams.has('evil')).toBe(false);
  });

  it('shortens huge cells', () => {
    expect(String(trimCell('x'.repeat(100_000))).length).toBeLessThan(25_000);
    expect(trimCell({ a: 1 })).toEqual({ a: 1 });
  });

  it('unpacks text files and refuses to leave the folder', () => {
    const entry = (name: string, content: string, type = '0', size = content.length.toString(8)) => {
      const block = Buffer.alloc(512 + Math.ceil(content.length / 512) * 512);
      block.write(name, 0);
      block.write(size.padStart(11, '0'), 124);
      block.write(type, 156);
      block.write('ustar', 257);
      block.write(content, 512);
      return block;
    };
    const archive = Buffer.concat([
      entry('repo-main/', '', '5'),
      entry('repo-main/README.md', '# Hello'),
      entry('repo-main/../../etc/passwd.txt', 'no'),
      entry('repo-main/logo.png', 'binary'),
      entry('pax', '40 path=repo-main/deep/folder/train.py\n', 'x'),
      entry('repo-main/short', 'print(1)'),
      Buffer.alloc(1024)
    ]);
    expect(untar(archive, 100)).toEqual([
      { path: 'README.md', content: '# Hello' },
      { path: 'deep/folder/train.py', content: 'print(1)' }
    ]);
    expect(untar(archive, 1)).toHaveLength(1);
    expect(untar(entry('repo/a.md', '', '0', '-7777'), 10)).toEqual([{ path: 'a.md', content: '' }]);
  });
});

describe('knowledge', () => {
  it('reads model prices per million tokens and skips aliases and variants', () => {
    const models = modelsFromOpenRouter(json('openrouter.json'));
    expect(models.map((model) => model.id).sort()).toEqual([
      'openai/gpt-6.2-cyber',
      'prime-intellect/intellect-4'
    ]);
    expect(models.find((model) => model.id === 'openai/gpt-6.2-cyber')).toMatchObject({
      vendor: 'OpenAI',
      name: 'GPT-6.2 Cyber',
      inputPerMUsd: 40,
      outputPerMUsd: 200,
      contextLength: 1_050_000,
      openWeights: false
    });
  });

  it('reads GPU prices', () =>
    expect(gpusFromRunpod(json('runpod.json'))).toMatchObject([
      { name: 'RTX 4090', vramGb: 24, secureUsd: 0.89, communityUsd: 0.34 },
      { name: 'H100 PCIe', vramGb: 80, secureUsd: 2.89, communityUsd: 1.99 }
    ]));

  it('reads Hacker News', () => {
    const stories = storiesFromAlgolia(json('hn.json'));
    expect(stories).toHaveLength(2);
    expect(stories[0]).toMatchObject({ title: '"I can\'t give you that tokenizer"' });
  });

  it('reads registrations', () => {
    const domain = domainFromRdap('anthropic.com', json('rdap.json'));
    expect(domain).toMatchObject({ registered: true, registrar: 'MarkMonitor Inc.' });
    expect(domain.createdAt).toBeGreaterThan(0);
    const bootstrap = {
      services: [
        [
          ['com', 'net'],
          ['http://r.example/', 'https://r.example/']
        ]
      ]
    } as {
      services: [string[], string[]][];
    };
    expect(rdapBase(bootstrap, 'a.com')).toBe('https://r.example/');
    expect(rdapBase(bootstrap, 'a.zz')).toBeUndefined();
  });

  it('knows what a domain name looks like', () => {
    expect(registrable('https://www.Example.com/path')).toBe('example.com');
    expect(registrable('my-startup.ai')).toBe('my-startup.ai');
    for (const bad of ['', 'localhost', '-a.com', 'a b.com', '127.0.0.1'])
      expect(registrable(bad)).toBeNull();
  });

  it('credits pictures and skips formats browsers cannot show', () => {
    const info = {
      url: 'https://upload.wikimedia.org/a.jpg',
      thumburl: 'https://upload.wikimedia.org/a-640.jpg',
      descriptionurl: 'https://commons.wikimedia.org/wiki/File:A.jpg',
      mime: 'image/jpeg',
      width: 4000,
      height: 3000,
      extmetadata: { Artist: { value: '<a href="x">Ann</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } }
    };
    const images = imagesFromCommons({
      query: {
        pages: [
          { title: 'File:B.tif', index: 1, imageinfo: [{ ...info, mime: 'image/tiff' }] },
          { title: 'File:A_lake.jpg', index: 2, imageinfo: [info] }
        ]
      }
    });
    expect(images).toMatchObject([{ title: 'A lake', credit: 'Ann, CC BY-SA 4.0, via Wikimedia Commons' }]);
  });

  it('has no summary for disambiguation pages', () => {
    expect(
      summaryFromWikipedia({ title: 'Lora', extract: 'may refer to', type: 'disambiguation' })
    ).toBeNull();
    expect(summaryFromWikipedia({ title: 'LoRa', extract: 'A radio technique.' })).toMatchObject({
      extract: 'A radio technique.'
    });
  });
});

describe('earth', () => {
  it('reads Open-Meteo', () => {
    const now = Date.UTC(2026, 0, 1, 12);
    const hours = Array.from({ length: 72 }, (_, i) => now / 1000 - 6 * 3600 + i * 3600);
    const weather = weatherFromOpenMeteo(
      {
        timezone: 'UTC',
        current: { temperature_2m: 4.2, weather_code: 61, is_day: 1, wind_speed_10m: 12 },
        hourly: { time: hours, temperature_2m: hours.map((_, i) => i), weather_code: hours.map(() => 3) },
        daily: { time: [now / 1000 - 43200], temperature_2m_max: [6], temperature_2m_min: [-1] }
      } as Parameters<typeof weatherFromOpenMeteo>[0],
      now
    )!;
    expect(weather).toMatchObject({ tempC: 4.2, code: 61, isDay: true, windKph: 12 });
    expect(weather.hourly[0].at).toBeGreaterThan(now - 3_600_000);
    expect(weather.daily[0]).toMatchObject({ minC: -1, maxC: 6 });
    expect(weatherFromOpenMeteo({})).toBeNull();
  });

  it('reads MET Norway as a fallback', () => {
    const weather = weatherFromMetNo(json('met-no.json'), -74)!;
    expect(weather.hourly.length).toBe(30);
    expect(weather.daily.length).toBeGreaterThanOrEqual(1);
    expect(weather.daily[0].minC).toBeLessThanOrEqual(weather.daily[0].maxC);
    expect(codeFromSymbol('clearsky_day')).toBe(0);
    expect(codeFromSymbol('heavyrainandthunder')).toBe(95);
  });

  it('reads US alerts without tests and cancellations', () => {
    const alert = { id: 'a', event: 'Tornado Warning', severity: 'Extreme', headline: 'Take cover' };
    expect(
      hazardsFromNws({
        features: [
          { properties: alert },
          { properties: { ...alert, id: 'b', status: 'Test' } },
          { properties: { ...alert, id: 'c', messageType: 'Cancel' } }
        ]
      })
    ).toMatchObject([{ id: 'a', kind: 'alert', title: 'Tornado Warning', severity: 'extreme' }]);
  });

  it('judges storms by strength and distance', () => {
    const storm = {
      id: 'al09',
      name: 'Ida',
      classification: 'HU',
      intensity: '120',
      latitudeNumeric: 26,
      longitudeNumeric: -80
    };
    const near = hazardsFromNhc({ activeStorms: [storm] }, 25.8, -80.2);
    expect(near).toMatchObject([{ title: 'Hurricane Ida, category 4', severity: 'extreme' }]);
    expect(hazardsFromNhc({ activeStorms: [storm] }, 47, 8)).toEqual([]);
  });

  it('reads quakes and measures distances', () => {
    expect(hazardsFromUsgs(json('usgs.json'), 35.68, 139.69)).toMatchObject([
      { kind: 'quake', title: 'Magnitude 5.1 earthquake', severity: 'minor' }
    ]);
    expect(Math.round(distanceKm(52.52, 13.405, 48.8566, 2.3522))).toBeCloseTo(878, -1);
  });

  it('derives warnings from an extreme forecast only', () => {
    const now = Date.UTC(2026, 6, 1);
    const day = (gusts: number, max: number) =>
      hazardsFromForecast(
        { daily: { time: [now / 1000], wind_gusts_10m_max: [gusts], temperature_2m_max: [max] } } as never,
        now
      );
    expect(day(40, 25)).toEqual([]);
    expect(day(110, 42).map((h) => [h.title, h.severity])).toEqual([
      ['Strong wind', 'severe'],
      ['Extreme heat', 'severe']
    ]);
  });

  it('reads places', () =>
    expect(
      placesFromOpenMeteo({
        results: [
          {
            name: 'Miami',
            country_code: 'US',
            latitude: 25.77,
            longitude: -80.19,
            timezone: 'America/New_York'
          },
          { name: 'Nowhere' }
        ]
      } as never)
    ).toMatchObject([{ city: 'Miami', timezone: 'America/New_York' }]));
});
