import { beforeEach, describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { holdings } from '@/world/holdings';
import { timeOf } from './ambient';

describe('a story that had to wait for Claude', () => {
  const now = new Date('2026-12-23T12:00:00').getTime();
  const story = { announce: true, wave: 0, actorId: 'org:anthropic.com', since: now - 9 * DAY };
  beforeEach(() => {
    holdings.reset();
    holdings.set((s) => {
      s.items['org:anthropic.com'] = {
        companyId: 'org:anthropic.com',
        name: 'Anthropic',
        domain: 'anthropic.com',
        share: 0.0005,
        costCents: 0,
        since: 0,
        control: true
      };
    });
  });

  it('is told on the day of the release when the company of the player brought something out', () => {
    expect(timeOf(story, now)).toBe(story.since);
    expect(timeOf({ ...story, since: now - 30 * DAY }, now)).toBeUndefined();
  });

  it('is dropped after two days when it is about somebody else', () => {
    expect(timeOf({ ...story, actorId: 'org:openai.com' }, now)).toBeUndefined();
    expect(timeOf({ ...story, wave: 1 }, now)).toBeUndefined();
    expect(timeOf({ ...story, actorId: 'org:openai.com', since: now - 30 * HOUR }, now)).toBe(now - 6 * HOUR);
  });
});
