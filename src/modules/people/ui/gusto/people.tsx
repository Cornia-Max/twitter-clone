import { useState } from 'react';
import cn from 'clsx';
import { Lock } from 'lucide-react';
import { openApp } from '@/os/api';
import { plural, shortDate } from '@/ui/format';
import { getActor } from '@/world/actors';
import { companies, useCompany, useEmployees } from '@/world/company';
import { usePlayer } from '@/world/player';
import { changeSetup, PLANS } from '../../engine/payroll';
import { hiring, nameOf, payroll, staff } from '../../engine/state';
import { usd } from '../../engine/words';
import { Btn, Card, Head, lastFirst, Nothing, Page, Pill, Tabs, To, useNav } from './kit';
import type { Employee } from '@/contracts/company';

type View = 'active' | 'org-chart' | 'dismissed';
export function People({ view }: { view?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const at: View = view === 'org-chart' || view === 'dismissed' ? view : 'active';
  return (
    <Page
      wide
      title='People'
      action={<Btn onClick={() => openApp('linkedin', '/hiring/new')}>Hire somebody</Btn>}
    >
      <Tabs
        value={at}
        options={[
          ['active', 'Active'],
          ['org-chart', 'Org chart'],
          ['dismissed', 'Dismissed']
        ]}
        onChange={(v) => navigate(v === 'active' ? '/people' : `/people/${v}`, { replace: true })}
      />
      {at === 'active' ? (
        <Active />
      ) : at === 'org-chart' ? (
        <Paid what='The org chart'>{<OrgChart />}</Paid>
      ) : (
        <Dismissed />
      )}
    </Page>
  );
}

/** Parts of the product that only the bigger plan has. */
export function Paid({ what, children }: { what: string; children: React.ReactNode }): React.JSX.Element {
  const plan = payroll.use((s) => s.setup?.plan);
  const { personCents, baseCents } = PLANS.plus;
  if (plan === 'plus') return <>{children}</>;
  return (
    <Card className='flex flex-col items-center px-6 py-12 text-center'>
      <Lock size={28} className='text-(--g-teal)' />
      <h2 className='mt-3 text-[18px] font-semibold'>{what} is part of Plus</h2>
      <p className='mt-1.5 max-w-[48ch] text-[15px] leading-6 text-(--g-soft)'>
        Plus costs {usd(baseCents)} a month and {usd(personCents)} per person, from your next bill on.
      </p>
      <Btn className='mt-4' onClick={() => changeSetup({ plan: 'plus' })}>
        Switch to Plus
      </Btn>
    </Card>
  );
}

const TH =
  'border-b border-(--g-edge) bg-(--g-box) px-4 py-3 text-left text-[14px] font-semibold text-(--g-soft)';
const TD = 'border-b border-(--g-line) px-4 py-3 align-middle';

function Active(): React.JSX.Element {
  const { navigate } = useNav();
  const team = useEmployees();
  const files = staff.use((s) => s.files);
  const coming = hiring.use((s) =>
    Object.values(s.candidates).filter(
      (c) =>
        c.offer?.status === 'accepted' &&
        !Object.values(companies.get().employees).some((e) => e.actorId === c.actorId)
    )
  );
  if (!team.length && !coming.length)
    return (
      <Nothing
        title='Nobody works here yet'
        text='Post a job on LinkedIn, talk to people and make an offer. On the first day they are added here, and to the next payroll.'
      >
        <Btn onClick={() => openApp('linkedin', '/hiring/new')}>Post a job</Btn>
      </Nothing>
    );
  return (
    <div className='overflow-x-auto'>
      <table className='w-full min-w-[320px] border-collapse text-[15px] leading-5'>
        <thead>
          <tr>
            <th className={TH}>Name</th>
            <th className={cn(TH, 'hidden @3xl:table-cell')}>Department</th>
            <th className={cn(TH, 'hidden @4xl:table-cell')}>Location</th>
            <th className={cn(TH, 'hidden @2xl:table-cell')}>Started</th>
            <th className={TH}>Status</th>
          </tr>
        </thead>
        <tbody>
          {team.map((e) => {
            const file = files[e.id];
            return (
              <tr
                key={e.id}
                className='cursor-pointer hover:bg-[#f9fdfc]'
                onClick={() => navigate(`/people/${e.id}`)}
              >
                <td className={TD}>
                  <span className='flex items-center gap-3'>
                    <Head id={e.actorId} size={40} />
                    <span className='min-w-0'>
                      <To to={`/people/${e.id}`}>{lastFirst(nameOf(e.actorId))}</To>
                      <span className='mt-0.5 block text-[14px] text-(--g-soft)'>{e.title}</span>
                    </span>
                  </span>
                </td>
                <td className={cn(TD, 'hidden @3xl:table-cell')}>{e.department}</td>
                <td className={cn(TD, 'hidden text-(--g-soft) @4xl:table-cell')}>
                  {getActor(e.actorId)?.location ?? 'Not given'}
                </td>
                <td className={cn(TD, 'hidden text-(--g-soft) @2xl:table-cell')}>{shortDate(e.startsAt)}</td>
                <td className={TD}>
                  {file?.notice ? (
                    <Pill tone='warn'>Leaving</Pill>
                  ) : e.status === 'on_leave' ? (
                    <Pill tone='blue'>On leave</Pill>
                  ) : file?.contractor ? (
                    <Pill>Contractor</Pill>
                  ) : (
                    <Pill tone='good'>Active</Pill>
                  )}
                </td>
              </tr>
            );
          })}
          {coming.map((c) => (
            <tr key={c.id}>
              <td className={TD}>
                <span className='flex items-center gap-3'>
                  <Head id={c.actorId} size={40} />
                  <span>
                    <b className='font-semibold'>{lastFirst(nameOf(c.actorId))}</b>
                    <span className='mt-0.5 block text-[14px] text-(--g-soft)'>
                      {hiring.get().jobs[c.jobId]?.title}
                    </span>
                  </span>
                </span>
              </td>
              <td className={cn(TD, 'hidden @3xl:table-cell')}>{hiring.get().jobs[c.jobId]?.department}</td>
              <td className={cn(TD, 'hidden text-(--g-soft) @4xl:table-cell')}>
                {getActor(c.actorId)?.location}
              </td>
              <td className={cn(TD, 'hidden text-(--g-soft) @2xl:table-cell')}>
                {shortDate(c.offer!.startsAt)}
              </td>
              <td className={TD}>
                <Pill tone='blue'>Starts {shortDate(c.offer!.startsAt)}</Pill>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Dismissed(): React.JSX.Element {
  const company = useCompany();
  const gone = companies.use((s) =>
    Object.values(s.employees)
      .filter((e) => e.endedAt)
      .sort((a, b) => b.endedAt! - a.endedAt!)
  );
  if (!gone.length)
    return (
      <Nothing
        title='Nobody has left'
        text={`Everybody who ever started at ${company?.name} is still here.`}
      />
    );
  return (
    <ul className='divide-y divide-(--g-line) border-y border-(--g-line)'>
      {gone.map((e) => (
        <li key={e.id} className='flex items-center gap-3 py-3 text-[15px] leading-5'>
          <Head id={e.actorId} size={40} />
          <span className='min-w-0 flex-1'>
            <To to={`/people/${e.id}`}>{lastFirst(nameOf(e.actorId))}</To>
            <span className='mt-0.5 block text-[14px] text-(--g-soft)'>{e.title}</span>
          </span>
          <span className='text-right text-[14px] text-(--g-soft)'>
            {e.status === 'fired' ? 'Dismissed' : 'Resigned'}
            <br />
            {shortDate(e.endedAt!)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function OrgChart(): React.JSX.Element {
  const team = useEmployees();
  const files = staff.use((s) => s.files);
  const player = usePlayer();
  const company = useCompany();
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const under = (id?: string): Employee[] =>
    team.filter((e) => {
      const boss = files[e.id]?.managerId;
      return team.some((o) => o.id === boss) ? boss === id : !id;
    });
  const branch = (id?: string): React.JSX.Element | null => {
    const list = under(id);
    if (!list.length) return null;
    return (
      <ul className='ml-5 border-l-2 border-(--g-line) @3xl:ml-8'>
        {list.map((e) => {
          const reports = under(e.id).length;
          return (
            <li key={e.id} className='relative pt-3 pl-5 @3xl:pl-8'>
              <span aria-hidden className='absolute top-9 left-0 h-0.5 w-5 bg-(--g-line) @3xl:w-8' />
              <Card className='flex max-w-[380px] items-center gap-3 px-3 py-2.5 text-[15px] leading-5'>
                <Head id={e.actorId} size={40} />
                <span className='min-w-0 flex-1'>
                  <To to={`/people/${e.id}`} className='block truncate font-semibold hover:text-(--g-teal)'>
                    {nameOf(e.actorId)}
                  </To>
                  <span className='block truncate text-[14px] text-(--g-soft)'>{e.title}</span>
                </span>
                {reports > 0 && (
                  <button
                    type='button'
                    aria-expanded={!closed[e.id]}
                    aria-label={`${plural(reports, 'report')} of ${nameOf(e.actorId)}`}
                    className='h-7 rounded-full border border-(--g-edge) px-2.5 text-[13px] font-semibold'
                    onClick={() => setClosed((c) => ({ ...c, [e.id]: !c[e.id] }))}
                  >
                    {closed[e.id] ? '+' : ''}
                    {reports}
                  </button>
                )}
              </Card>
              {!closed[e.id] && branch(e.id)}
            </li>
          );
        })}
      </ul>
    );
  };
  return (
    <div className='pb-6'>
      <div className='flex max-w-[380px] items-center gap-3 rounded-md bg-(--g-deep) px-4 py-3 text-[15px] leading-5 text-white'>
        <span className='min-w-0'>
          <b className='block font-semibold'>
            {player?.firstName} {player?.lastName}
          </b>
          <span className='text-[14px] opacity-80'>Founder, {company?.name}</span>
        </span>
      </div>
      {branch() ?? <p className='mt-4 text-[15px] text-(--g-soft)'>Whoever you hire appears below you.</p>}
      {team.length > 0 && (
        <p className='mt-5 text-[14px] text-(--g-soft)'>Set a manager on the page of a person.</p>
      )}
    </div>
  );
}
