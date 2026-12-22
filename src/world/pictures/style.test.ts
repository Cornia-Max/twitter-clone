import { describe, expect, it } from 'vitest';
import { describeTones, isOwnWork } from './style';
import { familiesOf } from './typefaces';
import { logosIn, logoSvg } from './marks';
import type { MirrorXPost } from '@/contracts/mirror';

const post = (more: Partial<MirrorXPost> = {}): MirrorXPost => ({
  id: '1',
  handle: 'AnthropicAI',
  name: 'Anthropic',
  avatarUrl: '',
  text: 'New today.',
  createdAt: 0,
  likes: 0,
  reposts: 0,
  replies: 0,
  media: [{ kind: 'image', url: 'https://pbs.twimg.com/media/a.jpg' }],
  sourceUrl: 'https://x.com/AnthropicAI/status/1',
  ...more
});
const card = (domain: string): Pick<MirrorXPost, 'card'> => ({
  card: { url: `https://${domain}/news`, domain }
});

describe('pictures an account made itself', () => {
  const homes = ['anthropic.com', '', 'github.com'];
  const own = (more?: Partial<MirrorXPost>): boolean => isOwnWork(post(more), 'anthropicai', homes);

  it('takes what it posted, and previews of its own pages', () => {
    expect(own()).toBe(true);
    expect(own(card('anthropic.com'))).toBe(true);
    expect(own(card('www.anthropic.com'))).toBe(true);
    expect(own(card('docs.anthropic.com'))).toBe(true);
  });

  it('leaves out what somebody else designed', () => {
    expect(own(card('nytimes.com'))).toBe(false);
    expect(own(card('notanthropic.com'))).toBe(false);
    // A repository page looks like GitHub, whoever it belongs to.
    expect(own(card('github.com'))).toBe(false);
    expect(own({ handle: 'somebody' })).toBe(false);
    expect(own({ repostOf: post({ handle: 'somebody' }) } as Partial<MirrorXPost>)).toBe(false);
    expect(own({ media: [] })).toBe(false);
  });
});

describe('what a designer is told', () => {
  it('gives colours with their part of the area', () => {
    expect(
      describeTones([
        { colour: '#FFFFFF', share: 0.806 },
        { colour: '#D97757', share: 0.004 }
      ])
    ).toBe('#FFFFFF 81 %, #D97757 <1 %');
  });
  it('reads the families of a style', () => {
    expect(familiesOf('"Styrene B", \'Inter\', sans-serif')).toEqual(['Styrene B', 'Inter', 'sans-serif']);
  });
});

describe('logos', () => {
  it('knows the brands a text speaks of by whole words', () => {
    const names = (text: string): string[] => logosIn(text).map(({ key }) => key);
    expect(names('Kingston Compute runs on NVIDIA and Hugging Face')).toEqual(
      expect.arrayContaining(['nvidia', 'huggingface'])
    );
    expect(names('A stripe of paint across the discordant wall')).toEqual([]);
  });

  it('gives the exact mark, also in one colour, and nothing for a stranger', () => {
    const svg = logoSvg('Hugging Face', '#141413');
    expect(svg).toContain('<svg');
    expect(svg).toContain('#141413');
    expect(logoSvg('nvidia')).toContain('<path');
    expect(logoSvg('no such brand')).toBeNull();
  });
});
