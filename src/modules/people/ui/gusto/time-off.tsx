import { useState } from 'react';
import { MINUTE, useNow } from '@/kernel/clock';
import { useEmployees } from '@/world/company';
import { ALLOWANCE, usedHours } from '../../engine/staff';
import { nameOf, staff } from '../../engine/state';
import { dayAt, dayKey } from '../../engine/worktime';
import { lastFirst, Page, Tabs, Title, To } from './kit';
import { Table } from './pay';
import { LeaveRow } from './person';

/** Requests, who is away, and how much everybody has left. */
export function TimeOff(): React.JSX.Element {
  const team = useEmployees();
  const files = staff.use((s) => s.files);
  const now = useNow(MINUTE);
  const [tab, setTab] = useState<'requests' | 'balances'>('requests');
  const today = dayKey(dayAt(now));
  const year = dayAt(now).year;
  const all = team.flatMap((e) => (files[e.id]?.timeOff ?? []).map((t) => ({ e, t })));
  const open = all.filter(({ t }) => t.status === 'requested');
  const coming = all
    .filter(({ t }) => (t.status === 'approved' || t.status === 'taken') && t.to >= today)
    .sort((a, b) => a.t.from.localeCompare(b.t.from));
  const past = all
    .filter(({ t }) => t.status === 'denied' || (t.status !== 'requested' && t.to < today))
    .sort((a, b) => b.t.from.localeCompare(a.t.from));
  const list = (rows: typeof all): React.JSX.Element => (
    <ul className='divide-y divide-(--g-line)'>
      {rows.map(({ e, t }) => (
        <LeaveRow key={t.id} e={e} t={t} name />
      ))}
    </ul>
  );
  return (
    <Page title='Time off'>
      <Tabs
        value={tab}
        options={[
          ['requests', 'Requests'],
          ['balances', 'Balances']
        ]}
        onChange={setTab}
      />
      {tab === 'balances' ? (
        team.length ? (
          <div className='overflow-x-auto'>
            <Table
              head={['Employees', 'Vacation left', 'Sick leave left']}
              rows={team.map((e) => [
                <To key='n' to={`/people/${e.id}/time-off`}>
                  {lastFirst(nameOf(e.actorId))}
                </To>,
                ...(['vacation', 'sick'] as const).map(
                  (kind) =>
                    `${Math.max(0, ALLOWANCE[kind] - (files[e.id] ? usedHours(files[e.id], kind, year) : 0))} hours`
                )
              ])}
            />
          </div>
        ) : (
          <p className='text-[15px] text-(--g-soft)'>Nobody works here yet.</p>
        )
      ) : (
        <>
          <Title>Waiting for you</Title>
          {open.length ? list(open) : <p className='text-[15px] text-(--g-soft)'>No open requests.</p>}
          <Title>Upcoming</Title>
          {coming.length ? (
            list(coming)
          ) : (
            <p className='text-[15px] text-(--g-soft)'>Nobody has time off planned.</p>
          )}
          {past.length > 0 && <Title>Earlier</Title>}
          {list(past.slice(0, 30))}
        </>
      )}
    </Page>
  );
}
