import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { pendingTasks, schedule } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import { hurried, setHurried, startPace } from './pace';
import type { TaskMap } from '@/kernel/scheduler';

const mail = { text: 'We can talk.' } as unknown as TaskMap['gmail.reply'];
const wait = (type: 'gmail.reply' | 'spheron.joined'): number => pendingTasks(type)[0].at - clock.now();

beforeEach(() => {
  vi.useFakeTimers();
  slices.importAll({ scheduler: { tasks: {} } });
  setHurried(false);
});
afterEach(() => void vi.useRealTimers());

it('leaves answers their real time until the player speeds them up, and leaves everything else alone', () => {
  const stop = startPace();
  schedule('gmail.reply', mail, { in: DAY });
  schedule('basics.alarm', {} as TaskMap['basics.alarm'], { in: DAY });
  vi.advanceTimersByTime(10_000);
  expect(hurried()).toBe(false);
  expect(wait('gmail.reply')).toBeGreaterThan(DAY - MINUTE);

  setHurried(true);
  expect(wait('gmail.reply')).toBeLessThan(2 * MINUTE);
  expect(pendingTasks('basics.alarm')[0].at - clock.now()).toBeGreaterThan(DAY - MINUTE);
  stop();
});

it('catches what is planned while it is on, and nothing after it is off again', () => {
  const stop = startPace();
  setHurried(true);
  schedule('gmail.reply', mail, { in: DAY });
  vi.advanceTimersByTime(6_000);
  expect(wait('gmail.reply')).toBeLessThan(2 * MINUTE);

  setHurried(false);
  schedule('spheron.joined', {} as TaskMap['spheron.joined'], { in: DAY });
  vi.advanceTimersByTime(20_000);
  expect(wait('spheron.joined')).toBeGreaterThan(DAY - MINUTE);
  stop();
});
