import {
  BadgeDollarSign,
  CalendarDays,
  CircleAlert,
  CircleHelp,
  DoorOpen,
  HandCoins,
  HeartPulse,
  UserPlus,
  UsersRound
} from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { plural } from '@/ui/format';
import { useEmployees } from '@/world/company';
import { usePlayer } from '@/world/player';
import { loadedCost } from '../../engine/pay';
import { draftRows, isUnpaid, nextRun, totalsOf } from '../../engine/payroll';
import { whenText } from '../../engine/situation';
import { hiring, nameOf, payroll, staff, work } from '../../engine/state';
import { daysOff } from '../../engine/staff';
import { usd } from '../../engine/words';
import { dayAt, dayKey } from '../../engine/worktime';
import { Btn, Card, dayOf, Facts, Head, Note, spanOf, Task, Title, To, useNav } from './kit';
import { SettleNote } from './settings';
import type { PayrollRun } from '../../engine/types';

interface Todo {
  key: string;
  icon: React.ReactNode;
  title: string;
  text?: string;
  to?: string;
  onClick?: () => void;
  urgent?: boolean;
}
const FIRST_DAY = 'staff.first';

/** Everything that waits for the boss. */
export function useTodos(): Todo[] {
  const now = useNow(MINUTE);
  const { runs, setup, hidden } = payroll.use();
  const { files } = staff.use();
  const items = work.use((s) => s.items);
  const candidates = hiring.use((s) => s.candidates);
  const team = useEmployees();
  if (!setup) return [];
  const todos: Todo[] = [];
  for (const run of runs)
    if (isUnpaid(run) || run.status === 'failed' || (run.status === 'missed' && run.rows.length))
      todos.push({
        key: run.id,
        icon: <CircleAlert size={20} />,
        title: `Payroll for ${dayOf(run.payday, { weekday: true })} was not paid`,
        text: `${plural(run.rows.length, 'person is', 'people are')} waiting for ${usd(totalsOf(run.rows).netCents)}. Run it now, it only gets more expensive.`,
        to: `/payrolls/${run.id}`,
        urgent: true
      });
  const next = nextRun(runs);
  if (next && !setup.autopilot && next.deadline - now < 6 * DAY && draftRows(next).length)
    todos.push({
      key: next.id,
      icon: <HandCoins size={20} />,
      title: 'Run payroll',
      text: `Approve pay for ${spanOf(next)}. Due ${whenText(next.deadline)}.`,
      to: `/payrolls/${next.id}`,
      urgent: next.deadline - now < 26 * HOUR
    });
  for (const e of team) {
    const file = files[e.id];
    if (!file) continue;
    const name = nameOf(e.actorId);
    if (file.request)
      todos.push({
        key: `raise:${e.id}`,
        icon: <BadgeDollarSign size={20} />,
        title: `${name} asks for a raise`,
        text: `From ${usd(e.salaryCents)} to ${usd(file.request.cents)} a year. “${file.request.text}”`,
        to: `/people/${e.id}/pay`
      });
    for (const t of file.timeOff)
      if (t.status === 'requested')
        todos.push({
          key: t.id,
          icon: <CalendarDays size={20} />,
          title: `${name} asks for time off`,
          text: `${spanOf(t)}, ${plural(daysOff(t), 'working day')}${t.note ? `: ${t.note}` : ''}`,
          to: '/time-off'
        });
    if (file.notice)
      todos.push({
        key: `notice:${e.id}`,
        icon: <DoorOpen size={20} />,
        title: `${name} is leaving`,
        text: `Last day ${whenText(file.notice.until)}. ${file.notice.reason}`,
        to: `/people/${e.id}`
      });
  }
  for (const w of items) {
    const e = w.status === 'blocked' && team.find(({ id }) => id === w.employeeId);
    if (e)
      todos.push({
        key: w.id,
        icon: <CircleHelp size={20} />,
        title: `${nameOf(e.actorId)} has a question`,
        text: w.result || w.title,
        to: `/people/${e.id}/work`
      });
  }
  const fresh = Object.values(candidates).filter((c) => !c.seen && c.stage === 'applied').length;
  if (fresh)
    todos.push({
      key: 'applicants',
      icon: <UserPlus size={20} />,
      title: plural(fresh, 'new applicant'),
      text: 'Look at them before somebody else does.',
      onClick: () => openApp('linkedin', '/hiring')
    });
  if (!team.length && !hidden.includes(FIRST_DAY))
    todos.push({
      key: FIRST_DAY,
      icon: <UsersRound size={20} />,
      title: 'Hire your first employee',
      text: 'Post a job on LinkedIn. Whoever accepts your offer appears here on the first day.',
      onClick: () => openApp('linkedin', '/hiring/new')
    });
  if (team.length >= 2 && !setup.health)
    todos.push({
      key: 'health',
      icon: <HeartPulse size={20} />,
      title: 'Offer health insurance',
      text: 'People compare. A plan is often worth more to them than the same money.',
      to: '/benefits'
    });
  return todos.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}

