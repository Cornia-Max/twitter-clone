import cn from 'clsx';
import { Check, HardDrive } from 'lucide-react';
import { service } from '@/kernel/services';
import { count, plural } from '@/ui/format';
import { regionName } from '../../engine/catalog';
import { perGpu } from '../../engine/filters';
import { Badge, LinkButton, Note, Select } from '../kit/controls';
import { rate } from '../labels';
import { choiceOf, draft, narrowed, patch, switchTo } from './draft';
import { PriceHistory } from './history';
import type { ReactNode } from 'react';
import type { GpuGroup, VmOffer } from '../../engine/catalog';
import type { Choice } from './draft';

const cheapest = (offers: VmOffer[]): VmOffer =>
  offers.reduce((a, b) => (b.hourlyCents < a.hourlyCents ? b : a));
function by<K>(offers: VmOffer[], key: (offer: VmOffer) => K): [K, VmOffer[]][] {
  const groups = new Map<K, VmOffer[]>();
  for (const offer of offers) groups.set(key(offer), [...(groups.get(key(offer)) ?? []), offer]);
  return [...groups];
}

export const Part = ({
  title,
  hint,
  children
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <section className='grid gap-3'>
    <div className='flex flex-wrap items-baseline gap-x-3 gap-y-1'>
      <h2 className='font-mono text-sm'>{title}</h2>
      {hint && <p className='text-xs text-(--muted)'>{hint}</p>}
    </div>
    {children}
  </section>
);

/** One of several cards; the chosen one has a blue frame and a check. */
export const Pick = ({
  chosen,
  onPick,
  children,
  className
}: {
  chosen: boolean;
  onPick: () => void;
  children: ReactNode;
  className?: string;
}): React.JSX.Element => (
  <button
    type='button'
    role='radio'
    aria-checked={chosen}
    onClick={onPick}
    className={cn(
      'relative flex min-w-0 cursor-pointer flex-col items-stretch border p-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-(--ink)',
      chosen ? 'border-(--accent) bg-(--accent)/8' : 'border-(--hair) bg-(--inner) hover:border-(--muted)',
      className
    )}
  >
    {chosen && (
      <span className='absolute top-0 right-0 grid size-5 place-items-center bg-(--accent) text-white'>
        <Check aria-hidden size={12} />
      </span>
    )}
    {children}
  </button>
);

const TYPES = [
  {
    spot: true,
    label: 'Spot',
    text: 'Lowest price. The provider can reclaim it at any time, without warning.'
  },
  { spot: false, label: 'Dedicated', text: 'Not reclaimed once it is deployed. For work that must not stop.' }
];

export function Configure({
  group,
  offer,
  onOffer,
  go
}: {
  group: GpuGroup;
  offer: VmOffer;
  onOffer: (offer: VmOffer) => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const d = draft.use((s) => s);
  const choice = choiceOf(offer);
  const lists = narrowed(group, choice);
  const change = (part: Partial<Choice>): void => {
    const next = switchTo(group, choice, part);
    if (next) onOffer(next);
  };
  const counts = by(lists.gpuCount, (o) => o.gpuCount).sort(([a], [b]) => a - b);
  const lowest = Math.min(...counts.map(([, offers]) => perGpu(cheapest(offers))));
  const regions = by(lists.cluster, (o) => o.vm.cluster).sort(
    ([, a], [, b]) => cheapest(a).hourlyCents - cheapest(b).hourlyCents
  );
  const machines = lists.cluster
    .filter((o) => o.vm.cluster === choice.cluster)
    .sort((a, b) => a.hourlyCents - b.hourlyCents);

  const { vm } = offer;
  const cloud = service('cloud');
  const sellsVolumes = cloud
    .vmVolumeRegions()
    .some((r) => r.operator === vm.operator && r.cluster === vm.cluster);
  const volumes = cloud.vmVolumes().filter((v) => v.operator === vm.operator && v.cluster === vm.cluster);

  return (
    <div className='grid gap-8'>
      <Part title='Instance type'>
        <div role='radiogroup' aria-label='Instance type' className='grid gap-3 @2xl:grid-cols-2'>
          {TYPES.map((type) => {
            const offers = lists.spot.filter((o) => choiceOf(o).spot === type.spot);
            if (!offers.length)
              return (
                <div
                  key={type.label}
                  className='border border-dashed border-(--hair) p-3.5 text-xs text-(--muted)'
                >
                  <p className='text-sm'>{type.label}</p>
                  <p className='mt-1.5'>No stock right now</p>
                </div>
              );
            return (
              <Pick
                key={type.label}
                chosen={choice.spot === type.spot}
                onPick={() => change({ spot: type.spot })}
              >
                <span className='flex items-baseline gap-2 pr-5'>
                  <span className='text-sm font-medium'>{type.label}</span>
                  <span className='text-xs text-(--muted)'>
                    {group.bareMetal ? 'Bare Metal' : 'Virtual Machine'}
                  </span>
                  <span className='ml-auto font-mono text-xs'>
                    from {rate(cheapest(offers).hourlyCents)}/hr
                  </span>
                </span>
                <span className='mt-1.5 block text-xs leading-5 text-(--muted)'>{type.text}</span>
              </Pick>
            );
          })}
        </div>
      </Part>

      <Part title='Choose Provider'>
        <div role='radiogroup' aria-label='Provider' className='grid gap-3 @xl:grid-cols-2 @7xl:grid-cols-3'>
          {by(lists.operator, (o) => o.vm.operator).map(([operator, offers]) => (
            <Pick key={operator} chosen={operator === choice.operator} onPick={() => change({ operator })}>
              <span className='flex items-baseline gap-2 pr-5'>
                <span className='text-sm font-medium'>{offers[0].vm.operatorName}</span>
                <span className='text-xs text-(--muted)'>{plural(offers.length, 'config')}</span>
              </span>
              <span className='mt-3 grid grid-cols-2 gap-2 text-xs text-(--muted)'>
                <span className='grid gap-0.5'>
                  Starting Price
                  <span className='font-mono text-(--ink)'>{rate(cheapest(offers).hourlyCents)}/hr</span>
                </span>
                <span className='grid gap-0.5'>
                  Regions
                  <span className='font-mono text-(--ink)'>
                    {new Set(offers.map((o) => o.vm.cluster)).size}
                  </span>
                </span>
              </span>
              <span className='mt-3 flex flex-wrap gap-1.5'>
                {offers.every((o) => !o.vm.canStop) && <Badge tone='amber'>Cannot be stopped</Badge>}
                {offers.some((o) => o.vm.liveSpotPrice) && <Badge tone='line'>Live price</Badge>}
              </span>
            </Pick>
          ))}
        </div>
      </Part>

      <Part title='GPU Count' hint={`${group.vramGb} GB of memory each`}>
        <div
          role='radiogroup'
          aria-label='GPU count'
          className='grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-4'
        >
          {counts.map(([gpuCount, offers]) => {
            const best = cheapest(offers);
            const places = new Set(offers.map((o) => o.vm.cluster)).size;
            return (
              <Pick key={gpuCount} chosen={gpuCount === choice.gpuCount} onPick={() => change({ gpuCount })}>
                <span className='flex items-baseline gap-2'>
                  <span className='font-mono text-xl'>x{gpuCount}</span>
                  <span className='text-[11px] text-(--muted)'>
                    {gpuCount === 1 ? 'Single GPU' : 'Multi GPU'}
                  </span>
                </span>
                <span className='mt-2 block font-mono text-xs'>From {rate(best.hourlyCents)}/hr</span>
                <span className='mt-1 block text-[11px] text-(--muted)'>
                  {gpuCount > 1 && (
                    <>
                      <span
                        className={cn(perGpu(best) <= lowest + 0.01 && counts.length > 1 && 'text-(--good)')}
                      >
                        {rate(perGpu(best))} per GPU
                      </span>
                      {' · '}
                    </>
                  )}
                  {plural(places, 'region')}
                </span>
              </Pick>
            );
          })}
        </div>
      </Part>

      <div className='grid gap-6 @3xl:grid-cols-2'>
        <Part title='Region'>
          <Select
            label='Region'
            value={choice.cluster}
            onChange={(cluster) => change({ cluster })}
            options={regions.map(([cluster, offers]) => ({
              value: cluster,
              label: regionName(cluster),
              detail: `${rate(cheapest(offers).hourlyCents)}/hr`
            }))}
          />
        </Part>
        <Part title='Machine'>
          <Select
            label='Machine'
            value={offer.id}
            disabled={machines.length < 2}
            onChange={(id) => {
              const next = machines.find((o) => o.id === id);
              if (next) onOffer(next);
            }}
            options={machines.map((o) => ({
              value: o.id,
              label: `${o.vcpus} vCPUs · ${o.ramGb} GB RAM · ${count(o.vm.storageGb)} GB`,
              detail: `${rate(o.hourlyCents)}/hr`
            }))}
          />
        </Part>
        <Part title='Operating System'>
          <Select
            label='Operating system'
            value={d.os || vm.osOptions[0]}
            onChange={(os) => patch({ os })}
            options={vm.osOptions.map((os) => ({ value: os, label: os }))}
          />
        </Part>
        <Part title='Storage'>
          <p className='flex h-10 items-center gap-2.5 border border-(--hair) bg-(--inner) px-3 text-[13px]'>
            <HardDrive aria-hidden size={14} className='text-(--muted)' />
            {count(vm.storageGb)} GB
            <span className='ml-auto text-xs text-(--good)'>Included</span>
          </p>
        </Part>
      </div>

      {sellsVolumes && (
        <Part title='Volume' hint='Optional. Mounted at /workspace and kept when the instance ends.'>
          {volumes.length ? (
            <Select
              label='Volume'
              value={d.volumeId ?? ''}
              onChange={(id) => patch({ volumeId: id || null })}
              options={[
                { value: '', label: 'No volume' },
                ...volumes.map((v) => ({
                  value: v.id,
                  label: v.name,
                  detail: `${count(v.sizeGb)} GB`
                }))
              ]}
            />
          ) : (
            <p className='text-xs leading-5 text-(--muted)'>
              You have no volume in {regionName(vm.cluster)}.{' '}
              <LinkButton
                onClick={() =>
                  go(`/volumes/new?region=${encodeURIComponent(`${vm.operator}:${vm.cluster}`)}`)
                }
              >
                Create one
              </LinkButton>
            </p>
          )}
        </Part>
      )}

      <Note tone={vm.canStop ? 'blue' : 'amber'}>
        <p>
          <strong className='font-semibold text-(--ink)'>
            {vm.canStop
              ? 'You can stop this instance.'
              : (vm.noStopReason ?? 'This instance cannot be stopped.')}
          </strong>{' '}
          {vm.canStop
            ? 'Stop releases the GPU, keeps the disk and the IP address, and bills storage only. Starting again depends on stock.'
            : 'Shutting it down from inside changes nothing on the bill.'}
        </p>
        <p className='mt-1.5'>
          Minimum runtime on {vm.operatorName}: {vm.minimumMinutes} minutes. You can terminate the instance
          after that, and time spent stopped does not count.
        </p>
      </Note>

      <PriceHistory key={offer.id} offer={offer} />
    </div>
  );
}
