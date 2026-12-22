import { beforeEach, describe, expect, it } from 'vitest';
import { os } from '@/os/api';
import { followSchedule, isInside, setSchedule } from './quiet-hours';
import { quietHours } from './state';

const at = (hours: number, minutes = 0): number => new Date(2026, 11, 22, hours, minutes).getTime();

describe('quiet hours', () => {
  beforeEach(() => {
    quietHours.reset();
    os.reset();
  });

  it('understands windows past midnight', () => {
    expect(isInside(23 * 60, 22 * 60, 7 * 60)).toBe(true);
    expect(isInside(6 * 60 + 59, 22 * 60, 7 * 60)).toBe(true);
    expect(isInside(7 * 60, 22 * 60, 7 * 60)).toBe(false);
    expect(isInside(12 * 60, 9 * 60, 17 * 60)).toBe(true);
    expect(isInside(17 * 60, 9 * 60, 17 * 60)).toBe(false);
  });

  it('acts only at the edges, so a manual choice stands in between', () => {
    quietHours.set((s) => void (s.on = true));
    followSchedule(at(21, 59));
    expect(os.get().quick.dnd).toBe(false);
    followSchedule(at(22));
    expect(os.get().quick.dnd).toBe(true);
    os.set((s) => void (s.quick.dnd = false));
    followSchedule(at(23));
    expect(os.get().quick.dnd).toBe(false);
    followSchedule(at(22));
    followSchedule(at(7));
    expect(os.get().quick.dnd).toBe(false);
  });

  it('ends at once when the schedule is switched off', () => {
    quietHours.set((s) => void Object.assign(s, { on: true, from: 0, to: 0 }));
    followSchedule();
    expect(os.get().quick.dnd).toBe(true);
    setSchedule({ on: false });
    expect(os.get().quick.dnd).toBe(false);
  });
});
