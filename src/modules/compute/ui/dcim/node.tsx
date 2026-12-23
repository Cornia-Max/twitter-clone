import { useState } from 'react';
import cn from 'clsx';
import { SquareTerminal } from 'lucide-react';
import { DAY, HOUR, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, toast } from '@/os/api';
import { LineChart } from '@/ui/charts';
import { CopyButton } from '@/ui/code-block';
import { usd } from '@/world/money';
import { compute, datacenter, useSeries, useStatusHistory, useTelemetry, useWorkOrders } from '../../engine';
import { HOST_FEE } from '../../engine/datacenter/rental';
import { dateOnly, dateTime, isUp, rate, skuName } from '../shared/labels';
import {
  Button,
  Cell,
  CHART,
  Empty,
  Field,
  Input,
  LinkButton,
  Meter,
  Modal,
  NodeStatus,
  Note,
  Panel,
  Select,
  Stat,
  Stats,
  Table
} from './kit';
import { kw, MONTH_HOURS } from './logic';
import { PayoutSelect } from './pay';
import { AvailabilityBars } from './site';
import { WorkList } from './work';
import type {} from '@/contracts/crime';
import type { OwnedNode, TelemetryMetric } from '@/contracts/compute';

const SPANS = { '1h': HOUR, '6h': 6 * HOUR, '24h': DAY, '7d': 7 * DAY };
type Span = keyof typeof SPANS;
const CHARTS: {
  title: string;
  metric: TelemetryMetric;
  unit: (y: number) => string;
  max?: number;
  colour: string;
}[] = [
  {
    title: 'GPU utilization',
    metric: 'gpu',
    unit: (y) => `${Math.round(y)}%`,
    max: 100,
    colour: 'var(--chart-1)'
  },
  {
    title: 'Hottest GPU',
    metric: 'temperature',
    unit: (y) => `${Math.round(y)}°C`,
    colour: 'var(--chart-3)'
  },
  {
    title: 'GPU power',
    metric: 'power',
    unit: (y) => (y >= 1000 ? `${(y / 1000).toFixed(1)} kW` : `${Math.round(y)} W`),
    colour: 'var(--chart-2)'
  },
  {
    title: 'GPU memory',
    metric: 'vram',
    unit: (y) => `${Math.round(y)}%`,
    max: 100,
    colour: 'var(--chart-4)'
  }
];

function Chart({
  node,
  span,
  title,
  metric,
  unit,
  max,
  colour
}: (typeof CHARTS)[number] & { node: OwnedNode; span: number }): React.JSX.Element {
  const points = useSeries(node.id, metric, span);
  return (
    <Panel title={title}>
      <LineChart
        label={title}
        height={150}
        area
        yDomain={max ? [0, max] : undefined}
        formatY={unit}
        series={[{ name: title, color: colour, points }]}
        empty='No measurements yet'
      />
    </Panel>
  );
}

