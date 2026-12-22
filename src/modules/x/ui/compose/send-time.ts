import { shortDate, timeOfDay } from '@/ui/format';
import type { Ms } from '@/contracts/common';

/** "Tue, Dec 22, 2026 at 6:32 PM". */
export const sendTime = (at: Ms): string =>
  `${new Date(at).toLocaleDateString('en-US', { weekday: 'short' })}, ${shortDate(at, 0)} at ${timeOfDay(at)}`;
