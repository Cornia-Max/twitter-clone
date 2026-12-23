import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { sayNoMore, sayQuietly, soundOn } from './quiet';
import type { Saying } from '@/world/voice';

const spoken: Saying[] = [];
vi.mock('@/world/voice', () => ({
  speakingTime: (text: string) => text.length * 50,
  say: (saying: Saying) => {
    spoken.push(saying);
    return { stop: () => 0 };
  }
}));
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  sayNoMore();
  soundOn(false);
  spoken.length = 0;
  vi.useRealTimers();
});
const who = {} as Saying['who'];

it('takes its time although nobody hears it, one sentence after the other', () => {
  const ends: string[] = [];
  sayQuietly({ text: 'Hello there.', who, onEnd: () => ends.push('a') });
  sayQuietly({ text: 'How can I help?', who, onEnd: () => ends.push('b') });
  vi.advanceTimersByTime(300);
  expect(ends).toEqual([]);
  vi.advanceTimersByTime(500);
  expect(ends).toEqual(['a']);
  vi.advanceTimersByTime(1000);
  expect(ends).toEqual(['a', 'b']);
  expect(spoken).toHaveLength(0);
});

it('goes on aloud from the word it is at', () => {
  const heard = vi.fn();
  sayQuietly({ text: 'One two three four five six.', who, onProgress: heard });
  vi.advanceTimersByTime(700);
  soundOn(true);
  expect(spoken[0].text).toMatch(/^three four/);
  spoken[0].onEnd?.();
  expect(heard).toHaveBeenLastCalledWith(28);
});

it('says nothing more once it was stopped', () => {
  const end = vi.fn();
  sayQuietly({ text: 'Hello there.', who, onEnd: end });
  sayNoMore();
  vi.advanceTimersByTime(5000);
  expect(end).not.toHaveBeenCalled();
});
