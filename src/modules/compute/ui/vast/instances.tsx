import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ChevronDown,
  Gavel,
  KeyRound,
  Play,
  RotateCcw,
  Square,
  SquareTerminal,
  Tag,
  Timer,
  Trash2
} from 'lucide-react';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { openApp, openUrl, toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Sparkline } from '@/ui/charts';
import { CopyButton } from '@/ui/code-block';
import { duration } from '@/ui/format';
import { cloud, compute, mustSku, useMachineLogs, useMachines, useSeries, useTelemetry } from '../../engine';
import { diskRates, gpuLabel, isBusy, isUp, rate, skuName } from '../shared/labels';
import { Button, Field, IconButton, Input, Modal, Note, Panel, PillSelect } from './kit';
import { placeOf, tflopsOf } from './market';
import type { Machine } from '@/contracts/compute';

type Ask = {
  kind: 'stop' | 'destroy' | 'label' | 'log' | 'ssh' | 'bid' | 'failed';
  id: string;
  message?: string;
};

/** The word on the blue button and in the status line. */
const stateWord = (m: Machine): string => {
  if (isUp(m.status)) return 'Open';
  if (m.status === 'provisioning') return m.statusReason === 'Pulling image' ? 'Loading' : 'Creating';
  if (m.status === 'starting') return 'Connecting';
  return m.status === 'stopped' ? 'Inactive' : 'Offline';
};
const hourly = (m: Machine): number => {
  const disk = diskRates(m);
  if (m.status === 'stopped') return disk.running;
  return isUp(m.status) || isBusy(m.status) ? m.hourlyCents + disk.running : disk.running;
};
/** Vast's offer ids end in the number of the host. */
const hostOf = (m: Machine): string => m.host?.id ?? m.offerId?.split(':').at(-1) ?? '';

const Bar = ({ share }: { share: number }): React.JSX.Element => (
  <span className='inline-block h-1 w-8 overflow-hidden rounded-full bg-neutral-200 align-middle' aria-hidden>
    <span
      className={cn('block h-full', share > 0.85 ? 'bg-[#d8572a]' : 'bg-[#0b1440]')}
      style={{ width: `${Math.min(100, share * 100)}%` }}
    />
  </span>
);

function Cell({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className='min-w-0'>
      <p className='text-neutral-500'>{title}</p>
      {children}
    </div>
  );
}

