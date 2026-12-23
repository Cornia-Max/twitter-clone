import { useEffect, useState } from 'react';
import cn from 'clsx';
import { MessageSquareText, Paperclip } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, toast } from '@/os/api';
import { plural, shortDate } from '@/ui/format';
import { FileChip } from '@/ui/media';
import { getActor, useActor } from '@/world/actors';
import { companies, useCompany, useEmployees } from '@/world/company';
import { shareOf } from '../../engine/captable';
import { DEPARTMENTS } from '../../engine/jobs';
import { moraleAt } from '../../engine/morale';
import { loadedCost } from '../../engine/pay';
import { isUnpaid, payBonus, yearToDate } from '../../engine/payroll';
import { whenText } from '../../engine/situation';
import {
  ALLOWANCE,
  changePay,
  changeRole,
  daysOff,
  decideLeave,
  giveReview,
  letGo,
  moodWord,
  refuseRaise,
  restingFor,
  setManager,
  usedHours
} from '../../engine/staff';
import { isEmployed, nameOf, payroll, staff, work } from '../../engine/state';
import { assign, clarify, drop, progressOf } from '../../engine/tasks';
import { usd } from '../../engine/words';
import { dayAt } from '../../engine/worktime';
import {
  amount,
  Btn,
  Card,
  dayOf,
  Facts,
  Head,
  Input,
  Modal,
  Note,
  Nothing,
  Page,
  Pick,
  Pill,
  Problem,
  spanOf,
  Text,
  Title,
  To,
  useNav
} from './kit';
import { Paid } from './people';
import type { Employee } from '@/contracts/company';
import type { WorkItem } from '@/contracts/workforce';
import type { StaffFile } from '../../engine/types';

const PAGES = [
  ['', 'Overview'],
  ['work', 'Work'],
  ['pay', 'Pay'],
  ['time-off', 'Time off'],
  ['performance', 'Performance']
] as const;