export function Home(): React.JSX.Element {
  const now = useNow(MINUTE);
  const player = usePlayer();
  const team = useEmployees();
  const todos = useTodos();
  const { runs, setup } = payroll.use();
  const files = staff.use((s) => s.files);
  const run = nextRun(runs);
  const day = new Date(now).toLocaleDateString('en-US', { weekday: 'long', timeZone: player?.home.timezone });
  const today = dayKey(dayAt(now));
  const away = team
    .flatMap((e) =>
      (files[e.id]?.timeOff ?? [])
        .filter((t) => (t.status === 'approved' || t.status === 'taken') && t.to >= today)
        .map((t) => ({ e, t }))
    )
    .sort((a, b) => a.t.from.localeCompare(b.t.from));
  const yearly = team.reduce(
    (sum, e) => sum + (files[e.id]?.contractor ? e.salaryCents : loadedCost(e.salaryCents)),
    0
  );
  return (
    <div className='relative'>
      <div className='absolute inset-x-0 top-0 h-[150px] bg-(--g-deep) @4xl:hidden' />
      <div className='relative mx-auto max-w-[1120px] px-4 pt-2 pb-10 @4xl:px-8 @4xl:pt-8'>
        <h1 className='mb-4 text-[26px] leading-8 font-semibold text-white @4xl:mb-6 @4xl:text-[28px] @4xl:text-(--g-text)'>
          Happy {day}, {player?.firstName}
        </h1>
        {setup?.suspended && (
          <div className='mb-4'>
            <SettleNote />
          </div>
        )}
        <div className='grid gap-6 @5xl:grid-cols-[minmax(0,1fr)_340px]'>
          <div className='min-w-0'>
            {run && <UpNext run={run} />}
            <Title>Things to do</Title>
            {todos.length ? (
              <div className='space-y-2.5'>
                {todos.map(({ key, ...todo }) => (
                  <Task key={key} {...todo} />
                ))}
              </div>
            ) : (
              <Note>You’re all caught up.</Note>
            )}
          </div>
          <div className='space-y-4'>
            <Card className='px-5 py-2'>
              <Facts
                rows={[
                  [
                    'Team',
                    <To key='t' to='/people'>
                      {plural(team.length, 'person', 'people')}
                    </To>
                  ],
                  ['Cost of your team', `${usd(Math.round(yearly / 1200) * 100)} a month`],
                  setup && ['Payroll', setup.autopilot ? 'Runs on its own' : 'You run it']
                ]}
              />
            </Card>
            <Card className='p-5'>
              <h2 className='text-[16px] font-semibold'>Who’s out</h2>
              {away.length ? (
                <ul className='mt-2 space-y-3'>
                  {away.slice(0, 6).map(({ e, t }) => (
                    <li key={t.id} className='flex items-center gap-3 text-[14px] leading-5'>
                      <Head id={e.actorId} size={36} />
                      <span>
                        <b className='block font-semibold'>{nameOf(e.actorId)}</b>
                        <span className='text-(--g-soft)'>
                          {t.from <= today ? `Out until ${dayOf(t.to)}` : spanOf(t)} ·{' '}
                          {t.kind === 'sick' ? 'Sick' : t.kind === 'vacation' ? 'Vacation' : 'Other'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className='mt-1 text-[14px] leading-5 text-(--g-soft)'>Nobody has time off planned.</p>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The next payday, as a card with a way to run it. */
export function UpNext({ run }: { run: PayrollRun }): React.JSX.Element {
  const now = useNow(MINUTE);
  const { navigate } = useNav();
  useEmployees();
  const setup = payroll.use((s) => s.setup);
  const rows = draftRows(run);
  const left = run.deadline - now;
  const days = Math.ceil(left / DAY);
  return (
    <Card className='overflow-hidden'>
      <div className='p-5'>
        <span
          className={`inline-flex h-6 items-center rounded-full border px-2.5 text-[12px] font-semibold ${left < DAY ? 'border-(--g-red) text-(--g-red)' : 'border-[#1b6fc2] text-[#1b5e9e]'}`}
        >
          {setup?.autopilot
            ? 'Autopilot'
            : left < HOUR
              ? 'Due now'
              : left < DAY
                ? `Due in ${plural(Math.floor(left / HOUR), 'hour')}`
                : `Due in ${plural(days, 'day')}`}
        </span>
        <h2 className='mt-3 text-[20px] leading-7 font-semibold'>Biweekly payroll</h2>
        <p className='mt-1 text-[15px] leading-6 text-(--g-soft)'>
          {spanOf(run)}
          <br />
          Payday: {dayOf(run.payday, { weekday: true })}
        </p>
      </div>
      <div className='flex items-center gap-3 border-t border-(--g-line) px-5 py-4'>
        <span className='flex -space-x-2'>
          {rows.slice(0, 4).map((r) => (
            <Face key={r.employeeId} id={r.employeeId} />
          ))}
        </span>
        <span className='min-w-0 flex-1 text-[14px] text-(--g-soft)'>
          {rows.length > 4
            ? `+${rows.length - 4}`
            : rows.length
              ? usd(totalsOf(rows).debitCents)
              : 'Nobody to pay in this period'}
        </span>
        <Btn onClick={() => navigate(`/payrolls/${run.id}`)}>{rows.length ? 'Run' : 'View'}</Btn>
      </div>
    </Card>
  );
}
function Face({ id }: { id: string }): React.JSX.Element | null {
  const e = useEmployees().find((x) => x.id === id);
  return e ? (
    <span className='rounded-full ring-2 ring-white'>
      <Head id={e.actorId} size={34} />
    </span>
  ) : null;
}
