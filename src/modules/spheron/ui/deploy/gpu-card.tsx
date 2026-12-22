import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, Bell, BellOff, Cloud, MapPin, Zap } from 'lucide-react';
import { count, plural } from '@/ui/format';
import { alerts, cancelAlert } from '../../engine/alerts';
import { regionName } from '../../engine/catalog';
import { isSpot, perGpu } from '../../engine/filters';
import { Badge, Outline } from '../kit/controls';
import { VendorMark } from '../kit/icons';
import { Panel } from '../kit/panel';
import { rate } from '../labels';
import { NotifyDialog } from './notify';
import type { SoldOutGpu } from '@/contracts/compute';
import type { GpuGroup, VmOffer } from '../../engine/catalog';

/** A statement about a machine, shown only when it holds for every offer behind the card. */
const all = (offers: VmOffer[], test: (offer: VmOffer) => boolean): boolean => offers.every(test);

/** The CUDA release every image of these offers ships, if they agree. */
export function cudaOf(offers: VmOffer[]): string | null {
  const versions = offers.flatMap((o) =>
    o.vm.osOptions.map((os) => /cuda\s?(\d\d)/i.exec(os)?.[1]).filter((v): v is string => !!v)
  );
  if (!versions.length) return null;
  const sorted = [...new Set(versions)].sort();
  return sorted.length > 1 ? `CUDA ${sorted[0]} to ${sorted.at(-1)}` : `CUDA ${sorted[0]}`;
}

function TypeRow({ label, offers }: { label: string; offers: VmOffer[] }): React.JSX.Element {
  const best = offers.reduce((a, b) => (b.hourlyCents < a.hourlyCents ? b : a));
  return (
    <div className='flex items-baseline gap-2 py-1.5 text-xs'>
      <span className='text-(--soft)'>{label}</span>
      <span aria-hidden className='min-w-4 flex-1 border-b border-dotted border-(--line)' />
      <span className='text-(--muted)'>{count(offers.length)} in stock</span>
      <span className='font-mono'>from {rate(best.hourlyCents)}</span>
    </div>
  );
}

const Chips = ({ items, max = 4 }: { items: string[]; max?: number }): React.JSX.Element => (
  <span className='flex flex-wrap gap-1.5' title={items.join(', ')}>
    {items.slice(0, max).map((item) => (
      <span
        key={item}
        className='border border-(--hair) bg-(--inner) px-1.5 py-0.5 text-[11px] text-(--soft)'
      >
        {item}
      </span>
    ))}
    {items.length > max && (
      <span className='px-1 py-0.5 text-[11px] text-(--muted)'>+{items.length - max} more</span>
    )}
  </span>
);

