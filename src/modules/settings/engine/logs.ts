import { usage } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { settings } from '@/world/settings';
import { callLog, notificationHistory } from './state';
import type { UsageDays } from './spend';
import type { CallEntry } from './state';
import type { Unsubscribe } from '@/contracts/common';

/** What changed in the usage meter between two states: normally exactly one finished call. */
export function newCalls(
  before: UsageDays,
  after: UsageDays
): Pick<CallEntry, 'task' | 'usd' | 'tokensIn' | 'tokensOut'>[] {
  const out = [];
  for (const [key, day] of Object.entries(after)) {
    const old = before[key];
    if (old === day) continue;
    const finished = day.calls - (old?.calls ?? 0);
    // More than one at once is a restored backup or an erased meter, not something that just happened.
    if (finished !== 1) continue;
    for (const [task, entry] of Object.entries(day.byTask)) {
      const calls = entry.calls - (old?.byTask[task]?.calls ?? 0);
      if (calls !== 1) continue;
      out.push({
        task,
        usd: entry.usd - (old?.byTask[task]?.usd ?? 0),
        tokensIn: day.tokensIn - (old?.tokensIn ?? 0),
        tokensOut: day.tokensOut - (old?.tokensOut ?? 0)
      });
    }
  }
  return out;
}

export function startLogs(): Unsubscribe[] {
  return [
    usage.subscribe((state, previous) => {
      const added = newCalls(previous.days, state.days);
      if (!added.length) return;
      // By the player's own calendar, like the bill these calls end up on.
      const at = Date.now();
      const model = settings.get().model?.name ?? 'Claude';
      callLog.set(
        (s) =>
          void (s.calls = [
            ...added.map((call) => ({ ...call, id: newId('call'), at, model })),
            ...s.calls
          ].slice(0, 250))
      );
    }),
    bus.on('brain.offline', ({ reason, message }) => {
      // Having no key is a state of its own page, not something that went wrong.
      if (reason === 'no_key') return;
      callLog.set((s) => {
        // The same trouble again within a few minutes is one problem, not ten.
        const last = s.problems[0];
        if (last?.kind === reason && Date.now() - last.at < 5 * 60_000) last.at = Date.now();
        else s.problems.unshift({ at: Date.now(), kind: reason, message });
      });
    }),
    bus.on('notification', (n) => {
      if (!notificationHistory.get().on) return;
      const { id, appId, title, body, at, path, url } = n;
      notificationHistory.set((s) => {
        s.items.unshift({ id, appId, title, body, at, path, url });
        s.items = s.items.filter((item) => clock.now() - item.at < DAY).slice(0, 300);
      });
    })
  ];
}
