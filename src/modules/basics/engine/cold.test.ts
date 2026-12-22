import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { sms } from '@/world/comms';
import { player } from '@/world/player';
import { cold, coldReason, startCold } from './cold';
import { shownAt } from './directory';
import { threadKey } from './numbers';

const ring = vi.fn();
provide('calls', { ring, dial: () => null });

let stop: () => void;
beforeEach(() => {
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      phone: '+1 (876) 555-0120',
      carrier: 'Digicel',
      home: { city: 'Kingston', country: 'Jamaica', countryCode: 'JM', timezone: 'America/Jamaica' }
    } as NonNullable<typeof s.me>;
  });
  stop = startCold();
});
afterEach(() => stop());

it('brings what was written ahead, one after the other, and remembers what they are after', async () => {
  cold.set((s) => {
    s.stock = [
      {
        area: '876',
        how: 'text',
        name: 'Dee',
        job: 'cook',
        voice: 'short',
        sender: 'A cook who mixes up a digit.',
        words: 'u reach?'
      },
      {
        area: '876',
        how: 'call',
        name: 'Dee',
        job: 'cook',
        voice: 'short',
        sender: 'A boiler room in another country.',
        words: 'Hello, how are you today'
      }
    ];
  });
  const start = clock.now();
  const time = vi.spyOn(clock, 'now');
  for (let hour = 1; hour < 24 * 14 && cold.get().stock.length; hour++) {
    time.mockReturnValue(start + (hour * DAY) / 24);
    runDueTasks(clock.now());
    await Promise.resolve();
  }
  const [text] = sms.get().messages;
  expect(text.body).toBe('u reach?');
  expect(shownAt(text.thread).known).toBe(false);
  expect(coldReason(threadKey(text.thread))).toContain('cook');
  expect(ring).toHaveBeenCalledOnce();
  time.mockRestore();
});

it('lets go of what would have come while the page was closed', async () => {
  const before = sms.get().messages.length;
  cold.set(
    (s) =>
      void (s.stock = [
        {
          area: '876',
          how: 'text',
          name: 'Dee',
          job: 'cook',
          voice: 'short',
          sender: 'Solar.',
          words: 'Hi!'
        }
      ])
  );
  vi.spyOn(clock, 'now').mockReturnValue(clock.now() + 30 * DAY);
  runDueTasks(clock.now());
  await Promise.resolve();
  expect(sms.get().messages).toHaveLength(before);
  vi.restoreAllMocks();
});