function RentDialog({ node, onClose }: { node: OwnedNode; onClose: () => void }): React.JSX.Element {
  const typical = datacenter.rentalMarket(node.skuId);
  const [price, setPrice] = useState(
    ((node.rental?.pricePerGpuCents ?? typical.medianCents) / 100).toFixed(2)
  );
  const [to, setTo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cents = Math.round(Number(price) * 100);
  const market = cents > 0 ? datacenter.rentalMarket(node.skuId, cents) : null;
  const gpus = node.gpuCount - (node.deadGpus?.length ?? 0);
  const expected = market ? cents * gpus * MONTH_HOURS * market.expectedOccupancy * (1 - HOST_FEE) : 0;
  const list = (): void => {
    const result = datacenter.listForRent(node.id, cents, to);
    if (!result.ok) return setError(result.message ?? 'The server could not be listed.');
    toast(`${node.name} is listed on Vast.ai`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`Rent out ${node.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={list}>
            {node.rental ? 'Change listing' : 'List on Vast.ai'}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4 text-[13px]'>
        <p>
          Renters use the server through the Vast.ai marketplace while your own work is not running on it. The
          platform keeps {HOST_FEE * 100}% and pays out every Friday.
        </p>
        <Field
          label='Price per GPU and hour ($)'
          hint={`${skuName(node.skuId)} rents for ${rate(typical.medianCents)} in the middle of the market.`}
        >
          <Input
            name='price'
            inputMode='decimal'
            value={price}
            onChange={(e) => (setPrice(e.target.value.replace(/[^\d.]/g, '')), setError(null))}
          />
        </Field>
        {market && (
          <p className='text-[#9fa0ab]'>
            At this price similar servers are rented {Math.round(market.expectedOccupancy * 100)}% of the
            time: about <b className='font-medium text-white'>{usd(Math.round(expected))}</b> a month after
            the fee.
          </p>
        )}
        <PayoutSelect value={to} onChange={(id) => (setTo(id), setError(null))} />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function Rental({ node, onList }: { node: OwnedNode; onList: () => void }): React.JSX.Element {
  const { rental } = node;
  return (
    <Panel
      title='Renting out'
      actions={
        <>
          {rental && !rental.unlisting && (
            <Button
              small
              onClick={() => (
                datacenter.unlist(node.id),
                toast(rental.contract ? 'No new renters after this contract' : 'Listing removed')
              )}
            >
              Unlist
            </Button>
          )}
          <Button
            small
            tone={rental ? 'secondary' : 'primary'}
            disabled={!isUp(node.status)}
            onClick={onList}
          >
            {rental ? 'Change price' : 'List on Vast.ai'}
          </Button>
        </>
      }
    >
      {rental ? (
        <dl className='grid grid-cols-2 gap-x-6 gap-y-2 text-[13px] tabular-nums @2xl:grid-cols-4'>
          {(
            [
              ['Price', `${rate(rental.pricePerGpuCents)} per GPU-hour`],
              [
                'Now',
                rental.contract
                  ? `Rented until ${dateTime(rental.contract.endsAt)}`
                  : rental.unlisting
                    ? 'Ending'
                    : 'Waiting for a renter'
              ],
              ['Earned', usd(Math.round(rental.earnedCents))],
              ['Host reliability', `${(rental.reliability * 100).toFixed(2)}%`]
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <dt className='text-xs text-[#8e8f9a]'>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className='text-[13px] text-[#9fa0ab]'>
          Not listed. {skuName(node.skuId)} goes for {rate(datacenter.rentalMarket(node.skuId).medianCents)}{' '}
          per GPU-hour.
        </p>
      )}
    </Panel>
  );
}

function Confirm({
  node,
  kind,
  onClose,
  go
}: {
  node: OwnedNode;
  kind: 'off' | 'cycle' | 'remove';
  onClose: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null);
  const title = { off: 'Power off', cycle: 'Power cycle', remove: 'Take out of service' }[kind];
  const run = (): void => {
    const result = kind === 'remove' ? datacenter.uninstall(node.id) : datacenter.power(node.id, kind);
    if (!result.ok) return setError(result.message ?? 'That did not work.');
    if (kind === 'remove') {
      toast(`${node.name} is back in stock`);
      go(`/site/${node.datacenterId}/hardware`);
    } else toast(kind === 'off' ? `${node.name} is powering off` : `${node.name} is rebooting`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`${title}: ${node.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='danger' onClick={run}>
            {title}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-3 text-[13px]'>
        {node.load.length > 0 && (
          <Note tone='warning'>
            Running now and interrupted by this: {node.load.map((l) => l.label).join(', ')}.
          </Note>
        )}
        <p>
          {kind === 'remove'
            ? 'The server is unracked and its disks are wiped. The hardware goes to the storage room, where you can sell or reinstall it.'
            : kind === 'off'
              ? 'The BMC cuts power immediately. The server stays off until you turn it on.'
              : 'The BMC cuts power and turns it on again. Booting takes a few minutes.'}
        </p>
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

function Smi({ node }: { node: OwnedNode }): React.JSX.Element {
  useNow(5 * SECOND);
  return (
    <Panel title='nvidia-smi'>
      <pre className='thin-scrollbar overflow-x-auto rounded-[2px] bg-[#0b0c0e] p-3 font-mono text-[11px] leading-[15px] text-[#d8d9e4]'>
        {isUp(node.status)
          ? compute.nvidiaSmi(node.id)
          : `ssh: connect to host ${node.ssh.host} port 22: No route to host`}
      </pre>
    </Panel>
  );
}

export function NodePage({ node, go }: { node: OwnedNode; go: (to: string) => void }): React.JSX.Element {
  const now = useNow(MINUTE / 2);
  const t = useTelemetry(node.id, 3 * SECOND);
  const site = datacenter.site(node.datacenterId);
  const work = useWorkOrders({ machineId: node.id });
  const history = useStatusHistory(node.id);
  const [span, setSpan] = useState<Span>('6h');
  const Copies = tryService('crime')?.Copies;
  const [asking, setAsking] = useState<'off' | 'cycle' | 'remove' | null>(null);
  const [renting, setRenting] = useState(false);
  const model = datacenter.catalogue().find((m) => m.id === node.modelId);
  const up = isUp(node.status);
  const evidence = work.filter((w) => w.evidence);
  const openWork = work.filter((w) => !['done', 'canceled'].includes(w.status));
  const draw = t?.gpus.reduce((sum, g) => sum + g.powerWatts, 0) ?? 0;
  const events = [
    ...evidence.map((w) => ({
      at: w.createdAt,
      source: w.component === 'gpu' ? 'kernel' : 'BMC',
      text: w.evidence ?? ''
    })),
    ...history.map((h) => ({
      at: h.at,
      source: 'status',
      text: `${h.status}${h.reason ? `: ${h.reason}` : ''}`
    }))
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 40);
  const ssh = `ssh ${node.ssh.user}@${node.ssh.host}`;
  const turnOn = (): void => {
    const result = datacenter.power(node.id, 'on');
    toast(result.ok ? `${node.name} is booting` : (result.message ?? 'The server does not power on.'));
  };
  return (
    <div className='grid grid-cols-1 gap-2 p-2 @3xl:p-3'>
      <Panel>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div className='min-w-0'>
            <h1 className='flex flex-wrap items-center gap-x-3 text-lg font-medium text-white'>
              {node.name}
              <span className='text-[13px] font-normal text-[#ccccdc]'>
                <NodeStatus status={node.status} />
              </span>
            </h1>
            <p className='text-xs text-[#8e8f9a]'>
              {model?.name}, serial {node.serial}, rack {node.rack} U{node.unit}
              {node.units > 1 ? ` to U${node.unit + node.units - 1}` : ''}
            </p>
          </div>
          <div className='flex flex-wrap gap-1.5'>
            <Button disabled={!up} onClick={() => openApp('terminal', `/?machine=${node.id}`)}>
              <SquareTerminal size={15} /> Terminal
            </Button>
            {node.status === 'stopped' ? (
              <Button tone='primary' onClick={turnOn}>
                Power on
              </Button>
            ) : (
              <>
                <Button onClick={() => setAsking('cycle')}>Power cycle</Button>
                <Button onClick={() => setAsking('off')}>Power off</Button>
              </>
            )}
            <Button onClick={() => setAsking('remove')}>Uninstall</Button>
          </div>
        </div>
      </Panel>
      {node.statusReason && node.status !== 'running' && (
        <Note
          tone={
            node.status === 'degraded' || node.status === 'starting' || node.status === 'stopped'
              ? 'warning'
              : 'error'
          }
        >
          {node.statusReason}
          {node.statusSince ? `, since ${dateTime(node.statusSince)}` : ''}
        </Note>
      )}
      <Stats>
        <Stat
          label='GPUs'
          value={node.gpuCount}
          detail={
            node.deadGpus?.length
              ? `${skuName(node.skuId)}, ${node.deadGpus.length} off the bus`
              : skuName(node.skuId)
          }
          level={node.deadGpus?.length ? 'bad' : 'plain'}
        />
        <Stat label='GPU power' value={kw(draw / 1000)} detail={`${kw(node.watts / 1000)} rated system`} />
        <Stat label='CPU' value={`${Math.round(t?.cpuPercent ?? 0)}%`} detail={`${node.vcpus} threads`} />
        <Stat label='Memory' value={Math.round(t?.ramUsedGb ?? 0)} unit={`/ ${node.ramGb} GB`} />
        <Stat
          label='Energy used'
          value={node.energyKwh.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          unit='kWh'
          detail={`since ${dateOnly(node.installedAt)}`}
        />
        <Stat
          label='Warranty'
          value={
            node.warrantyUntil > now
              ? new Date(node.warrantyUntil).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
              : 'Expired'
          }
          level={node.warrantyUntil > now ? 'plain' : 'warning'}
          detail={`Bought ${node.used ? 'used' : 'new'} for ${usd(node.costCents, { compact: node.costCents > 1e8 })}`}
        />
      </Stats>
      <div className='grid grid-cols-1 items-start gap-2 @5xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]'>
        <Panel title='Sensors' flush>
          {up && t ? (
            <Table head={['GPU', 'Utilization', 'Memory', 'Temperature', 'Power', 'Fan']} right={[3, 4, 5]}>
              {t.gpus.map((g) => (
                <tr key={g.index} className={cn(g.dead && 'text-[#f2495c]')}>
                  <Cell>
                    {g.index}
                    {g.dead && <span className='ml-2 text-xs text-[#f2495c]'>Off the bus</span>}
                  </Cell>
                  <Cell>
                    <span className='flex min-w-24 items-center gap-2'>
                      <Meter
                        share={g.utilization / 100}
                        label={`GPU ${g.index} utilization`}
                        warnAt={2}
                        badAt={3}
                      />
                      <span className='w-9 text-right text-xs'>{Math.round(g.utilization)}%</span>
                    </span>
                  </Cell>
                  <Cell>
                    {(g.memoryUsedMiB / 1024).toFixed(1)} / {Math.round(g.memoryTotalMiB / 1024)} GB
                  </Cell>
                  <Cell
                    right
                    className={
                      g.temperatureC >= 85
                        ? 'text-[#f2495c]!'
                        : g.temperatureC >= 78
                          ? 'text-[#ff9830]!'
                          : undefined
                    }
                  >
                    {g.dead ? '-' : `${Math.round(g.temperatureC)}°C`}
                  </Cell>
                  <Cell right>{g.dead ? '-' : `${Math.round(g.powerWatts)} / ${g.powerLimitWatts} W`}</Cell>
                  <Cell right>{g.fanPercent === undefined ? '-' : `${Math.round(g.fanPercent)}%`}</Cell>
                </tr>
              ))}
            </Table>
          ) : (
            <Empty>The server does not answer.</Empty>
          )}
        </Panel>
        <Panel title='Event log' flush>
          {events.length ? (
            <ol className='thin-scrollbar max-h-80 overflow-y-auto border-t border-[#25272d] font-mono text-[11px] leading-4'>
              {events.map((e, i) => (
                <li
                  key={`${e.at}:${i}`}
                  className='grid grid-cols-[92px_1fr] gap-2 px-3 py-1.5 odd:bg-white/2'
                >
                  <time className='text-[#8e8f9a]'>
                    {new Date(e.at).toLocaleString('en-GB', {
                      month: 'short',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                  </time>
                  <span className={cn('break-words', e.source !== 'status' && 'text-[#ff9f6b]')}>
                    {e.source}: {e.text}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <Empty>No errors logged.</Empty>
          )}
        </Panel>
      </div>
      {openWork.length > 0 && (
        <Panel title='Tickets' flush>
          <WorkList orders={openWork} go={go} hideSite />
        </Panel>
      )}
      <Smi node={node} />
      <div className='flex items-center justify-between px-1 pt-1'>
        <h2 className='text-[13px] font-medium'>Telemetry</h2>
        <Select
          aria-label='Period'
          className='h-7! w-36!'
          value={span}
          onChange={(e) => setSpan(e.target.value as Span)}
        >
          <option value='1h'>Last hour</option>
          <option value='6h'>Last 6 hours</option>
          <option value='24h'>Last 24 hours</option>
          <option value='7d'>Last 7 days</option>
        </Select>
      </div>
      <div className={cn('grid grid-cols-1 gap-2 @3xl:grid-cols-2', CHART)}>
        {CHARTS.map((c) => (
          <Chart key={c.metric} node={node} span={SPANS[span]} {...c} />
        ))}
      </div>
      <Panel title='Availability'>
        <AvailabilityBars nodes={[node]} now={now} />
      </Panel>
      {Copies && (
        <Panel title='Copy and encryption'>
          <Copies node={node} />
        </Panel>
      )}
      <Rental node={node} onList={() => setRenting(true)} />
      <Panel title='Access'>
        <div className='flex items-center rounded-[2px] bg-[#0b0c0e] pl-3'>
          <code className='thin-scrollbar min-w-0 flex-1 overflow-x-auto py-2 font-mono text-xs whitespace-nowrap'>
            {ssh}
          </code>
          <CopyButton text={ssh} />
        </div>
        <p className='mt-2 text-xs text-[#8e8f9a]'>
          {node.image}, {node.diskGb.toLocaleString('en-US')} GB of storage at /workspace. At{' '}
          <LinkButton className='text-xs' onClick={() => go(`/site/${node.datacenterId}`)}>
            {site?.name}
          </LinkButton>
          .
        </p>
      </Panel>
      {asking && <Confirm node={node} kind={asking} onClose={() => setAsking(null)} go={go} />}
      {renting && <RentDialog node={node} onClose={() => setRenting(false)} />}
    </div>
  );
}
