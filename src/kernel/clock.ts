import { useEffect, useState } from 'react';
import type { Ms } from '@/contracts/common';

/** World time is real time. The offset exists only so tests can fast-forward deliveries, filings and renewals. */
let offset = 0;

export const clock = {
  now: (): Ms => Date.now() + offset,
  date: (): Date => new Date(Date.now() + offset),
  /** Tests only. */
  advance(ms: Ms): void {
    offset += ms;
  },
  resetOffset(): void {
    offset = 0;
  }
};

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const WEEK = 7 * DAY;

/** Re-renders on an interval, aligned to it, for live counters and relative timestamps. */
export function useNow(everyMs: Ms = SECOND): Ms {
  const [now, setNow] = useState(clock.now);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = (): void => {
      setNow(clock.now());
      timer = setTimeout(tick, everyMs - (Date.now() % everyMs) || everyMs);
    };
    timer = setTimeout(tick, everyMs - (Date.now() % everyMs) || everyMs);
    return () => clearTimeout(timer);
  }, [everyMs]);

  return now;
}
