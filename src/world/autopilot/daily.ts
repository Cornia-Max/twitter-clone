import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { inHomeTime } from '@/world/brief';
import { companies } from '@/world/company';
import { dismissNotifications, notify } from '@/world/comms';
import { money, usd } from '@/world/money';
import { HOME, pathOf } from './notice';
import { autopilot, dayKey, isOn, pilotOf } from './state';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { DaySum } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'autopilot.day': { companyId: Id; run: Id };
  }
}

/** In the evening, by the clock at home. */
const EVENING = 19 * 60 + 40;
const minuteOf = (at: Ms): number => {
  const [h, m] = inHomeTime(at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':');
  return Number(h) * 60 + Number(m);
};
const evening = (from: Ms): Ms => {
  const wait = EVENING - minuteOf(from);
  return from + (wait > 0 ? wait : wait + 24 * 60) * MINUTE;
};

export const planDay = (companyId: Id): void => {
  const run = pilotOf(companyId)?.run;
  if (run)
    schedule(
      'autopilot.day',
      { companyId, run },
      { at: evening(clock.now()), key: `autopilot.day:${companyId}` }
    );
};

/** What really came in on the company's accounts that day. */
function earnedOn(companyId: Id, day: string): Cents {
  if (!companies.get().items[companyId]) return 0;
  const { accounts, txns } = money.get();
  const own = new Set(
    Object.values(accounts)
      .filter(({ owner }) => owner === 'business')
      .map(({ id }) => id)
  );
  return txns.reduce(
    (sum, t) =>
      own.has(t.accountId) && t.amountCents > 0 && t.category !== 'transfer' && dayKey(t.at) === day
        ? sum + t.amountCents
        : sum,
    0
  );
}

export function sumOf(companyId: Id, day: string, state = autopilot.get()): DaySum {
  const done = state.log.filter(
    (l) => l.companyId === companyId && l.status === 'done' && dayKey(l.doneAt ?? l.at) === day
  );
  return {
    companyId,
    day,
    at: clock.now(),
    decided: done.length,
    spentCents: done.reduce((sum, { cents }) => sum + cents, 0),
    earnedCents: earnedOn(companyId, day),
    open: state.asks.filter((a) => a.companyId === companyId && a.status === 'open').length
  };
}

export const dayText = ({ decided, spentCents, earnedCents, open }: DaySum): string =>
  [
    decided ? `${decided} ${decided === 1 ? 'decision' : 'decisions'}` : 'Nothing had to be decided',
    `${usd(spentCents)} spent`,
    earnedCents > 0 && `${usd(earnedCents)} came in`,
    open > 0 ? `${open} ${open === 1 ? 'question waits' : 'questions wait'} for you` : 'no open questions'
  ]
    .filter(Boolean)
    .join(', ');

export const startDays = (): Unsubscribe[] => [
  onTask('autopilot.day', ({ companyId, run }, task) => {
    if (!isOn(companyId, run)) return;
    const pilot = pilotOf(companyId)!;
    const at = Math.min(task.at, clock.now());
    const sum = sumOf(companyId, dayKey(at));
    autopilot.set((s) => {
      s.days = [sum, ...s.days.filter((d) => !(d.companyId === companyId && d.day === sum.day))];
    });
    // Only the newest day rings. After a week away nobody wants seven of them.
    const group = `autopilot:day:${companyId}`;
    dismissNotifications((n) => n.group === group);
    if (sum.decided || sum.open)
      notify({
        appId: HOME,
        title: `${pilot.name} today`,
        body: `${dayText(sum)}.`,
        path: pathOf(companyId),
        group,
        silent: true,
        at
      });
    schedule(
      'autopilot.day',
      { companyId, run },
      { at: evening(at + HOUR), key: `autopilot.day:${companyId}` }
    );
  })
];