export function GpuCard({
  group,
  onPick
}: {
  group: GpuGroup;
  onPick: (offer: VmOffer) => void;
}): React.JSX.Element {
  const { offers } = group;
  const best = offers.reduce((a, b) => (b.hourlyCents < a.hourlyCents ? b : a));
  const spot = offers.filter(isSpot);
  const dedicated = offers.filter((o) => !isSpot(o));
  const cheaper = offers.reduce((a, b) => (perGpu(b) < perGpu(a) - 0.5 ? b : a), best);
  const regions = [...new Set(offers.map((o) => regionName(o.vm.cluster)))];
  const providers = [...new Set(offers.map((o) => o.vm.operatorName))];
  const cuda = cudaOf(offers);
  return (
    <Panel className='flex flex-col'>
      <div className='flex items-start gap-3 px-5 pt-5'>
        <h3 className='min-w-0 flex-1 font-mono text-lg leading-6 font-semibold'>
          {group.name}
          {group.bareMetal && ' Bare Metal'}
        </h3>
        <VendorMark gpu={group.gpuType} className='mt-1 mr-3' />
      </div>
      <div className='mt-2 flex flex-wrap gap-1.5 px-5'>
        <Badge>{count(offers.length)} available</Badge>
        <Badge tone='line'>{plural(providers.length, 'provider')}</Badge>
        <Badge tone='line'>{group.vramGb} GB</Badge>
      </div>
      <div className='mx-5 mt-4 border-y border-(--hair) py-3'>
        <div className='flex flex-wrap items-center gap-2'>
          <Zap aria-hidden size={13} className='text-(--good)' />
          <span className='text-xs text-(--good)'>Best Available Price</span>
          {isSpot(best) && <Badge tone='amber'>Spot</Badge>}
          <span className='ml-auto font-mono text-lg font-semibold text-(--good)'>
            {rate(best.hourlyCents)}
            <span className='text-xs font-normal text-(--muted)'>/hr</span>
          </span>
        </div>
        {cheaper !== best && cheaper.gpuCount > 1 && (
          <p className='mt-1 text-right text-[11px] text-(--muted)'>
            {rate(perGpu(cheaper))} per GPU with {cheaper.gpuCount} GPUs
          </p>
        )}
        <div className='mt-1.5'>
          {spot.length > 0 && <TypeRow label='Spot VMs' offers={spot} />}
          {dedicated.length > 0 && (
            <TypeRow label={group.bareMetal ? 'Dedicated servers' : 'Dedicated VMs'} offers={dedicated} />
          )}
        </div>
      </div>
      <div className='grid gap-3 px-5 pt-3 text-xs'>
        <div>
          <p className='text-(--muted)'>Best Available Offer</p>
          <p className='mt-1 font-mono text-[12px]'>
            {best.gpuCount}x GPU · {best.vcpus} vCPUs · {best.ramGb} GB RAM · {count(best.vm.storageGb)} GB
          </p>
        </div>
        <div className='flex flex-wrap gap-1.5'>
          <Badge tone='line'>{group.bareMetal ? 'Bare Metal' : 'Virtual Machine'}</Badge>
          {group.interconnect && <Badge tone='line'>{group.interconnect}</Badge>}
          {all(offers, (o) => o.vm.canStop) && <Badge tone='line'>Can be stopped</Badge>}
          {all(offers, (o) => !o.vm.canStop) && <Badge tone='line'>Cannot be stopped</Badge>}
          {cuda && <Badge tone='line'>{cuda}</Badge>}
          {all(offers, (o) => o.vm.startupScripts) && <Badge tone='line'>Startup script</Badge>}
        </div>
        <div className='grid gap-1.5'>
          <p className='flex items-center gap-1.5 text-(--muted)'>
            <MapPin aria-hidden size={12} /> Regional Availability
            <span className='ml-auto'>{plural(regions.length, 'region')}</span>
          </p>
          <Chips items={regions} />
        </div>
        <div className='grid gap-1.5'>
          <p className='flex items-center gap-1.5 text-(--muted)'>
            <Cloud aria-hidden size={12} /> Available Providers
          </p>
          <Chips items={providers} />
        </div>
      </div>
      <div className='mt-auto p-5'>
        <Outline className='h-9 w-full' onClick={() => onPick(best)}>
          Configure <ArrowRight aria-hidden size={14} />
        </Outline>
      </div>
    </Panel>
  );
}

export function SoldOutCard({ gpu }: { gpu: SoldOutGpu }): React.JSX.Element {
  const [asking, setAsking] = useState(false);
  const waiting = alerts
    .use((s) => s.items)
    .find((a) => a.gpuType === gpu.gpuType && a.targetCents === undefined && a.status === 'pending');
  return (
    <Panel className='flex flex-col'>
      <div className='flex items-start gap-3 px-5 pt-5'>
        <h3 className='min-w-0 flex-1 font-mono text-lg leading-6 font-semibold text-(--muted)'>
          {gpu.gpuName}
        </h3>
        <VendorMark gpu={gpu.gpuType} className='mt-1 mr-3 opacity-60' />
      </div>
      <div className='mt-2 flex flex-wrap gap-1.5 px-5'>
        <Badge>No stock right now</Badge>
        {gpu.vramGb > 0 && <Badge tone='line'>{gpu.vramGb} GB</Badge>}
      </div>
      <p className={cn('px-5 pt-4 text-xs leading-5 text-(--muted)')}>
        {gpu.gpuCounts.length > 0
          ? `Usually offered with ${gpu.gpuCounts.join(', ')} ${gpu.gpuCounts.at(-1) === 1 ? 'GPU' : 'GPUs'}. `
          : ''}
        {waiting ? 'We email you once when it can be deployed again.' : 'Ask to be told when it is back.'}
      </p>
      <div className='mt-auto p-5'>
        {waiting ? (
          <Outline
            className='h-9 w-full'
            icon={<BellOff size={14} />}
            onClick={() => cancelAlert(waiting.id)}
          >
            Turn off
          </Outline>
        ) : (
          <Outline className='h-9 w-full' icon={<Bell size={14} />} onClick={() => setAsking(true)}>
            Notify me
          </Outline>
        )}
      </div>
      <NotifyDialog gpu={asking ? gpu : null} onClose={() => setAsking(false)} />
    </Panel>
  );
}