function Instance({
  machine: m,
  open,
  onToggle,
  ask
}: {
  machine: Machine;
  open: boolean;
  onToggle: () => void;
  ask: (ask: Ask) => void;
}): React.JSX.Element {
  const now = useNow(SECOND);
  const t = useTelemetry(m.id, 3 * SECOND);
  const gpuSeries = useSeries(open ? m.id : undefined, 'gpu', 60 * MINUTE, 60);
  const [starting, setStarting] = useState(false);
  const root = useRef<HTMLLIElement>(null);
  const first = useRef(open);
  useEffect(() => {
    if (first.current) root.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const up = isUp(m.status);
  const sku = mustSku(m.skuId);
  const vram = t?.gpus.reduce((sum, g) => sum + g.memoryUsedMiB / 1024, 0) ?? 0;
  const vramTotal = sku.vramGb * m.gpuCount;
  const gpu = t?.gpus[0];
  const jupyter = m.ports?.some((p) => p.port === 8888);
  const other = m.ports?.find((p) => p.protocol === 'http' && p.port !== 8888);
  const start = async (): Promise<void> => {
    setStarting(true);
    const result = await compute.start(m.id);
    setStarting(false);
    if (!result.ok) ask({ kind: 'failed', id: m.id, message: result.message });
  };
  const connect = (): void => {
    if (jupyter) openApp('colab', `/?machine=${m.id}`);
    else if (other) openUrl(other.url);
    else openApp('terminal', `/?machine=${m.id}`);
  };
  return (
    <li ref={root} className='overflow-hidden rounded-lg border border-neutral-200 bg-white text-xs'>
      <header className='flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-neutral-200 bg-[#f4f5f6] px-4 py-2'>
        <BrandLogo brand='nvidia' size={18} />
        <h2 className='text-sm font-semibold'>{gpuLabel(m)}</h2>
        {m.name && <span className='rounded bg-[#e9eeff] px-1.5 py-0.5 text-[#2f5bff]'>{m.name}</span>}
        <span className='flex-1' />
        <span className='rounded border border-neutral-300 bg-white px-1.5 py-0.5 text-[#2f5bff] tabular-nums'>
          {m.ssh.host}
        </span>
        <span
          title={stateWord(m)}
          className={cn(
            'size-2 rounded-full',
            up ? 'bg-green-500' : isBusy(m.status) ? 'animate-pulse bg-sky-500' : 'bg-red-600'
          )}
        />
        <span className='flex items-center gap-1 tabular-nums' title='Age'>
          <Timer size={14} /> {duration(Math.max(0, now - m.createdAt))}
        </span>
        <span className='rounded bg-[#1f2226] px-1.5 py-1 font-semibold text-white tabular-nums'>
          {rate(hourly(m))}/hr
        </span>
      </header>
      <div className='grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3 leading-[18px] font-medium @2xl:grid-cols-3 @5xl:grid-cols-6'>
        <div className='min-w-0'>
          <p className='truncate'>
            Instance ID: <span className='tabular-nums'>{m.id}</span>
          </p>
          {m.host && <p>Host: {m.host.hostId}</p>}
          <p>Machine ID: {hostOf(m)}</p>
          <p>{m.host?.place || placeOf(m.regionId)}</p>
        </div>
        <div>
          {m.host && <p>Max CUDA: {m.host.cuda}</p>}
          <p>{tflopsOf(m, m.host).toFixed(1)} TFLOPS</p>
          <p className='tabular-nums'>
            VRAM {vram.toFixed(1)}/{vramTotal} GB <Bar share={vram / vramTotal} />
          </p>
          <p>{(m.host?.gpuBandwidth ?? sku.memBwGBs).toFixed(1)} GB/s</p>
        </div>
        <Cell title='Network'>
          {m.host && <p className='tabular-nums'>{m.host.ports} ports</p>}
          <p className='tabular-nums'>{(t?.netOutMbps ?? 0).toFixed(1)} Mbps ↑</p>
          <p className='tabular-nums'>{(t?.netInMbps ?? 0).toFixed(1)} Mbps ↓</p>
        </Cell>
        <Cell title='CPU'>
          {m.host?.cpu && (
            <p className='truncate' title={m.host.cpu}>
              {m.host.cpu}
            </p>
          )}
          <p className='tabular-nums'>
            {m.vcpus} vCPU <Bar share={(t?.cpuPercent ?? 0) / 100} />
          </p>
          <p className='tabular-nums'>
            {(t?.ramUsedGb ?? 0).toFixed(1)} / {m.ramGb} GB <Bar share={(t?.ramUsedGb ?? 0) / m.ramGb} />
          </p>
        </Cell>
        <Cell title='Disk'>
          {m.host?.disk.name && (
            <>
              <p className='truncate' title={m.host.disk.name}>
                {m.host.disk.name}
              </p>
              <p className='tabular-nums'>{m.host.disk.mbs} MB/s</p>
            </>
          )}
          <p className='tabular-nums'>
            {(((t?.containerDiskPercent ?? 0) / 100) * (m.containerDiskGb ?? 0)).toFixed(1)} /{' '}
            {m.containerDiskGb} GB <Bar share={(t?.containerDiskPercent ?? 0) / 100} />
          </p>
        </Cell>
        {m.host?.board && (
          <Cell title='Motherboard'>
            <p className='truncate'>{m.host.board}</p>
            <p>
              PCIE {m.host.pcie.generation.toFixed(1)}/{m.host.pcie.lanes}x
            </p>
            <p className='tabular-nums'>{m.host.pcie.gbs.toFixed(1)} GB/s</p>
          </Cell>
        )}
      </div>
      <div className='flex flex-wrap items-center gap-1.5 px-4 pb-3'>
        <Button tone='primary' className='mr-2 min-w-20 font-semibold!' disabled={!up} onClick={connect}>
          {stateWord(m)}
        </Button>
        {m.status === 'stopped' ? (
          <IconButton label='Start' disabled={starting} onClick={() => void start()}>
            <Play size={15} fill='currentColor' />
          </IconButton>
        ) : (
          <IconButton
            label='Stop'
            disabled={!up && !isBusy(m.status)}
            onClick={() => ask({ kind: 'stop', id: m.id })}
          >
            <Square size={14} fill='currentColor' />
          </IconButton>
        )}
        <IconButton label='Destroy' onClick={() => ask({ kind: 'destroy', id: m.id })}>
          <Trash2 size={15} />
        </IconButton>
        <IconButton
          label='Reboot'
          disabled={!up}
          onClick={() => {
            const result = cloud.restart(m.id);
            toast(result.ok ? 'Rebooting instance' : (result.message ?? 'The instance cannot be rebooted.'));
          }}
        >
          <RotateCcw size={15} />
        </IconButton>
        <span className='mx-1 h-6 w-px bg-neutral-200' aria-hidden />
        <IconButton
          label='Logs'
          className='text-[9px] font-bold'
          onClick={() => ask({ kind: 'log', id: m.id })}
        >
          LOG
        </IconButton>
        <IconButton label='Label' onClick={() => ask({ kind: 'label', id: m.id })}>
          <Tag size={15} />
        </IconButton>
        {m.bid && (
          <IconButton label='Change bid' onClick={() => ask({ kind: 'bid', id: m.id })}>
            <Gavel size={15} />
          </IconButton>
        )}
        <IconButton label='Terminal' disabled={!up} onClick={() => openApp('terminal', `/?machine=${m.id}`)}>
          <SquareTerminal size={15} />
        </IconButton>
        <IconButton label='SSH connection' onClick={() => ask({ kind: 'ssh', id: m.id })}>
          <KeyRound size={15} />
        </IconButton>
      </div>
      <button
        type='button'
        aria-expanded={open}
        onClick={onToggle}
        className='flex w-full items-center justify-between gap-3 px-4 pb-3 text-left'
      >
        <span className='min-w-0 truncate'>
          {up && gpu
            ? `GPU: ${Math.round(gpu.utilization)}% ${Math.round(gpu.temperatureC)}°C, CPU: ${Math.round(t?.cpuPercent ?? 0)}%, Status: success, running ${m.image}`
            : `Status: ${m.statusReason ?? stateWord(m)}`}
        </span>
        <ChevronDown size={16} className={cn('shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className='grid grid-cols-1 gap-4 border-t border-neutral-200 px-4 py-3 leading-5 @3xl:grid-cols-2'>
          <dl className='grid grid-cols-[110px_1fr] gap-x-3'>
            <dt className='text-neutral-500'>Image</dt>
            <dd className='break-all'>{m.image}</dd>
            <dt className='text-neutral-500'>Type</dt>
            <dd>{m.tier === 'spot' ? 'Interruptible' : 'On-Demand'}</dd>
            <dt className='text-neutral-500'>{m.bid ? 'Your bid' : 'GPU'}</dt>
            <dd>
              {rate(m.hourlyCents)}/hr
              {m.bid?.rivalCents && `, outbid at ${rate(m.bid.rivalCents)}/hr`}
            </dd>
            <dt className='text-neutral-500'>Disk</dt>
            <dd>{rate(diskRates(m).running)}/hr, also while stopped</dd>
            <dt className='text-neutral-500'>Open ports</dt>
            <dd className='break-all'>
              {m.ports?.length ? m.ports.map((p) => `${p.port}/${p.protocol}`).join(', ') : 'None'}
            </dd>
          </dl>
          <div>
            <p className='mb-1 text-neutral-500'>GPU utilization, last hour</p>
            <Sparkline
              area
              height={64}
              color='#2f5bff'
              domain={[0, 100]}
              label='GPU utilization, last hour'
              values={gpuSeries.map((p) => p.y)}
            />
          </div>
        </div>
      )}
    </li>
  );
}

function LogView({ id }: { id: string }): React.JSX.Element {
  const lines = useMachineLogs(id);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines.length]);
  return (
    <pre
      ref={box}
      className='thin-scrollbar h-[420px] overflow-auto rounded-md bg-[#11141c] p-3 font-mono text-xs leading-5 whitespace-pre-wrap text-neutral-200'
    >
      {lines.length ? lines.map((l) => l.text).join('\n') : 'No output yet.'}
    </pre>
  );
}

