import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DAY } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { catchUpWithLabs, doings } from './doings';
import { race } from './state';
import type * as Brain from '@/brain';
import type { SitesService } from '@/contracts/sites';
import type { SocialService } from '@/contracts/social';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', async (original) => ({
  ...(await original<typeof Brain>()),
  brain: { json },
  brainAvailable: () => true
}));

const note = (lab: string, days_ago: number, title: string, weight = 0.3): object => ({
  lab,
  days_ago,
  title,
  post: `${title}, from today.`,
  facts: `${title}. Everybody gets it.`,
  weight
});

const postAs = vi.fn();
const announce = vi.fn(async ({ host }: { host: string }) => ({ url: `https://${host}/news/x` }));
let passed = 0;

beforeEach(() => {
  const now = Date.now();
  provide('social', { postAs } as unknown as SocialService);
  provide('sites', { announce } as unknown as SitesService);
  // Every test comes after the pause between two questions.
  passed += 1;
  vi.useFakeTimers({ now: now + passed * 20 * 60_000, toFake: ['Date'] });
  race.set((s) => void (s.startedAt = Date.now() - DAY));
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  race.reset();
  doings.reset();
});

describe('what the labs did meanwhile', () => {
  it('asks once for all days that have passed, and everybody says it on X and the larger ones on their site', async () => {
    const now = Date.now() + 20 * DAY;
    json.mockResolvedValue({
      news: [
        note('OpenAI', 2, 'Projects in ChatGPT can be shared', 0.6),
        note('Anthropic', 9, 'A grant for teachers'),
        note('DeepSeek', 4, 'The app reads scanned pages', 0.1),
        note('Mistral AI', 60, 'Le Chat remembers files', 0.2)
      ]
    });
    await catchUpWithLabs(now);
    expect(json).toHaveBeenCalledTimes(1);
    expect(json.mock.calls[0][0].prompt).toContain('20 days');
    expect(postAs).toHaveBeenCalledTimes(4);
    expect(announce).toHaveBeenCalledTimes(3);
    const said = postAs.mock.calls.map(([post]) => post as { at: number; url?: string });
    expect(said.every(({ at }) => at >= Date.now() - 1 && at <= now)).toBe(true);
    expect(said.map(({ at }) => at)).toEqual(said.map(({ at }) => at).toSorted((a, b) => a - b));
    expect(said.filter(({ url }) => url)).toHaveLength(3);
    // Nothing new to ask about on the same day.
    vi.setSystemTime(Date.now() + 20 * 60_000);
    await catchUpWithLabs(now + DAY);
    expect(json).toHaveBeenCalledTimes(1);
  });

  it('leaves the days alone in which the real accounts speak for themselves', async () => {
    race.set((s) => void (s.startedAt = Date.now() - 30 * DAY));
    await catchUpWithLabs(Date.now());
    expect(json).not.toHaveBeenCalled();
  });
});
