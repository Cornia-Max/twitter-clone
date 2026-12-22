import { describe, expect, it } from 'vitest';
import { DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { bytes, compact, count, duration, plural, timeAgo } from './format';

const now = new Date(2026, 5, 15, 14, 30).getTime();
const ago = (ms: number, style?: 'short' | 'long' | 'chat'): string => timeAgo(now - ms, { now, style });

describe('numbers', () => {
  it('shortens without rounding up', () => {
    expect([0, 999, 1234, 12_345, 999_999, 1_000_000, 2_450_000_000].map(compact)).toEqual([
      '0',
      '999',
      '1.2K',
      '12.3K',
      '999.9K',
      '1M',
      '2.4B'
    ]);
    expect(compact(NaN)).toBe('0');
  });
  it('counts and pluralises', () => {
    expect(count(1234567)).toBe('1,234,567');
    expect(plural(1, 'follower')).toBe('1 follower');
    expect(plural(0, 'reply', 'replies')).toBe('0 replies');
    expect(plural(2100, 'follower')).toBe('2,100 followers');
  });
  it('sizes in decimal and binary units', () => {
    expect([0, 999, 1000, 1_536_000, 4_270_000_000, 24e9, 999_960].map((n) => bytes(n))).toEqual([
      '0 B',
      '999 B',
      '1 kB',
      '1.54 MB',
      '4.27 GB',
      '24 GB',
      '1 MB'
    ]);
    expect(bytes(24 * 1024 ** 3, { binary: true })).toBe('24 GiB');
  });
});

describe('duration', () => {
  it('keeps the two largest units', () => {
    expect([420, 5000, 65_000, 9_000_000, 3 * DAY + 4 * HOUR + MINUTE].map((ms) => duration(ms))).toEqual([
      '420ms',
      '5s',
      '1m 5s',
      '2h 30m',
      '3d 4h'
    ]);
    expect(duration(-5)).toBe('0ms');
  });
  it('has clock and long styles', () => {
    expect(duration(83_000, 'clock')).toBe('1:23');
    expect(duration(9_005_000, 'clock')).toBe('2:30:05');
    expect(duration(65_000, 'long')).toBe('1 minute 5 seconds');
  });
});

describe('timeAgo', () => {
  it('reads like a timeline', () => {
    expect([0, 42 * SECOND, 5 * MINUTE, 3 * HOUR, 3 * DAY, 400 * DAY].map((ms) => ago(ms))).toEqual([
      'now',
      '42s',
      '5m',
      '3h',
      'Jun 12',
      'May 11, 2025'
    ]);
    expect(ago(-10 * MINUTE)).toBe('in 10m');
  });
  it('reads like a sentence', () => {
    expect(
      [10 * SECOND, MINUTE, 3 * HOUR, DAY, 3 * DAY, 8 * DAY, 70 * DAY, 800 * DAY].map((ms) => ago(ms, 'long'))
    ).toEqual([
      'just now',
      '1 minute ago',
      '3 hours ago',
      'yesterday',
      '3 days ago',
      '1 week ago',
      '2 months ago',
      '2 years ago'
    ]);
  });
  it('reads like a chat list, by calendar day', () => {
    expect(ago(HOUR, 'chat')).toBe('1:30 PM');
    expect(ago(15 * HOUR, 'chat')).toBe('Yesterday');
    expect(ago(3 * DAY, 'chat')).toBe('Fri');
    expect(ago(20 * DAY, 'chat')).toBe('May 26');
  });
});
