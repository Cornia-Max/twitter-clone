import { describe, expect, it } from 'vitest';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { ago, fileSize, listed, paramCount, short } from './format';

const now = Date.UTC(2026, 11, 22, 12);

describe('the way the Hub writes things', () => {
  it('numbers', () => {
    expect([7, 987, 999.6, 1590, 24_480, 134_000, 999_900, 1_540_000].map(short)).toEqual([
      '7',
      '987',
      '1000',
      '1.59k',
      '24.5k',
      '134k',
      '1M',
      '1.54M'
    ]);
    expect([728, 1570, 3_996_250_744, 16_397_000_000].map(fileSize)).toEqual([
      '728 Bytes',
      '1.57 kB',
      '4 GB',
      '16.4 GB'
    ]);
    expect([8_190_735_360, 26_800_000, 763_000_000_000, 600_000_000, 1_100_000_000].map(paramCount)).toEqual([
      '8B',
      '26.8M',
      '763B',
      '0.6B',
      '1.1B'
    ]);
  });
  it('times', () => {
    expect(ago(now - 10_000, now)).toBe('less than a minute ago');
    expect(ago(now - 5 * MINUTE, now)).toBe('5 minutes ago');
    expect(ago(now - 22 * HOUR, now)).toBe('about 22 hours ago');
    expect(ago(now - DAY, now)).toBe('1 day ago');
    expect(ago(now - 35 * DAY, now)).toBe('about 1 month ago');
    expect(ago(now - 95 * DAY, now)).toBe('3 months ago');
    expect(ago(now - 560 * DAY, now)).toBe('over 1 year ago');
    expect(ago(now - 700 * DAY, now)).toBe('almost 2 years ago');
    expect(listed(now - 60 * DAY, now)).toBe('Oct 23');
    expect(listed(now - 400 * DAY, now)).toBe('Nov 17, 2025');
  });
});
