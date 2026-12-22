import { useState } from 'react';
import cn from 'clsx';
import {
  ChevronLeft,
  ChevronRight,
  CircuitBoard,
  Cpu,
  HardDrive,
  MemoryStick,
  MoreVertical,
  Plus,
  Search
} from 'lucide-react';
import { useNow, SECOND } from '@/kernel/clock';
import { duration } from '@/ui/format';
import { Menu } from '@/ui/menu';
import { useMachines, useTelemetry } from '../../engine';
import { gpuLabel, isBusy, isUp, rate } from '../shared/labels';
import { Button, Empty, Gauge, Input, MENU, Page, Select } from './kit';
import { PodDialogs } from './pod-dialogs';
import { podActions } from './pod-actions';
import { PodPanel } from './pod-panel';
import { DOT, podRate, STATUS } from './pod-status';
import type { Machine } from '@/contracts/compute';
import type { PodDialog } from './pod-actions';

function Uptime({ pod }: { pod: Machine }): React.JSX.Element {
  const now = useNow(SECOND);
  if (isUp(pod.status) && pod.startedAt) return <>Uptime {duration(Math.max(0, now - pod.startedAt))}</>;
  return <>{pod.statusReason ?? STATUS[pod.status]}</>;
}

function Row({
  pod,
  open,
  onOpen,
  onDialog
}: {
  pod: Machine;
  open: boolean;
  onOpen: () => void;
  onDialog: (dialog: PodDialog) => void;
}): React.JSX.Element {
  const t = useTelemetry(pod.id, 4 * SECOND);
  const gpu = t?.gpus.length ? t.gpus.reduce((sum, g) => sum + g.utilization, 0) / t.gpus.length : 0;
  const vram = t?.gpus.length
    ? (t.gpus.reduce((sum, g) => sum + g.memoryUsedMiB, 0) /
        t.gpus.reduce((sum, g) => sum + g.memoryTotalMiB, 0)) *
      100
    : 0;
  const up = !!t?.up;
  return (
    <li
      className={cn(
        'relative grid cursor-pointer grid-cols-2 items-center gap-x-4 gap-y-3 border-b border-(--rp-line) px-4 py-3 last:border-0 hover:bg-(--rp-raised)',
        '@3xl:grid-cols-[minmax(0,1.6fr)_auto_minmax(0,1.1fr)_minmax(0,0.9fr)_auto]',
        open && 'bg-(--rp-raised)'
      )}
    >
      <div className='col-span-2 min-w-0 pr-10 @3xl:col-span-1 @3xl:pr-0'>
        <button
          type='button'
          onClick={onOpen}
          className='flex max-w-full items-center gap-2 text-left text-sm text-neutral-100 outline-none after:absolute after:inset-0 focus-visible:underline'
        >
          <span className={cn('size-2 shrink-0 rounded-full', DOT[pod.status])} title={STATUS[pod.status]} />
          <span className='truncate'>{pod.name}</span>
          {pod.tier === 'spot' && (
            <span className='shrink-0 rounded-[3px] border border-amber-700/70 px-1 text-[10px] text-amber-300'>
              SPOT
            </span>
          )}
        </button>
        <span className='mt-0.5 block truncate font-mono text-xs text-neutral-500'>{pod.id}</span>
      </div>
      <div className='col-span-2 flex justify-between gap-2 @lg:justify-start @3xl:col-span-1'>
        <Gauge value={up ? (t?.cpuPercent ?? 0) : 0} icon={<Cpu size={12} />} label='CPU' />
        <Gauge value={up ? gpu : 0} icon={<CircuitBoard size={12} />} label='GPU' />
        <Gauge
          value={up && t ? (t.ramUsedGb / t.ramTotalGb) * 100 : 0}
          icon={<MemoryStick size={12} />}
          label='RAM'
        />
        <Gauge
          value={up ? vram : 0}
          icon={<span className='text-[8px] leading-3 font-semibold'>VR</span>}
          label='VRAM'
        />
        <Gauge value={t?.volumePercent ?? 0} icon={<HardDrive size={12} />} label='Volume disk' />
      </div>
      <div className='min-w-0 text-[13px]'>
        <span className='block truncate text-neutral-200'>{gpuLabel(pod)}</span>
        <span className='block truncate text-xs text-neutral-500'>
          {pod.vcpus} vCPU, {pod.ramGb} GB RAM, {pod.regionId}
        </span>
      </div>
      <div className='min-w-0 text-[13px]'>
        <span className='block text-neutral-200 tabular-nums'>{rate(podRate(pod))}/hr</span>
        <span
          className={cn(
            'block truncate text-xs tabular-nums',
            isUp(pod.status) ? 'text-neutral-500' : 'text-amber-300/90'
          )}
        >
          <Uptime pod={pod} />
        </span>
      </div>
      <div className='absolute top-2 right-2 z-1 @3xl:static'>
        <Menu
          align='end'
          label={`Actions for ${pod.name}`}
          className={MENU.className}
          itemClassName={MENU.itemClassName}
          dividerClassName={MENU.dividerClassName}
          trigger={
            <button
              type='button'
              aria-label={`Actions for ${pod.name}`}
              className='grid size-9 place-items-center rounded text-neutral-400 hover:bg-(--rp-hover) hover:text-neutral-50'
            >
              <MoreVertical size={17} />
            </button>
          }
          items={podActions(pod, onDialog)}
        />
      </div>
    </li>
  );
}

