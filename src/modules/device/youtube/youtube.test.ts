import { describe, expect, it } from 'vitest';
import {
  alsoFits,
  channelMeant,
  clockText,
  interleave,
  pickVideos,
  topicsOf,
  videoIdOf,
  viewsIn,
  youtube
} from './videos';
import type { Video } from './videos';

const video = (id: string): Video => ({ id, title: id, channel: 'c', channelPath: '/@c', text: '' });

describe('youtube', () => {
  it('finds the video behind every kind of link', () => {
    const id = 'dQw4w9WgXcQ';
    for (const link of [
      `https://www.youtube.com/watch?v=${id}&t=10`,
      `https://youtu.be/${id}?si=x`,
      `https://m.youtube.com/shorts/${id}`,
      `https://www.youtube.com/embed/${id}`,
      `/watch?v=${id}`
    ])
      expect(videoIdOf(link)).toBe(id);
    for (const link of [
      'https://www.youtube.com/@google',
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=short',
      'https://music.youtube.com/watch?v=dQw4w9WgXcQ'
    ])
      expect(videoIdOf(link)).toBeNull();
  });
  it('keeps what fits the question, once', () => {
    const hit = (url: string, title: string, snippet = ''): Parameters<typeof pickVideos>[0][number] => ({
      url,
      title,
      snippet,
      site: 'youtube.com'
    });
    const picked = pickVideos(
      [
        hit('https://www.youtube.com/watch?v=aaaaaaaaaaa', 'Cooking pasta - YouTube'),
        hit(
          'https://www.youtube.com/watch?v=bbbbbbbbbbb',
          'Train a small GPT from scratch - YouTube',
          '2.4M views'
        ),
        hit('https://youtu.be/bbbbbbbbbbb', 'Train a small GPT'),
        hit('https://www.youtube.com/@x', 'Train GPT')
      ],
      'train gpt from scratch'
    );
    expect(picked).toEqual([
      { id: 'bbbbbbbbbbb', title: 'Train a small GPT from scratch', text: '2.4M views' }
    ]);
    expect(viewsIn(picked[0].text)).toBe('2.4M');
    expect(viewsIn('great views of the sea')).toBeUndefined();
  });
  it('puts the channel somebody means above the videos, never one that only took the name', () => {
    const film = (id: string, title: string, path: string): Video => ({
      ...video(id),
      title,
      channelPath: path
    });
    const mine = film('aaaaaaaaaaa', 'Grow with us', '/@raspberrypi');
    const other = film('bbbbbbbbbbb', 'Raspberry Pi projects', '/@maker');
    const off = film('ccccccccccc', 'My garden', '/@maker');
    const channel = (name: string, subscribers: string, latest: Video[]): object => ({
      name,
      subscribers,
      latest: latest.map(({ id }) => id),
      at: 0
    });
    const s = {
      ...youtube.get(),
      videos: { [mine.id]: mine, [other.id]: other, [off.id]: off },
      about: {
        '/@raspberrypi': channel('Raspberry Pi', '182K', [mine]),
        '/@maker': channel('Maker', '3K', [other, off]),
        '/@spheron': channel('spheron', '3', [])
      }
    } as ReturnType<typeof youtube.get>;
    expect(channelMeant(s, 'raspberry pi')).toBe('/@raspberrypi');
    expect(channelMeant(s, 'spheron')).toBeUndefined();
    const found = [film('ddddddddddd', 'Pi tour', '/@maker')];
    expect(alsoFits(s, 'raspberry pi', found).map(({ id }) => id)).toEqual([mine.id, other.id]);
  });
  it('builds the feed from what the player did', () => {
    const empty = youtube.get();
    expect(topicsOf(empty)).toEqual([]);
    expect(
      topicsOf({
        ...empty,
        searches: ['jazz', 'Jazz', 'gpu'],
        channels: [{ path: '/@n', name: 'Nerd', since: 1 }],
        videos: { a: { ...video('a'), channel: 'gpu' } },
        history: [{ id: 'a', at: 1 }]
      })
    ).toEqual(['jazz', 'gpu', 'Nerd']);
    expect(
      interleave(
        [
          [video('a'), video('b')],
          [video('c'), video('a'), video('d')]
        ],
        new Set(['d'])
      ).map(({ id }) => id)
    ).toEqual(['a', 'c', 'b']);
  });
  it('writes times like a player', () => {
    expect([clockText(5), clockText(65), clockText(3725)]).toEqual(['0:05', '1:05', '1:02:05']);
  });
});
