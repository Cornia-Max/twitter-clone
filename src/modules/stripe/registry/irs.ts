import { DAY, HOUR } from '@/kernel/clock';
import { toEastern } from '../engine/business-days';
import type { Ms } from '@/contracts/common';

/** The EIN Assistant keeps office hours: weekdays 6 a.m. to 1 a.m., Saturday 6 to 9, Sunday 6 p.m. to midnight, Eastern. */
export function assistantOpen(now: Ms): boolean {
  const wall = toEastern(now);
  const weekday = new Date(wall).getUTCDay();
  const hour = (wall % DAY) / HOUR;
  if (hour < 1) return weekday >= 2 && weekday <= 6;
  if (hour < 6) return false;
  return weekday === 6 ? hour < 21 : weekday === 0 ? hour >= 18 : true;
}
