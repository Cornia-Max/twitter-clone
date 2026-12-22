import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks, schedule } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import { hurried, keepPace, replyTime, replyTimeInWords, setHurried, setReplyTime, startPace } from './pace';
import type { TaskMap } from '@/kernel/scheduler';

const mail = { text: 'We can talk.' } as unknown as TaskMap['gmail.reply'];
type Kind = 'gmail.reply' | 'gmail.read' | 'spheron.joined' | 'basics.alarm';
const wait = (type: Kind): number => pendingTasks(type)[0].at - clock.now();

beforeEach(() => {
  vi.useFakeTimers();
  slices.importAll({ scheduler: { tasks: {} } });
  setReplyTime(null);
});
afterEach(() => void vi.useRealTimers());

it('leaves answers their real time until the player chooses another, and leaves everything else alone', () => {
  const stop = startPace();
  schedule('gmail.reply', mail, { in: DAY });
  schedule('basics.alarm', {} as TaskMap['basics.alarm'], { in: DAY });
  vi.advanceTimersByTime(10_000);
  expect(hurried()).toBe(false);
  expect(wait('gmail.reply')).toBeGreaterThan(DAY - MINUTE);

  setReplyTime(MINUTE);
  expect(wait('gmail.reply')).toBe(MINUTE);
  expect(wait('basics.alarm')).toBeGreaterThan(DAY - MINUTE);

  setReplyTime(0);
  expect(wait('gmail.reply')).toBeLessThanOrEqual(0);
  stop();
});

it('catches what is planned while it is on, and nothing after it is off again', () => {
  const stop = startPace();
  setReplyTime(5 * MINUTE);
  schedule('gmail.read', {} as TaskMap['gmail.read'], { in: 9 * MINUTE });
  schedule('gmail.reply', mail, { in: DAY });
  vi.advanceTimersByTime(1_000);
  // Reading does not add to the time the player chose.
  expect(wait('gmail.read')).toBeLessThanOrEqual(2 * SECOND);
  expect(wait('gmail.reply')).toBe(5 * MINUTE);

  setReplyTime(null);
  schedule('spheron.joined', {} as TaskMap['spheron.joined'], { in: DAY });
  vi.advanceTimersByTime(20_000);
  expect(wait('spheron.joined')).toBeGreaterThan(DAY - MINUTE);
  stop();
});

it('remembers the last choice for the button', () => {
  setReplyTime(0);
  setHurried(false);
  expect(replyTime()).toBeNull();
  setHurried(true);
  expect(replyTime()).toBe(0);
  expect([null, 0, 30 * SECOND, MINUTE, 90 * MINUTE, 120 * MINUTE].map(replyTimeInWords)).toEqual([
    'Real time',
    'Instant',
    'After 30 sec',
    'After 1 min',
    'After 90 min',
    'After 2 h'
  ]);
});

it('a world saved with the old switch on is still fast', () => {
  slices.importAll({ settings: { hurry: true } });
  expect(replyTime()).toBe(MINUTE);
});

it('tells those who keep their own timetable, only while it is on', () => {
  const bring = vi.fn();
  const forget = keepPace(bring);
  const stop = startPace();
  vi.advanceTimersByTime(3_000);
  expect(bring).not.toHaveBeenCalled();
  setReplyTime(MINUTE);
  expect(bring).toHaveBeenCalledWith(MINUTE);
  forget();
  bring.mockClear();
  vi.advanceTimersByTime(3_000);
  expect(bring).not.toHaveBeenCalled();
  stop();
});