export function Person({ id, section = '' }: { id: string; section?: string }): React.JSX.Element {
  const e = companies.use((s) => s.employees[id]);
  const file = staff.use((s) => s.files[id]);
  const { navigate } = useNav();
  const actor = useActor(e?.actorId);
  if (!e || !file)
    return (
      <Page title='People' up={{ to: '/people', label: 'People' }}>
        <Nothing title='This person is not in your company' />
      </Page>
    );
  const here: boolean = isEmployed(e);
  return (
    <Page wide title='' up={{ to: '/people', label: 'People' }}>
      <div className='-mt-4 mb-6 flex flex-wrap items-center gap-4'>
        <Head id={e.actorId} size={72} />
        <div className='min-w-0 flex-1'>
          <h1 className='text-[26px] leading-8 font-semibold'>{actor?.name}</h1>
          <p className='text-[15px] leading-6 text-(--g-soft)'>
            {e.title} · {e.department}
          </p>
        </div>
        {!here && <Pill tone='bad'>{e.status === 'fired' ? 'Dismissed' : 'Resigned'}</Pill>}
        {here && (
          <Btn look='line' onClick={() => openApp('linkedin', `/messaging/${e.actorId}`)}>
            <MessageSquareText size={18} /> Message
          </Btn>
        )}
      </div>
      <div className='grid gap-6 @3xl:grid-cols-[180px_minmax(0,1fr)] @4xl:gap-10'>
        <nav
          aria-label='About this person'
          className='flex gap-5 overflow-x-auto border-b border-(--g-line) [scrollbar-width:none] @3xl:flex-col @3xl:gap-0 @3xl:border-0'
        >
          {PAGES.map(([key, label]) => (
            <button
              key={key}
              type='button'
              aria-current={section === key ? 'page' : undefined}
              onClick={() => navigate(`/people/${id}${key && `/${key}`}`, { replace: true })}
              className={cn(
                '-mb-px h-11 shrink-0 border-b-[3px] text-left text-[15px] @3xl:mb-0 @3xl:h-9 @3xl:border-b-0 @3xl:border-l-[3px] @3xl:pl-4',
                section === key
                  ? 'border-(--g-teal) font-semibold text-(--g-teal)'
                  : 'border-transparent text-(--g-soft) hover:text-(--g-text) @3xl:border-(--g-line)'
              )}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className='min-w-0'>
          {section === 'work' ? (
            <Tasks e={e} />
          ) : section === 'pay' ? (
            <Compensation e={e} file={file} />
          ) : section === 'time-off' ? (
            <Leave e={e} file={file} />
          ) : section === 'performance' ? (
            <Paid what='Performance'>
              <Performance e={e} file={file} />
            </Paid>
          ) : (
            <Overview e={e} file={file} />
          )}
        </div>
      </div>
    </Page>
  );
}

function Overview({ e, file }: { e: Employee; file: StaffFile }): React.JSX.Element {
  const [open, setOpen] = useState<'role' | 'dismiss'>();
  const team = useEmployees();
  const actor = getActor(e.actorId);
  const boss = team.find(({ id }) => id === file.managerId);
  const files = staff.use((s) => s.files);
  const reports = team.filter((o) => files[o.id]?.managerId === e.id);
  const here: boolean = isEmployed(e);
  const name = nameOf(e.actorId).split(' ')[0];
  return (
    <>
      {file.notice && here && (
        <Note
          tone='warn'
          action={
            <Btn look='line' onClick={() => openApp('linkedin', `/messaging/${e.actorId}`)}>
              Talk to {name}
            </Btn>
          }
        >
          <b className='font-semibold'>{name} has given notice.</b> Last day: {whenText(file.notice.until)}.{' '}
          {file.notice.reason}
        </Note>
      )}
      <Title
        action={
          here && (
            <Btn look='link' onClick={() => setOpen('role')}>
              Edit
            </Btn>
          )
        }
      >
        Role
      </Title>
      <Facts
        rows={[
          ['Job title', e.title],
          ['Department', e.department],
          [
            'Manager',
            boss ? (
              <To key='b' to={`/people/${boss.id}`}>
                {nameOf(boss.actorId)}
              </To>
            ) : (
              'You'
            )
          ],
          reports.length > 0 && ['Direct reports', reports.map((r) => nameOf(r.actorId)).join(', ')],
          ['Work email', actor?.handles.email ?? 'None'],
          ['Start date', shortDate(e.startsAt)],
          e.endedAt !== undefined && ['Last day', shortDate(e.endedAt)],
          ['Type', file.contractor ? 'Contractor abroad, paid without withholding' : 'Full-time, salaried']
        ]}
      />
      <Accounts e={e} here={here} />
      <Title>Personal</Title>
      <Facts
        rows={[
          ['Lives in', actor?.location ?? 'Not given'],
          !file.contractor && ['Payroll taxes in', file.state || 'No state income tax'],
          [
            'Skills',
            Object.entries(e.skills)
              .filter(([, v]) => v > 0.3)
              .sort((a, b) => b[1] - a[1])
              .map(([k]) => k.replaceAll('-', ' '))
              .join(', ') || e.title
          ]
        ]}
      />
      {here && (
        <Btn look='link' className='mt-6 text-(--g-red)!' onClick={() => setOpen('dismiss')}>
          Dismiss {name}
        </Btn>
      )}
      <RoleDialog e={e} file={file} open={open === 'role'} onClose={() => setOpen(undefined)} />
      <DismissDialog e={e} open={open === 'dismiss'} onClose={() => setOpen(undefined)} />
    </>
  );
}

/** What somebody can still get into, and whether they would notice a false mail. Both come from who guards the company. */
function Accounts({ e, here }: { e: Employee; here: boolean }): React.JSX.Element | null {
  const id = here ? `careless_staff:${e.actorId}` : `former_access:${e.id}`;
  const [found, setFound] = useState<{ id: string; open: boolean }>();
  const [done, setDone] = useState('');
  useEffect(() => {
    let alive = true;
    void tryService('security')
      ?.posture()
      .then((list) => alive && setFound({ id, open: list.some((o) => o.id === id) }));
    return () => {
      alive = false;
    };
  }, [id]);
  if (!found?.open || found.id !== id) return null;
  const name = nameOf(e.actorId).split(' ')[0];
  return (
    <Note
      tone={done ? 'plain' : 'warn'}
      action={
        !done && (
          <Btn
            look='line'
            onClick={() =>
              void tryService('security')
                ?.secure(id)
                .then(({ text }) => setDone(text))
            }
          >
            {here ? 'Assign training' : 'Close accounts'}
          </Btn>
        )
      }
    >
      {done ||
        (here
          ? `${name} has not done the training on phishing and payment fraud.`
          : `${name} can still sign in to the accounts of the company.`)}
    </Note>
  );
}

function RoleDialog({
  e,
  file,
  open,
  onClose
}: {
  e: Employee;
  file: StaffFile;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const team = useEmployees();
  const [title, setTitle] = useState(e.title);
  const [department, setDepartment] = useState(e.department);
  const [boss, setBoss] = useState(file.managerId ?? '');
  return (
    <Modal
      open={open}
      onClose={onClose}
      title='Edit role'
      footer={
        <Btn
          disabled={!title.trim()}
          onClick={() => {
            if (title.trim() !== e.title || department !== e.department) changeRole(e.id, title, department);
            setManager(e.id, boss || undefined);
            onClose();
          }}
        >
          Save
        </Btn>
      }
    >
      <Input
        label='Job title'
        value={title}
        maxLength={80}
        onChange={({ target }) => setTitle(target.value)}
      />
      <Pick label='Department' value={department} onChange={({ target }) => setDepartment(target.value)}>
        {[...new Set([e.department, ...DEPARTMENTS])].map((d) => (
          <option key={d}>{d}</option>
        ))}
      </Pick>
      <Pick label='Manager' value={boss} onChange={({ target }) => setBoss(target.value)}>
        <option value=''>You</option>
        {team
          .filter(({ id }) => id !== e.id)
          .map((o) => (
            <option key={o.id} value={o.id}>
              {nameOf(o.actorId)}, {o.title}
            </option>
          ))}
      </Pick>
    </Modal>
  );
}
function DismissDialog({
  e,
  open,
  onClose
}: {
  e: Employee;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [reason, setReason] = useState('');
  const [weeks, setWeeks] = useState(4);
  const [sure, setSure] = useState(false);
  const name = nameOf(e.actorId);
  const { navigate } = useNav();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Dismiss ${name}`}
      footer={
        <>
          <Btn look='line' onClick={onClose}>
            Cancel
          </Btn>
          <Btn
            look='danger'
            disabled={!sure || !reason.trim()}
            onClick={() => {
              letGo(e.id, reason, weeks);
              onClose();
              toast(`${name} no longer works for you.`);
              navigate('/people', { replace: true });
            }}
          >
            Dismiss
          </Btn>
        </>
      }
    >
      <Text
        label='Reason'
        maxLength={600}
        placeholder='What you will tell them'
        value={reason}
        onChange={({ target }) => setReason(target.value)}
      />
      <Pick
        label='Severance'
        value={weeks}
        hint={
          weeks
            ? `${usd(Math.round((e.salaryCents / 52) * weeks))} on top of the pay up to today.`
            : 'Only the pay up to today, as the law asks for.'
        }
        onChange={({ target }) => setWeeks(Number(target.value))}
      >
        {[0, 2, 4, 8, 12, 16].map((w) => (
          <option key={w} value={w}>
            {w ? `${w} weeks of pay` : 'None'}
          </option>
        ))}
      </Pick>
      <label className='flex items-start gap-3 text-[15px] leading-6'>
        <input
          type='checkbox'
          checked={sure}
          className='mt-1 size-4 accent-(--g-teal)'
          onChange={({ target }) => setSure(target.checked)}
        />
        Today is the last day. The final pay is taken from the bank now, and this cannot be undone.
      </label>
    </Modal>
  );
}

/* ---------------------------------------------------------- work -------------------------------------------------- */

const STATE: Record<WorkItem['status'], [string, 'blue' | 'good' | 'warn' | 'plain']> = {
  doing: ['Working on it', 'blue'],
  done: ['Done', 'good'],
  blocked: ['Has a question', 'warn'],
  dropped: ['Stopped', 'plain']
};
function Tasks({ e }: { e: Employee }): React.JSX.Element {
  const items = work.use((s) => s.items.filter((w) => w.employeeId === e.id).reverse());
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');
  const name = nameOf(e.actorId).split(' ')[0];
  return (
    <>
      {isEmployed(e) && (
        <form
          className='space-y-3 rounded-md border border-(--g-line) p-4'
          onSubmit={(event) => {
            event.preventDefault();
            assign(e.id, { title, detail });
            setTitle('');
            setDetail('');
          }}
        >
          <Input
            label={`What should ${name} do?`}
            maxLength={140}
            placeholder='Clean the support tickets export'
            value={title}
            onChange={({ target }) => setTitle(target.value)}
          />
          <Text
            label='Details'
            maxLength={6000}
            rows={3}
            placeholder='Where the files are, what good looks like, when you need it'
            value={detail}
            onChange={({ target }) => setDetail(target.value)}
          />
          <div className='flex justify-end'>
            <Btn type='submit' disabled={!title.trim()}>
              Assign
            </Btn>
          </div>
        </form>
      )}
      <Title>Assignments</Title>
      {!items.length && (
        <p className='text-[15px] leading-6 text-(--g-soft)'>
          Nothing yet. You can also hand out work by email, in Discord or in LinkedIn messages.
        </p>
      )}
      <ul className='space-y-3'>
        {items.map((w) => (
          <Assignment key={w.id} w={w} />
        ))}
      </ul>
    </>
  );
}
function Assignment({ w }: { w: WorkItem }): React.JSX.Element {
  const now = useNow(MINUTE);
  const [answer, setAnswer] = useState('');
  const [word, tone] = STATE[w.status];
  const open = w.status === 'doing' || w.status === 'blocked';
  return (
    <li>
      <Card className='p-4 text-[15px] leading-6'>
        <div className='flex items-start justify-between gap-3'>
          <b className='font-semibold'>{w.title}</b>
          <Pill tone={tone}>
            {w.status === 'doing' && !(w.startedAt && w.startedAt <= now) ? 'Not started' : word}
          </Pill>
        </div>
        {w.detail && <p className='mt-1 line-clamp-4 whitespace-pre-wrap text-(--g-soft)'>{w.detail}</p>}
        {w.status === 'doing' && (
          <>
            <div
              role='progressbar'
              aria-valuenow={Math.round(progressOf(w, now) * 100)}
              className='mt-3 h-2 overflow-hidden rounded-full bg-[#cfe9e7]'
            >
              <div
                className='h-full rounded-full bg-(--g-deep)'
                style={{ width: `${progressOf(w, now) * 100}%` }}
              />
            </div>
            <p className='mt-1.5 text-[14px] text-(--g-soft)'>
              {w.startedAt && w.startedAt > now
                ? `Starts ${whenText(w.startedAt)}`
                : w.startedAt
                  ? `${w.hours ? `About ${plural(Math.round(w.hours), 'hour')} of work. ` : ''}Ready ${whenText(w.dueAt)}`
                  : 'Gets to it during working hours'}
            </p>
          </>
        )}
        {w.result && <p className='mt-3 rounded-md bg-(--g-box) px-3 py-2 whitespace-pre-wrap'>{w.result}</p>}
        {!!w.files?.length && (
          <p className='mt-3 flex flex-wrap items-center gap-2'>
            <Paperclip size={16} className='text-(--g-soft)' />
            {w.files.map((f) => (
              <FileChip
                key={f.url}
                item={{ id: f.url, kind: 'file', url: f.url, name: f.name, provenance: 'fictional' }}
              />
            ))}
          </p>
        )}
        {w.status === 'blocked' && (
          <form
            className='mt-3 flex flex-wrap items-end gap-2'
            onSubmit={(event) => {
              event.preventDefault();
              clarify(w.id, answer);
              setAnswer('');
            }}
          >
            <div className='min-w-0 flex-1 basis-56'>
              <Input label='Your answer' value={answer} onChange={({ target }) => setAnswer(target.value)} />
            </div>
            <Btn type='submit' disabled={!answer.trim()}>
              Send
            </Btn>
          </form>
        )}
        <p className='mt-3 flex items-center justify-between text-[13px] text-(--g-soft)'>
          <span>
            {shortDate(w.createdAt)}
            {w.doneAt ? `, finished ${shortDate(w.doneAt)}` : ''}
          </span>
          {open && (
            <button
              type='button'
              className='font-semibold underline underline-offset-3 hover:text-(--g-red)'
              onClick={() => drop(w.id)}
            >
              Stop this
            </button>
          )}
        </p>
      </Card>
    </li>
  );
}

/* ----------------------------------------------------------- pay -------------------------------------------------- */

function Compensation({ e, file }: { e: Employee; file: StaffFile }): React.JSX.Element {
  const [open, setOpen] = useState<'pay' | 'bonus'>();
  const company = useCompany();
  const now = useNow(MINUTE);
  const runs = payroll.use((s) =>
    s.runs.filter((r) => r.rows.some((row) => row.employeeId === e.id) && r.status !== 'open').reverse()
  );
  const year = String(dayAt(now).year);
  const ytd = yearToDate(e.id, `${year}-12-31`);
  const first = nameOf(e.actorId).split(' ')[0];
  const part = company ? shareOf(company.holders, nameOf(e.actorId)) : 0;
  return (
    <>
      {file.request && isEmployed(e) && (
        <div className='mb-6'>
          <Note
            tone='warn'
            action={
              <span className='flex gap-2'>
                <Btn look='line' onClick={() => refuseRaise(e.id)}>
                  Refuse
                </Btn>
                <Btn onClick={() => changePay(e.id, file.request!.cents, 'raise')}>Agree</Btn>
              </span>
            }
          >
            <b className='font-semibold'>
              {first} asks for {usd(file.request.cents)} a year.
            </b>{' '}
            {file.request.text}
          </Note>
        </div>
      )}
      <Title
        action={
          isEmployed(e) && (
            <span className='flex gap-3'>
              <Btn look='link' onClick={() => setOpen('bonus')}>
                Pay a bonus
              </Btn>
              <Btn look='link' onClick={() => setOpen('pay')}>
                Change salary
              </Btn>
            </span>
          )
        }
      >
        Compensation
      </Title>
      <Facts
        rows={[
          ['Salary', `${usd(e.salaryCents)} a year`],
          ['Every two weeks', usd(Math.round(e.salaryCents / 26))],
          !file.contractor && [
            'Costs you, with taxes and benefits',
            `about ${usd(Math.round(loadedCost(e.salaryCents) / 100) * 100)} a year`
          ],
          e.equityBps > 0 && [
            'Options',
            `${(e.equityBps / 100).toFixed(2)}% granted${part ? `, ${(part * 100).toFixed(2)}% of the company today` : ''}`
          ],
          [`Paid in ${year}`, `${usd(ytd.grossCents)} before taxes, ${usd(ytd.netCents)} after`]
        ]}
      />
      {file.raises.length > 0 && (
        <>
          <Title>Changes</Title>
          <Facts
            rows={[...file.raises]
              .reverse()
              .map((r) => [shortDate(r.at), `${usd(r.fromCents)} to ${usd(r.toCents)}`])}
          />
        </>
      )}
      <Title>Paychecks</Title>
      {runs.length ? (
        <Facts
          rows={runs.map((r) => {
            const row = r.rows.find((x) => x.employeeId === e.id)!;
            return [
              <To key='p' to={`/payrolls/${r.id}/${e.id}`}>
                {dayOf(r.payday, { year: true })}
              </To>,
              isUnpaid(r) ? (
                <Pill key='o' tone='bad'>
                  Not paid
                </Pill>
              ) : (
                usd(row.netCents)
              )
            ];
          })}
        />
      ) : (
        <p className='text-[15px] text-(--g-soft)'>No paycheck yet.</p>
      )}
      <PayDialog e={e} open={open === 'pay'} onClose={() => setOpen(undefined)} />
      <BonusDialog e={e} open={open === 'bonus'} onClose={() => setOpen(undefined)} />
    </>
  );
}
function PayDialog({
  e,
  open,
  onClose
}: {
  e: Employee;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState(String(Math.round(e.salaryCents / 100)));
  const cents = amount(text);
  const change = cents / e.salaryCents - 1;
  const wrong =
    cents < 1_500_000
      ? 'That is below the minimum wage.'
      : cents > 500_000_000
        ? 'That is more than any payroll accepts.'
        : '';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title='Change salary'
      footer={
        <Btn
          disabled={!!wrong || cents === e.salaryCents}
          onClick={() => {
            toast(changePay(e.id, cents));
            onClose();
          }}
        >
          Save
        </Btn>
      }
    >
      <Input
        label='Yearly salary ($)'
        inputMode='numeric'
        value={text}
        onChange={({ target }) => setText(target.value)}
      />
      <Problem>{wrong}</Problem>
      {!wrong && change !== 0 && (
        <Note tone={change < 0 ? 'warn' : 'plain'}>
          {change > 0
            ? `${(change * 100).toFixed(1)}% more.`
            : `${(-change * 100).toFixed(1)}% less. People take a cut badly, and most start looking around.`}{' '}
          It counts from the pay period that is open now.
        </Note>
      )}
    </Modal>
  );
}
function BonusDialog({
  e,
  open,
  onClose
}: {
  e: Employee;
  open: boolean;
  onClose: () => void;
}): React.JSX.Element {
  const [text, setText] = useState('');
  const [why, setWhy] = useState('');
  const [problem, setProblem] = useState('');
  const cents = amount(text);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title='Pay a bonus'
      footer={
        <Btn
          disabled={cents <= 0}
          onClick={() => {
            const result = payBonus(e.id, cents, why);
            if (!result.ok) return setProblem(result.message);
            toast(`${usd(cents)} for ${nameOf(e.actorId)}, on the account in two banking days.`);
            onClose();
          }}
        >
          Pay
        </Btn>
      }
    >
      <Input
        label='Amount before taxes ($)'
        inputMode='numeric'
        placeholder='5,000'
        value={text}
        onChange={({ target }) => (setText(target.value), setProblem(''))}
      />
      <Input label='What for?' maxLength={160} value={why} onChange={({ target }) => setWhy(target.value)} />
      <Problem>{problem}</Problem>
    </Modal>
  );
}

/* --------------------------------------------------------- the rest ----------------------------------------------- */

function Leave({ e, file }: { e: Employee; file: StaffFile }): React.JSX.Element {
  const year = dayAt(useNow(MINUTE)).year;
  return (
    <>
      <Title>Balance {year}</Title>
      <Facts
        rows={(['vacation', 'sick'] as const).map((kind) => {
          const used = usedHours(file, kind, year);
          return [
            kind === 'sick' ? 'Sick leave' : 'Vacation',
            `${Math.max(0, ALLOWANCE[kind] - used)} of ${ALLOWANCE[kind]} hours left`
          ];
        })}
      />
      <Title>Requests</Title>
      {!file.timeOff.length && <p className='text-[15px] text-(--g-soft)'>No time off so far.</p>}
      <ul className='divide-y divide-(--g-line)'>
        {[...file.timeOff].reverse().map((t) => (
          <LeaveRow key={t.id} e={e} t={t} />
        ))}
      </ul>
    </>
  );
}
export function LeaveRow({
  e,
  t,
  name
}: {
  e: Employee;
  t: StaffFile['timeOff'][number];
  name?: boolean;
}): React.JSX.Element {
  return (
    <li className='flex flex-wrap items-center gap-3 py-3 text-[15px] leading-6'>
      {name && <Head id={e.actorId} size={40} />}
      <span className='min-w-0 flex-1 basis-52'>
        {name ? (
          <To to={`/people/${e.id}/time-off`}>{nameOf(e.actorId)}</To>
        ) : (
          <b className='font-semibold'>{spanOf(t)}</b>
        )}
        <span className='block text-[14px] leading-5 text-(--g-soft)'>
          {name && `${spanOf(t)} · `}
          {t.kind === 'sick' ? 'Sick' : t.kind === 'vacation' ? 'Vacation' : 'Other'},{' '}
          {plural(daysOff(t), 'working day')}
          {t.note && ` · ${t.note}`}
        </span>
      </span>
      {t.status === 'requested' && isEmployed(e) ? (
        <span className='flex gap-2'>
          <Btn look='line' onClick={() => decideLeave(e.id, t.id, false)}>
            Decline
          </Btn>
          <Btn onClick={() => decideLeave(e.id, t.id, true)}>Approve</Btn>
        </span>
      ) : (
        <Pill tone={t.status === 'denied' ? 'bad' : t.status === 'requested' ? 'blue' : 'good'}>
          {{ requested: 'Requested', approved: 'Approved', denied: 'Declined', taken: 'Taken' }[t.status]}
        </Pill>
      )}
    </li>
  );
}

function Performance({ e, file }: { e: Employee; file: StaffFile }): React.JSX.Element {
  const now = useNow(MINUTE);
  const [text, setText] = useState('');
  const here: boolean = isEmployed(e);
  const mood = here ? moraleAt(file.mood, restingFor(e, now), now) : e.morale;
  const reasons = [...file.mood.shocks]
    .filter(({ by }) => Math.abs(by) >= 0.04)
    .sort((a, b) => b.at - a.at)
    .slice(0, 4);
  const done = work.use((s) => s.items.filter((w) => w.employeeId === e.id && w.status === 'done').length);
  return (
    <>
      <Title>Pulse</Title>
      <Card className='p-4'>
        <div className='flex items-center justify-between text-[15px]'>
          <b className='font-semibold'>{moodWord(mood)}</b>
          <span className='text-(--g-soft)'>{plural(done, 'assignment')} finished</span>
        </div>
        <div className='mt-2 h-2 rounded-full bg-[#e6e6e6]'>
          <div
            className={cn('h-full rounded-full', mood < 0.42 ? 'bg-(--g-coral)' : 'bg-(--g-teal)')}
            style={{ width: `${Math.max(4, mood * 100)}%` }}
          />
        </div>
        {reasons.length > 0 && (
          <ul className='mt-3 space-y-1 text-[14px] leading-5 text-(--g-soft)'>
            {reasons.map((r, i) => (
              <li key={i} className='flex justify-between gap-4'>
                <span>
                  {r.by > 0 ? 'Liked' : 'Disliked'}: {r.why}
                </span>
                <span className='shrink-0'>{shortDate(r.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {isEmployed(e) && (
        <>
          <Title>Write a review</Title>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              giveReview(e.id, text);
              setText('');
              toast('Review sent.');
            }}
          >
            <Text
              label='What goes well, and what should change?'
              maxLength={3000}
              value={text}
              onChange={({ target }) => setText(target.value)}
            />
            <div className='mt-3 flex justify-end'>
              <Btn type='submit' disabled={text.trim().length < 10}>
                Send review
              </Btn>
            </div>
          </form>
        </>
      )}
      {file.reviews.length > 0 && <Title>Reviews</Title>}
      <ul className='space-y-3'>
        {[...file.reviews].reverse().map((r) => (
          <li key={r.at}>
            <Card className='p-4 text-[15px] leading-6'>
              <p className='text-[13px] text-(--g-soft)'>{shortDate(r.at)}</p>
              <p className='whitespace-pre-wrap'>{r.text}</p>
              {r.answer && <p className='mt-2 rounded-md bg-(--g-box) px-3 py-2'>{r.answer}</p>}
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