function Questions({ ask, onClose }: { ask: Ask; onClose: () => void }): React.JSX.Element | null {
  const m = compute.machine(ask.id);
  const [label, setLabel] = useState(m?.name ?? '');
  const [bid, setBid] = useState(((m?.hourlyCents ?? 0) / 100).toFixed(2));
  const [refused, setRefused] = useState<string>();
  if (!m) return null;
  const act = (text: string, tone: 'primary' | 'danger', run: () => void): React.JSX.Element => (
    <>
      <Button onClick={onClose}>Cancel</Button>
      <Button tone={tone} onClick={() => (run(), onClose())}>
        {text}
      </Button>
    </>
  );
  const command = `ssh -p ${m.ssh.port} ${m.ssh.user}@${m.ssh.host} -L 8080:localhost:8080`;
  switch (ask.kind) {
    case 'stop':
      return (
        <Modal
          open
          onClose={onClose}
          title='Stop instance'
          footer={act('Stop', 'primary', () => compute.stop(m.id))}
        >
          <p className='text-sm text-neutral-700'>
            The GPU charge ends, the disk stays on the host and costs {rate(diskRates(m).running)}/hr. Someone
            else can rent the GPU meanwhile; then the instance waits until it is free again.
          </p>
        </Modal>
      );
    case 'destroy':
      return (
        <Modal
          open
          onClose={onClose}
          title='Destroy instance'
          footer={act('Destroy', 'danger', () => compute.terminate(m.id))}
        >
          <Note tone='error'>
            This deletes {gpuLabel(m)} ({m.id}) and all data on it. It cannot be undone.
          </Note>
        </Modal>
      );
    case 'label':
      return (
        <Modal
          open
          onClose={onClose}
          title='Label instance'
          footer={act('Save', 'primary', () => label.trim() && cloud.editPod(m.id, { name: label.trim() }))}
        >
          <Field label='Label'>
            <Input
              name='label'
              autoFocus
              value={label}
              maxLength={60}
              onChange={(e) => setLabel(e.target.value)}
            />
          </Field>
        </Modal>
      );
    case 'bid':
      return (
        <Modal
          open
          onClose={onClose}
          title='Change bid'
          footer={
            <>
              <Button onClick={onClose}>Cancel</Button>
              <Button
                tone='primary'
                onClick={() => {
                  const result = cloud.setBid(m.id, Math.round(Number(bid) * 100));
                  if (result.ok) onClose();
                  else setRefused(result.message);
                }}
              >
                Save Bid
              </Button>
            </>
          }
        >
          <Field
            label='Bid price ($/hr)'
            hint={`The highest bid runs and pays what it bids. The minimum here is ${rate(m.bid?.minimumCents ?? 0)}/hr${m.bid?.rivalCents ? `, and somebody bids ${rate(m.bid.rivalCents)}/hr now` : ''}.`}
            error={refused}
          >
            <Input
              name='bid'
              inputMode='decimal'
              autoFocus
              value={bid}
              onChange={(e) => setBid(e.target.value)}
            />
          </Field>
        </Modal>
      );
    case 'log':
      return (
        <Modal open onClose={onClose} title='Instance Logs' wide>
          <LogView id={m.id} />
        </Modal>
      );
    case 'ssh':
      return (
        <Modal open onClose={onClose} title='SSH Connection'>
          <div className='grid grid-cols-1 gap-3 text-sm'>
            <p className='text-neutral-600'>Direct ssh connect:</p>
            <div className='flex items-center rounded-md bg-[#11141c] pl-3 text-neutral-100'>
              <code className='thin-scrollbar min-w-0 flex-1 overflow-x-auto py-2.5 text-xs whitespace-nowrap'>
                {command}
              </code>
              <CopyButton text={command} className='grid size-10 shrink-0 place-items-center' />
            </div>
            {!m.authorizedKeys?.length && (
              <Note tone='warning'>
                No SSH key was saved when this instance was created, so it refuses every login. Keys added
                later only reach new instances.
              </Note>
            )}
          </div>
        </Modal>
      );
    case 'failed':
      return (
        <Modal
          open
          onClose={onClose}
          title='Could not start the instance'
          footer={<Button onClick={onClose}>Close</Button>}
        >
          <Note tone='error'>{(ask.message ?? '').replace('this pod', 'this instance')}</Note>
        </Modal>
      );
  }
}

