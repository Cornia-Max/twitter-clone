import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { inHomeTime } from '@/world/brief';
import { companies } from '@/world/company';
import { dismissNotifications, notify } from '@/world/comms';
import { money, usd } from '@/world/money';
import { HOME, pathOf } from './notice';
import { autopilot, changePilot, dayKey, isOn, pilotOf, running } from './state';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { DaySum, LogLine } from './types';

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
    did: done.slice(0, 5).map(({ title, what }) => `${title.split(': ')[0]}: ${what.replace(/\.+$/, '')}`),
    open: state.asks.filter((a) => a.companyId === companyId && a.status === 'open').length
  };
}

/* ------------------------------------------------- while you were away ------------------------------------------- */

/** What was done or asked since the player last looked. */
export function sumSince(
  companyId: Id,
  since: Ms,
  { log, asks } = autopilot.get()
): DaySum & { lines: LogLine[] } {
  const lines = log.filter(
    (l) =>
      l.companyId === companyId &&
      (l.doneAt ?? l.at) > since &&
      (['done', 'failed', 'blocked'].includes(l.status) ||
        (l.status === 'left' && !!l.actorId && l.act !== 'leave'))
  );
  const done = lines.filter(({ status }) => status === 'done');
  return {
    companyId,
    day: '',
    at: clock.now(),
    lines,
    decided: done.length,
    spentCents: done.reduce((sum, { cents }) => sum + cents, 0),
    earnedCents: 0,
    open: asks.filter((a) => a.companyId === companyId && a.status === 'open').length
  };
}
export const sawIt = (companyId: Id): void => changePilot(companyId, (p) => void (p.seenAt = clock.now()));

const AWAY = 10 * MINUTE;
/** Tells them in one notification what happened while the phone was put away. */
function welcome(): void {
  for (const { companyId, name, leftAt, seenAt = 0, since } of running()) {
    if (!leftAt || clock.now() - leftAt < AWAY) continue;
    changePilot(companyId, (p) => void delete p.leftAt);
    const sum = sumSince(companyId, Math.max(leftAt, seenAt, since));
    if (!sum.lines.length) continue;
    const group = `autopilot:day:${companyId}`;
    dismissNotifications((n) => n.group === group);
    notify({
      appId: HOME,
      title: `${name}, while you were away`,
      body: `${dayText(sum)}.`,
      path: pathOf(companyId),
      group
    });
  }
}
export function startAway(): Unsubscribe {
  if (typeof document === 'undefined') return () => undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // What the world does to catch up takes a moment.
  const back = (): void => {
    clearTimeout(timer);
    timer = setTimeout(welcome, 30_000);
  };
  const moved = (): void => {
    if (document.visibilityState === 'visible') return back();
    clearTimeout(timer);
    for (const { companyId } of running()) changePilot(companyId, (p) => void (p.leftAt = clock.now()));
  };
  document.addEventListener('visibilitychange', moved);
  back();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', moved);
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
        body: `${dayText(sum)}. ${sum.did?.length ? `${sum.did.join('; ')}.` : ''}`.trim(),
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
