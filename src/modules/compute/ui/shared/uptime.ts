import { DAY } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

export interface Outage {
  from: Ms;
  /** Open incidents end now. */
  to?: Ms;
  /** down: unreachable. degraded: works with limits, does not count against the uptime. */
  impact: 'down' | 'degraded';
}
export interface UptimeDay {
  /** Midnight, local time. */
  at: Ms;
  /** `none`: before anything was measured. */
  state: 'up' | 'degraded' | 'down' | 'none';
  downMs: Ms;
}

const midnight = (at: Ms): Ms => new Date(at).setHours(0, 0, 0, 0);

/** Overlapping outages count once. */
function merged(outages: { from: Ms; to: Ms }[]): { from: Ms; to: Ms }[] {
  const out: { from: Ms; to: Ms }[] = [];
  for (const o of [...outages].sort((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last && o.from <= last.to) last.to = Math.max(last.to, o.to);
    else out.push({ ...o });
  }
  return out;
}

/** One bar per day, oldest first, and the share of the measured time that was up. */
export function uptimeDays(
  outages: Outage[],
  range: { since: Ms; now: Ms; days: number }
): { days: UptimeDay[]; percent: number } {
  const { since, now, days: count } = range;
  const closed = (impact: Outage['impact']): { from: Ms; to: Ms }[] =>
    merged(
      outages
        .filter((o) => o.impact === impact && o.from < now)
        .map((o) => ({ from: Math.max(o.from, since), to: Math.min(o.to ?? now, now) }))
        .filter((o) => o.to > o.from)
    );
  const down = closed('down');
  const degraded = closed('degraded');
  const overlap = (list: { from: Ms; to: Ms }[], from: Ms, to: Ms): Ms =>
    list.reduce((sum, o) => sum + Math.max(0, Math.min(o.to, to) - Math.max(o.from, from)), 0);

  const today = midnight(now);
  const days = Array.from({ length: count }, (_, i): UptimeDay => {
    // Noon of the day, then back to its midnight: days with a clock change stay whole.
    const at = midnight(today + DAY / 2 - (count - 1 - i) * DAY);
    const end = midnight(at + 1.5 * DAY);
    const downMs = overlap(down, at, end);
    const state =
      end <= since ? 'none' : downMs > 0 ? 'down' : overlap(degraded, at, end) > 0 ? 'degraded' : 'up';
    return { at, state, downMs };
  });
  const from = Math.max(since, days[0]?.at ?? since);
  const measured = Math.max(1, now - from);
  return { days, percent: 100 * (1 - overlap(down, from, now) / measured) };
}

/** Two decimals, but never "100%" when there was an outage. */
export const percentText = (percent: number): string =>
  percent >= 100 ? '100%' : `${(Math.floor(percent * 100) / 100).toFixed(2)}%`;