export function Instances({ openId, go }: { openId?: string; go: (to: string) => void }): React.JSX.Element {
  const machines = useMachines('pod').filter((m) => m.provider === 'vast');
  const [sku, setSku] = useState('');
  const [state, setState] = useState('');
  const [open, setOpen] = useState<string[]>(openId ? [openId] : []);
  const [ask, setAsk] = useState<Ask | null>(null);
  const shown = machines.filter(
    (m) =>
      (!sku || m.skuId === sku) &&
      (!state || (state === 'up' ? isUp(m.status) || isBusy(m.status) : !isUp(m.status) && !isBusy(m.status)))
  );
  const allOpen = shown.length > 0 && shown.every((m) => open.includes(m.id));
  return (
    <div className='mx-auto max-w-[1240px] px-4 py-5 @3xl:px-6'>
      <h1 className='mb-3 text-lg'>
        <b className='font-semibold'>Instances</b> ({machines.length})
      </h1>
      {machines.length === 0 ? (
        <Panel className='grid grid-cols-1 justify-items-center gap-4 px-6 py-16 text-center text-sm text-neutral-600'>
          You have no instances.
          <Button tone='primary' onClick={() => go('/create/')}>
            Search for a GPU
          </Button>
        </Panel>
      ) : (
        <Panel className='p-3 @3xl:p-4'>
          <div className='mb-3 flex flex-wrap items-center gap-2'>
            <PillSelect aria-label='GPU' value={sku} onChange={(e) => setSku(e.target.value)}>
              <option value=''>All GPUs</option>
              {[...new Set(machines.map((m) => m.skuId))].map((id) => (
                <option key={id} value={id}>
                  {skuName(id)}
                </option>
              ))}
            </PillSelect>
            <PillSelect aria-label='Status' value={state} onChange={(e) => setState(e.target.value)}>
              <option value=''>All Statuses</option>
              <option value='up'>Active</option>
              <option value='down'>Inactive</option>
            </PillSelect>
            <span className='flex-1' />
            <button
              type='button'
              className='flex items-center gap-1 text-[13px] font-medium text-[#2f5bff]'
              onClick={() => setOpen(allOpen ? [] : shown.map((m) => m.id))}
            >
              {allOpen ? 'Collapse All' : 'Expand All'}
              <ChevronDown size={15} className={cn(allOpen && 'rotate-180')} />
            </button>
          </div>
          <ul className='grid grid-cols-1 gap-3'>
            {shown.map((m) => (
              <Instance
                key={m.id}
                machine={m}
                open={open.includes(m.id)}
                onToggle={() =>
                  setOpen(open.includes(m.id) ? open.filter((id) => id !== m.id) : [...open, m.id])
                }
                ask={setAsk}
              />
            ))}
          </ul>
          {shown.length === 0 && (
            <p className='py-10 text-center text-sm text-neutral-500'>No instance matches the filters.</p>
          )}
        </Panel>
      )}
      {ask && <Questions key={`${ask.kind}:${ask.id}`} ask={ask} onClose={() => setAsk(null)} />}
    </div>
  );
}