type Order = 'newest' | 'name' | 'cost';
const PAGE = 10;

export function Pods({
  openId,
  go,
  replace
}: {
  openId?: string;
  go: (to: string) => void;
  back: () => void;
  replace: (to: string) => void;
}): React.JSX.Element {
  const pods = useMachines('pod').filter((m) => m.provider === 'runpod');
  const [query, setQuery] = useState('');
  const [state, setState] = useState('');
  const [order, setOrder] = useState<Order>('newest');
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<PodDialog | null>(null);

  const wanted = query.trim().toLowerCase();
  const shown = pods
    .filter(
      (p) =>
        (!wanted || `${p.name} ${p.id} ${gpuLabel(p)} ${p.image}`.toLowerCase().includes(wanted)) &&
        (!state ||
          (state === 'up'
            ? isUp(p.status) || isBusy(p.status)
            : state === 'exited'
              ? p.status === 'stopped'
              : !isUp(p.status) && !isBusy(p.status) && p.status !== 'stopped'))
    )
    .sort((a, b) =>
      order === 'name' ? a.name.localeCompare(b.name) : order === 'cost' ? podRate(b) - podRate(a) : 0
    );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages - 1);
  const open = pods.find((p) => p.id === openId);

  return (
    <Page
      title='Pods'
      action={
        <Button tone='primary' onClick={() => go('/deploy')}>
          <Plus size={16} /> Deploy a Pod
        </Button>
      }
    >
      {pods.length === 0 ? (
        <Empty
          icon={<Cpu size={30} />}
          title='You have no Pods'
          action={
            <Button tone='primary' onClick={() => go('/deploy')}>
              Deploy a Pod
            </Button>
          }
        >
          A Pod is a container with GPUs, reachable over SSH, a web terminal and HTTP. You pay by the second
          while it runs.
        </Empty>
      ) : (
        <>
          <div className='mb-3 flex flex-wrap gap-2'>
            <span className='relative min-w-0 flex-1 basis-52'>
              <Search
                size={14}
                className='absolute top-1/2 left-3 -translate-y-1/2 text-neutral-500'
                aria-hidden
              />
              <Input
                aria-label='Search Pods'
                placeholder='Search by name, ID, GPU or image'
                className='pl-8.5!'
                value={query}
                onChange={(e) => (setQuery(e.target.value), setPage(0))}
              />
            </span>
            <Select
              aria-label='Status'
              value={state}
              onChange={(e) => (setState(e.target.value), setPage(0))}
            >
              <option value=''>All statuses</option>
              <option value='up'>Running</option>
              <option value='exited'>Exited</option>
              <option value='trouble'>Unavailable</option>
            </Select>
            <Select aria-label='Sort' value={order} onChange={(e) => setOrder(e.target.value as Order)}>
              <option value='newest'>Newest</option>
              <option value='name'>Name</option>
              <option value='cost'>Cost</option>
            </Select>
          </div>
          <div className='overflow-hidden rounded-md border border-(--rp-line) bg-(--rp-card)'>
            {shown.length ? (
              <ul>
                {shown.slice(at * PAGE, at * PAGE + PAGE).map((pod) => (
                  <Row
                    key={pod.id}
                    pod={pod}
                    open={pod.id === openId}
                    onOpen={() => go(`/pods/${pod.id}`)}
                    onDialog={setDialog}
                  />
                ))}
              </ul>
            ) : (
              <p className='px-4 py-12 text-center text-sm text-neutral-400'>No Pods match your filters.</p>
            )}
          </div>
          {pages > 1 && (
            <div className='mt-3 flex items-center justify-end gap-2 text-sm text-neutral-400'>
              Page {at + 1} of {pages}
              <Button small aria-label='Previous page' disabled={at === 0} onClick={() => setPage(at - 1)}>
                <ChevronLeft size={14} />
              </Button>
              <Button
                small
                aria-label='Next page'
                disabled={at === pages - 1}
                onClick={() => setPage(at + 1)}
              >
                <ChevronRight size={14} />
              </Button>
            </div>
          )}
        </>
      )}
      {openId && !open && (
        <p role='status' className='mt-4 text-sm text-neutral-400'>
          Pod <span className='font-mono'>{openId}</span> does not exist or was terminated.
        </p>
      )}
      <PodPanel pod={open} onClose={() => replace('/pods')} onDialog={setDialog} />
      <PodDialogs
        dialog={dialog}
        onClose={() => setDialog(null)}
        onTerminated={() => openId && replace('/pods')}
        go={go}
      />
    </Page>
  );
}
