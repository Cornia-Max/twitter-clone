import { beforeEach, describe, expect, it } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { race } from '../race/state';
import { namesFor, plainName, startsOf } from './sizes';
import type { LabModel } from '@/contracts/race';

/** What the real list held on 23 December 2026: name, days old, price of output. */
const LIST: Record<string, [string, number, number][]> = {
  openai: [
    ['GPT-6.3 Astra', 12, 40],
    ['GPT-6.2 Astra Pro', 36, 40],
    ['GPT-6.2 Astra', 36, 40],
    ['GPT-6.2 Sol Pro', 36, 10],
    ['GPT-6.2 Sol', 36, 10],
    ['GPT-6.1 Terra', 58, 5],
    ['GPT-6 Luna Pro', 92, 0.5],
    ['GPT-6 Luna', 92, 0.5],
    ['GPT-5.6 Pro', 167, 180]
  ],
  google: [
    ['Gemini Helium', 5, 7.5],
    ['Gemini 4 Neon', 35, 15],
    ['Gemini 4 Hydrogen', 41, 7.5],
    ['Gemini 4 Carbon', 43, 20],
    ['Gemini 3.8 Flash', 112, 4.125],
    ['Gemini 3.5 Flash Lite', 155, 2.5],
    ['Gemini 3.1 Pro Preview', 307, 12]
  ],
  deepseek: [
    ['DeepSeek V4.1 Flash 1214', 9, 0.46],
    ['DeepSeek V4.1 Flash', 104, 0.59],
    ['DeepSeek V4 Flash Vision Exp', 124, 0.65],
    ['DeepSeek V4 Pro 0813', 133, 3.96],
    ['DeepSeek V3.2', 387, 0.38]
  ],
  xai: [
    ['Grok 4.7', 93, 6],
    ['Grok 4.6', 133, 6],
    ['Grok 4.20 Multi-Agent', 267, 2.5]
  ],
  moonshot: [
    ['Kimi K3.1 Pro', 61, 8.99],
    ['Kimi K3', 160, 15.9],
    ['Kimi K2.7 Code', 194, 3.5]
  ],
  cohere: [
    ['Command A+', 92, 1.5],
    ['Command A', 650, 10]
  ],
  anthropic: [
    ['Claude Opus 5.6', 2, 20],
    ['Claude Sonnet 5.6', 2, 10],
    ['Claude Fable 5.2', 44, 40],
    ['Claude Haiku 5.5', 77, 0.5]
  ]
};

describe('the sizes of a lab', () => {
  beforeEach(() => {
    race.reset();
    const now = clock.now();
    race.set((s) => {
      s.startedAt = now - DAY;
      s.real = Object.entries(LIST).flatMap(([labId, models]) =>
        models.map(
          ([name, days, price]) =>
            ({
              id: `${labId}/${name}`,
              labId,
              name,
              releasedAt: now - days * DAY,
              inputPerMUsd: price / 5,
              outputPerMUsd: price,
              provenance: 'mirrored'
            }) as LabModel
        )
      );
    });
  });
  const first = (labId: string): string[] =>
    startsOf(labId)
      .slice(0, 3)
      .map((start) => namesFor(labId, start)[0]);

  it('goes on where the newest of each lab stand, never behind them', () => {
    expect(first('openai')).toEqual(['GPT-6.4 Astra', 'GPT-6.3 Sol', 'GPT-6.3 Luna']);
    expect(first('google')).toEqual(['Gemini 4.1 Carbon', 'Gemini 4.1 Hydrogen', 'Gemini 4 Flash Lite']);
    expect(first('deepseek')).toEqual(['DeepSeek V4.1 Pro', 'DeepSeek V4.1', 'DeepSeek V4.2 Flash']);
    expect(first('anthropic')).toEqual(['Claude Fable 5.3', 'Claude Opus 5.7', 'Claude Haiku 5.6']);
  });

  it('has three different sizes also for a lab with a single line', () => {
    expect(first('xai')).toEqual(['Grok 4.8 Pro', 'Grok 4.8', 'Grok 4.8 Mini']);
    expect(first('moonshot')).toEqual(['Kimi K3.2 Pro', 'Kimi K3.2', 'Kimi K3.2 Mini']);
    expect(first('cohere')).toEqual(['Command B Pro', 'Command B', 'Command B Mini']);
    const prices = startsOf('cohere').map(({ outputPerMUsd }) => outputPerMUsd);
    expect(prices[0]).toBeGreaterThan(prices[1]);
    expect(prices[1]).toBeGreaterThan(prices[2]);
  });

  it('leaves dates, sizes in billions and editions out of a name', () => {
    expect(
      [
        'DeepSeek V4 Pro 0813',
        'Qwen4 35B A3B',
        'Command R (08-2024)',
        'Ministral 3 14B 2512',
        'Qwen3.5-9B'
      ].map(plainName)
    ).toEqual(['DeepSeek V4 Pro', 'Qwen4', 'Command R', 'Ministral 3', 'Qwen3.5']);
  });
});
