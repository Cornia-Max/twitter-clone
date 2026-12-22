import cn from 'clsx';
import { ArrowRight, MapPin, Rocket, Server, SquareTerminal } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { CopyButton } from '@/ui/code-block';
import { operatorOf, regionName } from '../../engine/catalog';
import { bills, instanceById, instances, sshCommand } from '../../engine/instances';
import { useInstances } from '../hooks';
import { Badge, Empty, IconButton, Outline, Primary, Tabs } from '../kit/controls';
import { VendorMark } from '../kit/icons';
import { PageHead, Panel } from '../kit/panel';
import { moment, rate, span } from '../labels';
import { ClusterCard, Nodes } from './cluster';
import { Details } from './details';
import { BootProgress, Countdown, lookOf, rateNow, StatusBadge, TypeBadge } from './state';
import type { Machine } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';
import type { Bill } from '../../engine/instances';

type Go = (to: string, options?: { replace?: boolean }) => void;

const Figure = ({
  label,
  children,
  className
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element => (
  <div className='min-w-0'>
    <p className='text-[11px] text-(--muted)'>{label}</p>
    <p className={cn('mt-0.5 truncate font-mono text-[13px] tabular-nums', className)}>{children}</p>
  </div>
);

function InstanceCard({
  machine,
  bill,
  now,
  onOpen
}: {
  machine: Machine;
  bill?: Bill;
  now: Ms;
  onOpen: () => void;
}): React.JSX.Element {
  const look = lookOf(machine);
  const up = look === 'running' || look === 'terminating';
  const command = sshCommand(machine);
  return (
    <Panel className='flex flex-col p-5'>
      <div className='flex items-start gap-3 pr-2'>
        <VendorMark gpu={machine.vm?.gpuType ?? ''} className='mt-1 shrink-0' />
        <div className='min-w-0 flex-1'>
          <h3 className='truncate font-mono text-[15px] font-semibold'>
            <button
              type='button'
              className='cursor-pointer outline-none hover:underline focus-visible:underline'
              onClick={onOpen}
            >
              {machine.name}
            </button>
          </h3>
          <p className='mt-0.5 truncate text-xs text-(--muted)'>
            {machine.gpuCount}x {machine.vm?.gpuName} · {operatorOf(machine)}
          </p>
        </div>
        <div className='grid shrink-0 justify-items-end gap-1.5'>
          <StatusBadge machine={machine} />
          <Countdown machine={machine} now={now} />
        </div>
      </div>
      <div className='mt-4 grid grid-cols-3 gap-3 border-y border-(--hair) py-3'>
        <Figure label='Billing now' className='text-(--good)'>
          {rate(rateNow(machine))}/hr
        </Figure>
        <Figure label='Runtime'>{span(bill?.ms ?? 0)}</Figure>
        <Figure label='Cost'>{`$${((bill?.cents ?? 0) / 100).toFixed(4)}`}</Figure>
      </div>
      <p className='mt-3 flex flex-wrap items-center gap-2 text-xs text-(--muted)'>
        <MapPin aria-hidden size={12} />
        {regionName(machine.vm?.cluster ?? '')}
        <TypeBadge machine={machine} />
        <span className='truncate'>{machine.vm?.os}</span>
      </p>
      {up ? (
        <div className='mt-3 flex items-center gap-1.5'>
          <div className='flex h-9 min-w-0 flex-1 items-center gap-1 border border-(--hair) bg-(--inner) pr-1 pl-3'>
            <code className='no-scrollbar min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap'>
              {command}
            </code>
            <CopyButton text={command} label='Copy SSH command' size={14} />
          </div>
          <IconButton
            label='Open in Termux'
            className='size-9'
            onClick={() => openApp('terminal', `/?cmd=${encodeURIComponent(command)}`)}
          >
            <SquareTerminal size={15} />
          </IconButton>
        </div>
      ) : (
        <div className='mt-3 flex h-9 items-center border border-(--hair) bg-(--inner) px-3 text-xs text-(--muted)'>
          {look === 'stopped' ? (
            `IP ${machine.ssh.host}, kept while stopped`
          ) : look === 'down' ? (
            (machine.statusReason ?? 'The host cannot be reached')
          ) : (
            <BootProgress machine={machine} now={now} />
          )}
        </div>
      )}
      <Outline className='mt-3 h-9' onClick={onOpen}>
        Details <ArrowRight aria-hidden size={13} />
      </Outline>
    </Panel>
  );
}

export function Instances({
  openId,
  query,
  go
}: {
  openId: Id | null;
  query: URLSearchParams;
  go: Go;
}): React.JSX.Element {
  const now = useNow(SECOND);
  const all = useInstances().filter((m) => m.status !== 'terminated');
  const cluster = query.get('cluster');
  const live = all.filter((m) => (cluster ? m.clusterId === cluster : !m.clusterId));
  const clusters = cluster ? [] : [...new Set(all.flatMap(({ clusterId }) => clusterId ?? []))];
  const records = instances.use((s) => s.byId);
  const ended = Object.values(records)
    .filter((r) => r.endedAt !== undefined)
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  const tab = query.get('tab') === 'terminated' ? 'terminated' : 'running';
  const cost = bills();
  const open = openId ? instanceById(openId) : undefined;
  const at = (id: Id): string =>
    `/instances/${id}${tab === 'terminated' ? '?tab=terminated' : cluster ? `?cluster=${cluster}` : ''}`;
  return (
    <>
      <PageHead
        title='Instances'
        hint='Your GPU machines, what they cost and how to reach them.'
        aside={
          <Primary icon={<Rocket size={14} />} onClick={() => go('/deploy')}>
            Deploy
          </Primary>
        }
      />
      <Tabs
        mono
        className='mt-7'
        label='Instances'
        value={tab}
        onChange={(id) =>
          go(id === 'terminated' ? '/instances?tab=terminated' : '/instances', { replace: true })
        }
        tabs={[
          { id: 'running', label: `Running ${all.length}` },
          { id: 'terminated', label: `Terminated ${ended.length}` }
        ]}
      />
      {tab === 'running' ? (
        cluster && live.length ? (
          <Nodes nodes={live} now={now} go={go} onOpen={(id) => go(at(id))} />
        ) : live.length + clusters.length ? (
          <div className='mt-5 grid gap-4 @3xl:grid-cols-2'>
            {clusters.map((id) => (
              <ClusterCard key={id} nodes={all.filter((m) => m.clusterId === id)} go={go} />
            ))}
            {live.map((machine) => (
              <InstanceCard
                key={machine.id}
                machine={machine}
                bill={cost.get(machine.id)}
                now={now}
                onOpen={() => go(at(machine.id))}
              />
            ))}
          </div>
        ) : (
          <div className='mt-5'>
            <Empty
              icon={<Server size={18} />}
              title='No running instances'
              action={
                <Primary icon={<Rocket size={14} />} onClick={() => go('/deploy')}>
                  Deploy GPUs
                </Primary>
              }
            >
              Deploy a GPU and it appears here with its SSH command.
            </Empty>
          </div>
        )
      ) : ended.length ? (
        <ul className='mt-5 grid gap-2.5'>
          {ended.map(({ machine, endedAt = 0, endReason }) => (
            <li key={machine.id}>
              <button
                type='button'
                onClick={() => go(at(machine.id))}
                className='flex w-full cursor-pointer flex-wrap items-center gap-x-5 gap-y-2 border border-(--hair) bg-(--card) px-4 py-3.5 text-left outline-none hover:border-(--muted) focus-visible:ring-2 focus-visible:ring-(--ink)'
              >
                <span className='min-w-0 flex-1 basis-56'>
                  <span className='block truncate font-mono text-[13px]'>{machine.name}</span>
                  <span className='mt-1 block truncate text-xs text-(--muted)'>
                    {machine.gpuCount}x {machine.vm?.gpuName} · {operatorOf(machine)} ·{' '}
                    {regionName(machine.vm?.cluster ?? '')}
                  </span>
                </span>
                <span className='min-w-0 basis-48 text-xs text-(--muted)'>
                  <span className='block'>{moment(endedAt)}</span>
                  <span className='block truncate'>{endReason}</span>
                </span>
                <span className='ml-auto text-right font-mono text-[13px]'>
                  {`$${((cost.get(machine.id)?.cents ?? 0) / 100).toFixed(2)}`}
                  <span className='block text-[11px] text-(--muted)'>
                    {span(cost.get(machine.id)?.ms ?? 0)}
                  </span>
                </span>
                <Badge>Terminated</Badge>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className='mt-5'>
          <Empty icon={<Server size={18} />} title='No terminated instances'>
            Ended instances stay listed here with their cost and timeline.
          </Empty>
        </div>
      )}
      {open && (
        <Details
          machine={open}
          onClose={() =>
            go(tab === 'terminated' ? '/instances?tab=terminated' : '/instances', { replace: true })
          }
        />
      )}
      {openId && !open && (
        <p role='alert' className='mt-5 text-xs text-(--warn)'>
          Instance {openId} does not exist in this team.
        </p>
      )}
    </>
  );
}
