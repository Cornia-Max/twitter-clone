import { useState } from 'react';
import cn from 'clsx';
import { CalendarPlus } from 'lucide-react';
import { clock, DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { duration } from '@/ui/format';
import { usd } from '@/world/money';
import { compute, datacenter, useNodes, useSites, useWorkOrders } from '../../engine';
import { dateTime } from '../shared/labels';
import {
  Badge,
  Button,
  Cell,
  Empty,
  Field,
  Input,
  LinkButton,
  Modal,
  Note,
  Panel,
  Select,
  Table
} from './kit';
import { Pay } from './pay';
import type { Crew, Site, WorkOrder } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

const STATUS: Record<WorkOrder['status'], { label: string; colour: string }> = {
  open: { label: 'Nobody assigned', colour: '#f2495c' },
  waiting_part: { label: 'Waiting for part', colour: '#ff9830' },
  scheduled: { label: 'Scheduled', colour: '#5794f2' },
  in_progress: { label: 'In progress', colour: '#5794f2' },
  done: { label: 'Done', colour: '#73bf69' },
  canceled: { label: 'Canceled', colour: '#6e7079' }
};
const CREW: Record<Crew, string> = { self: 'You', team: 'Your team', contractor: 'Technician' };
const PART = { spares: 'from spares', warranty: 'under warranty', purchase: 'bought', none: '' };

const timing = (w: WorkOrder, now: number): string => {
  if (w.status === 'open')
    return now - w.createdAt < MINUTE ? 'reported just now' : `reported ${duration(now - w.createdAt)} ago`;
  if (w.status === 'waiting_part' && w.partAt) return `part arrives ${dateTime(w.partAt)}`;
  if (w.status === 'scheduled' && w.startsAt) return `starts ${dateTime(w.startsAt)}`;
  if (w.status === 'in_progress' && w.endsAt) return `done in ${duration(Math.max(0, w.endsAt - now))}`;
  return dateTime(w.endsAt ?? w.createdAt);
};

export function CrewPicker({
  siteId,
  value,
  onChange
}: {
  siteId: string;
  value: Crew;
  onChange: (crew: Crew) => void;
}): React.JSX.Element {
  return (
    <fieldset className='grid grid-cols-1 divide-y divide-[#2c2f36] rounded-[2px] border border-[#34363d]'>
      <legend className='mb-1 text-xs font-medium text-[#ccccdc]'>Who does it</legend>
      {datacenter.crews(siteId).map((c) => (
        <label
          key={c.crew}
          className={cn(
            'flex items-start gap-2.5 px-3 py-2 text-[13px]',
            c.available ? 'cursor-pointer' : 'opacity-60'
          )}
        >
          <input
            type='radio'
            name='crew'
            className='mt-0.5 size-4 accent-[#5a8dee]'
            disabled={!c.available}
            checked={value === c.crew}
            onChange={() => onChange(c.crew)}
          />
          <span className='min-w-0 flex-1'>
            <span className='block text-[#e6e6f0]'>{c.label}</span>
            <span className='block text-xs text-[#8e8f9a]'>
              {c.available ? `On site in ${duration(c.startsInMs)}` : ''}
              {c.available && c.note ? '. ' : ''}
              {c.note}
            </span>
          </span>
          <span className='text-xs text-[#9fa0ab] tabular-nums'>
            {c.hourlyCents ? `${usd(c.hourlyCents)}/h` : 'No charge'}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Dispatch({ order, onClose }: { order: WorkOrder; onClose: () => void }): React.JSX.Element {
  const site = datacenter.site(order.siteId);
  const [crew, setCrew] = useState<Crew>(
    datacenter.crews(order.siteId).find((c) => c.crew === 'team')?.available ? 'team' : 'contractor'
  );
  const [source, setSource] = useState<PaySource | null>(site?.payWith ?? null);
  const [error, setError] = useState<string | null>(null);
  const send = (): void => {
    const result = datacenter.dispatch(order.id, crew, source ?? undefined);
    if (!result.ok) return setError(result.message ?? 'Nobody could be sent.');
    toast('Work order assigned');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={order.title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={send}>
            Assign
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        {order.evidence && (
          <pre className='thin-scrollbar overflow-x-auto rounded-[2px] bg-[#0b0c0e] p-2.5 font-mono text-xs leading-5 text-[#ccccdc]'>
            {order.evidence}
          </pre>
        )}
        <CrewPicker siteId={order.siteId} value={crew} onChange={setCrew} />
        <p className='text-xs leading-5 text-[#8e8f9a]'>
          A spare part on site is used first, then the warranty. Otherwise the part is bought and added to the
          bill.
        </p>
        <Pay value={source} onChange={(next) => (setSource(next), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

/** Tickets and jobs, with the way to send somebody. */
export function WorkList({
  orders,
  go,
  hideSite
}: {
  orders: WorkOrder[];
  go: (to: string) => void;
  hideSite?: boolean;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const [assigning, setAssigning] = useState<WorkOrder | null>(null);
  return (
    <>
      <Table
        head={['Job', ...(hideSite ? [] : ['Site']), 'Status', 'Assigned to', 'Cost', '']}
        right={[hideSite ? 3 : 4]}
      >
        {orders.map((w) => {
          const node = w.machineId ? compute.machine(w.machineId) : undefined;
          return (
            <tr key={w.id} className='hover:bg-white/3'>
              <Cell className='max-w-80'>
                <span className='block truncate text-[#e6e6f0]'>{w.title}</span>
                {node && (
                  <LinkButton className='text-xs' onClick={() => go(`/machine/${node.id}`)}>
                    {node.name}
                  </LinkButton>
                )}
              </Cell>
              {!hideSite && <Cell>{datacenter.site(w.siteId)?.name}</Cell>}
              <Cell>
                <Badge colour={STATUS[w.status].colour}>{STATUS[w.status].label}</Badge>
                <span className='ml-2 text-xs text-[#8e8f9a]'>{timing(w, now)}</span>
              </Cell>
              <Cell>
                {w.technician ?? (w.crew ? CREW[w.crew] : w.kind === 'maintenance' ? 'Facility staff' : '-')}
                {w.partFrom && w.partFrom !== 'none' && (
                  <span className='ml-2 text-xs text-[#8e8f9a]'>part {PART[w.partFrom]}</span>
                )}
              </Cell>
              <Cell right>{w.costCents ? usd(w.costCents) : '-'}</Cell>
              <Cell right>
                {w.status === 'open' && (
                  <Button small tone='primary' onClick={() => setAssigning(w)}>
                    Assign
                  </Button>
                )}
              </Cell>
            </tr>
          );
        })}
      </Table>
      {assigning && <Dispatch order={assigning} onClose={() => setAssigning(null)} />}
    </>
  );
}

const localInput = (at: number): string => {
  const d = new Date(at);
  return new Date(at - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export function MaintenanceDialog({ site, onClose }: { site: Site; onClose: () => void }): React.JSX.Element {
  const nodes = useNodes(site.id);
  const [start, setStart] = useState(() => localInput(new Date(clock.now() + 2 * DAY).setHours(4, 0, 0, 0)));
  const [hours, setHours] = useState('2');
  const [picked, setPicked] = useState<string[]>(() => nodes.map((n) => n.id));
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    const startsAt = new Date(start).getTime();
    if (!(startsAt > clock.now())) return setError('Choose a time in the future.');
    if (!(Number(hours) >= 0.5 && Number(hours) <= 72))
      return setError('A window lasts between half an hour and 72 hours.');
    if (!picked.length) return setError('Choose at least one server.');
    datacenter.scheduleMaintenance({ siteId: site.id, startsAt, hours: Number(hours), machineIds: picked });
    toast('Maintenance scheduled and added to your calendar');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Schedule maintenance'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={save}>
            Schedule
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <Note tone='warning'>
          The selected servers are offline during the window. Work on them is interrupted.
        </Note>
        <div className='grid grid-cols-[1fr_110px] gap-3'>
          <Field label='Starts'>
            <Input type='datetime-local' value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label='Hours'>
            <Input inputMode='decimal' value={hours} onChange={(e) => setHours(e.target.value)} />
          </Field>
        </div>
        <fieldset className='grid grid-cols-1 gap-1.5 text-[13px]'>
          <legend className='mb-1 text-xs font-medium'>Servers</legend>
          {nodes.map((n) => (
            <label key={n.id} className='flex cursor-pointer items-center gap-2'>
              <input
                type='checkbox'
                className='size-4 accent-[#5a8dee]'
                checked={picked.includes(n.id)}
                onChange={(e) =>
                  setPicked(e.target.checked ? [...picked, n.id] : picked.filter((id) => id !== n.id))
                }
              />
              {n.name}
            </label>
          ))}
        </fieldset>
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

export function WorkPage({ go }: { go: (to: string) => void }): React.JSX.Element {
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [siteId, setSiteId] = useState('');
  const sites = useSites().filter((s) => s.status !== 'closed');
  const orders = [
    ...useWorkOrders({ siteId: siteId || undefined, open: scope === 'open' || undefined })
  ].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || b.createdAt - a.createdAt);
  return (
    <div className='p-2 @3xl:p-3'>
      <Panel
        title='Work orders'
        flush
        actions={
          <>
            <Select
              aria-label='Site'
              className='h-7! w-40!'
              value={siteId}
              onChange={(e) => setSiteId(e.target.value)}
            >
              <option value=''>All sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Select
              aria-label='Status'
              className='h-7! w-28!'
              value={scope}
              onChange={(e) => setScope(e.target.value as typeof scope)}
            >
              <option value='open'>Open</option>
              <option value='all'>All</option>
            </Select>
          </>
        }
      >
        {orders.length ? <WorkList orders={orders} go={go} /> : <Empty>No work orders.</Empty>}
      </Panel>
    </div>
  );
}

/** Who can come to a site, and who is there now. */
export function Technicians({ site, onSchedule }: { site: Site; onSchedule: () => void }): React.JSX.Element {
  const now = useNow(MINUTE);
  const jobs = useWorkOrders({ siteId: site.id, open: true });
  const nodes = useNodes(site.id);
  const crews = datacenter.crews(site.id);
  const busy = (crew: Crew): WorkOrder | undefined =>
    jobs.find((j) => j.crew === crew && j.status === 'in_progress');
  return (
    <Panel
      title='Technicians'
      flush
      actions={
        <Button small disabled={site.status !== 'active' || !nodes.length} onClick={onSchedule}>
          <CalendarPlus size={13} /> Maintenance window
        </Button>
      }
    >
      <Table head={['Who', 'Now', 'Can be there in', 'Rate']} right={[3]}>
        {crews.map((c) => {
          const job = busy(c.crew);
          return (
            <tr key={c.crew}>
              <Cell className='text-[#e6e6f0]!'>{c.label}</Cell>
              <Cell className='whitespace-normal'>
                {job
                  ? `On site: ${job.title}, ${duration(Math.max(0, (job.endsAt ?? now) - now))} left`
                  : c.available
                    ? c.crew === 'contractor' && site.kind === 'colo'
                      ? 'On shift around the clock'
                      : c.startsInMs <= 6 * HOUR
                        ? 'Available'
                        : 'Off site'
                    : c.note}
              </Cell>
              <Cell>{c.available ? duration(c.startsInMs) : '-'}</Cell>
              <Cell right>{c.hourlyCents ? `${usd(c.hourlyCents)}/h` : c.available ? 'No charge' : '-'}</Cell>
            </tr>
          );
        })}
      </Table>
    </Panel>
  );
}
