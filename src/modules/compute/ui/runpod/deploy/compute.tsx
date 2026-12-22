import { useState } from 'react';
import cn from 'clsx';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Cpu, Gpu, ListFilter, Scale, Search } from 'lucide-react';
import { Popover } from '@/ui/popover';
import { cloud } from '../../../engine';
import { cityOf, dateOnly, rate } from '../../shared/labels';
import { cardsOf } from '../catalogue';
import { Button, IconButton, Input, Modal, Select, Tabs, THEME } from '../kit';
import { VolumeSelect } from './region';
import { Section, Segmented } from './section';
import type { CardSort, CloudKind, GpuCard } from '../catalogue';
import type { CloudOffer, NetworkVolume } from '@/contracts/compute';
import type { Draft } from './draft';

const BARS = { None: 0, Low: 1, Medium: 2, High: 3 };
/** How much of it is free, as three bars: the fewer, the paler. */
const Stock = ({ stock }: { stock: GpuCard['stock'] }): React.JSX.Element => (
  <span
    className='flex shrink-0 gap-1'
    role='img'
    aria-label={stock === 'None' ? 'Unavailable' : `${stock} availability`}
    title={stock === 'None' ? 'Unavailable' : `${stock} availability`}
  >
    {[1, 2, 3].map((bar) => (
      <span
        key={bar}
        className={cn(
          'h-[9px] w-4 rounded-[3.5px]',
          bar > BARS[stock]
            ? 'bg-neutral-500/25'
            : [
                '',
                'bg-blue-700/30 dark:bg-blue-500/40',
                'bg-blue-700/60 dark:bg-blue-500/70',
                'bg-blue-700 dark:bg-blue-500'
              ][BARS[stock]]
        )}
      />
    ))}
  </span>
);

const GpuTile = ({
  card,
  picked,
  onPick
}: {
  card: GpuCard;
  picked: boolean;
  onPick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    aria-pressed={picked}
    disabled={card.stock === 'None'}
    onClick={onPick}
    className={cn(
      'grid h-[110px] content-between rounded-[3.5px] border p-3.5 text-left text-xs leading-[17.5px] text-neutral-400 outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-45',
      picked ? 'border-violet-500 bg-(--rp-picked)' : 'border-(--rp-line) enabled:hover:border-(--rp-strong)'
    )}
  >
    <span className='flex items-baseline justify-between gap-2 text-neutral-50'>
      <span className='truncate text-[15.75px] leading-6 font-semibold'>{card.name}</span>
      <span className='text-sm tabular-nums'>{rate(card.fromCents)}/hr</span>
    </span>
    <span className='grid gap-1.5'>
      <span className='flex justify-between'>
        <span>{card.vramGb}GB VRAM</span>
        <span>{card.maxGpuCount} max</span>
      </span>
      <span className='flex items-center justify-between gap-1.5'>
        <span className='truncate tracking-[-0.02em]'>
          {card.ramGb}GB RAM • {card.vcpus} vCPU
        </span>
        <Stock stock={card.stock} />
      </span>
    </span>
  </button>
);

function Compare({ cards, onClose }: { cards: GpuCard[]; onClose: () => void }): React.JSX.Element {
  return (
    <Modal open wide onClose={onClose} title='Compare GPUs'>
      <div className='thin-scrollbar overflow-x-auto'>
        <table className='w-full text-left text-[13px] whitespace-nowrap'>
          <thead className='text-neutral-400'>
            <tr>
              {['GPU', 'VRAM', 'On-Demand', 'Spot', '$/hr per GB', 'RAM', 'vCPU', 'Max', 'Availability'].map(
                (name) => (
                  <th key={name} className='py-2 pr-5 font-normal'>
                    {name}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody className='divide-y divide-(--rp-line)'>
            {cards.map((c) => (
              <tr key={c.skuId} className='tabular-nums'>
                <th className='py-2 pr-5 font-semibold text-neutral-50'>{c.name}</th>
                <td className='pr-5'>{c.vramGb} GB</td>
                <td className='pr-5'>{rate(c.fromCents)}</td>
                <td className='pr-5'>{c.spotCents === undefined ? '-' : rate(c.spotCents)}</td>
                <td className='pr-5'>${(c.fromCents / 100 / c.vramGb).toFixed(3)}</td>
                <td className='pr-5'>{c.ramGb} GB</td>
                <td className='pr-5'>{c.vcpus}</td>
                <td className='pr-5'>{c.maxGpuCount}</td>
                <td>
                  <Stock stock={c.stock} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

export interface GpuFilter {
  cloud: CloudKind;
  minVramGb: number;
  vendor: string;
  query: string;
  sort: CardSort;
  ascending: boolean;
}

export function Compute({
  offers,
  loading,
  filter,
  setFilter,
  picked,
  pick,
  draft,
  set,
  regionId,
  volume,
  volumes,
  setVolume,
  go,
  open,
  onToggle
}: {
  offers: CloudOffer[];
  loading: boolean;
  filter: GpuFilter;
  setFilter: (patch: Partial<GpuFilter>) => void;
  picked?: GpuCard;
  pick: (skuId: string) => void;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  regionId?: string;
  volume?: NetworkVolume;
  volumes: NetworkVolume[];
  setVolume: (id: string) => void;
  go: (to: string) => void;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const [kind, setKind] = useState<'gpu' | 'cpu'>('gpu');
  const [shelf, setShelf] = useState<'available' | 'all'>('available');
  const [comparing, setComparing] = useState(false);
  /** The button the filter panel hangs from, while it is open. */
  const [filterAt, setFilterAt] = useState<Element | null>(null);
  const cards = cardsOf(offers, { ...filter, hideSoldOut: shelf === 'available' });
  const stale = cards.find((c) => !c.live)?.priceAsOf;
  const active = 1 + Number(filter.minVramGb > 0) + Number(filter.vendor !== '');
  const find = (tier: CloudOffer['tier'], n: number): CloudOffer | undefined =>
    offers.find((o) => o.skuId === picked?.skuId && o.tier === tier && o.gpuCount === n);
  const prices = [
    {
      name: 'On-Demand',
      spot: false,
      offer: find(filter.cloud, draft.gpuCount),
      about: 'Non-interruptible. Pay as you go, with costs based on actual usage time.'
    },
    {
      name: 'Spot',
      spot: true,
      offer: find('spot', draft.gpuCount),
      about: 'Interruptible at any time: stopped with 5 seconds notice when someone needs the GPU.'
    }
  ];
  return (
    <Section
      title='Compute'
      chip={picked ? `${draft.gpuCount}x ${picked.name}` : 'Nothing selected'}
      open={open}
      onToggle={onToggle}
    >
      <Tabs
        value={kind}
        onChange={setKind}
        items={[
          {
            id: 'gpu',
            label: (
              <span className='flex items-center gap-2'>
                <Gpu size={15} /> GPU
              </span>
            )
          },
          {
            id: 'cpu',
            label: (
              <span className='flex items-center gap-2'>
                <Cpu size={15} /> CPU
              </span>
            )
          }
        ]}
      />
      {kind === 'cpu' ? (
        <p className='py-8 text-center text-sm text-neutral-400'>
          CPU Pods cannot be rented in this world. Every GPU Pod comes with the vCPUs shown on its card.
        </p>
      ) : (
        <>
          <div className='flex flex-wrap gap-2'>
            <span className='relative min-w-0 flex-1 basis-full @3xl:basis-56'>
              <Input
                aria-label='Search GPUs'
                placeholder='Search GPUs'
                className='pr-8!'
                value={filter.query}
                onChange={(e) => setFilter({ query: e.target.value })}
              />
              <Search
                size={14}
                className='absolute top-1/2 right-2.5 -translate-y-1/2 text-neutral-400'
                aria-hidden
              />
            </span>
            <VolumeSelect
              className='min-w-44 flex-1 @3xl:flex-none'
              volumes={volumes}
              value={volume?.id ?? ''}
              onChange={setVolume}
              go={go}
            />
            <Button
              aria-expanded={!!filterAt}
              className='px-2.5!'
              onClick={(e) => setFilterAt(filterAt ? null : e.currentTarget)}
            >
              <ListFilter size={14} /> Filter
              <span className='grid size-3.5 place-items-center rounded-full bg-(--rp-accent) text-[10.5px] leading-none font-semibold text-white'>
                {active}
              </span>
            </Button>
            <Select
              aria-label='Sort by'
              className='w-32'
              value={filter.sort}
              onChange={(e) => setFilter({ sort: e.target.value as CardSort })}
            >
              <option value='vram'>vRAM</option>
              <option value='price'>Price</option>
              <option value='name'>Name</option>
            </Select>
            <IconButton
              className='@3xl:size-[30px]!'
              label={filter.ascending ? 'Lowest first' : 'Highest first'}
              onClick={() => setFilter({ ascending: !filter.ascending })}
            >
              {filter.ascending ? <ArrowUpNarrowWide size={14} /> : <ArrowDownWideNarrow size={14} />}
            </IconButton>
          </div>
          <Popover
            open={!!filterAt}
            onClose={() => setFilterAt(null)}
            anchor={filterAt}
            align='end'
            label='Filter GPUs'
            className={`${THEME} grid w-72 grid-cols-1 gap-3 rounded-[3.5px] border border-(--rp-edge) bg-(--rp-card) p-3.5 font-sans text-sm text-neutral-200 shadow-xl`}
          >
            <span className='text-xs text-neutral-400'>Cloud</span>
            <Segmented<CloudKind>
              label='Cloud'
              value={filter.cloud}
              onChange={(cloud) => setFilter({ cloud })}
              items={[
                { id: 'secure', label: 'Secure' },
                { id: 'community', label: 'Community', disabled: !!volume }
              ]}
            />
            <Select
              aria-label='Minimum VRAM'
              value={filter.minVramGb}
              onChange={(e) => setFilter({ minVramGb: Number(e.target.value) })}
            >
              <option value={0}>Any VRAM</option>
              {[16, 24, 48, 80, 128].map((gb) => (
                <option key={gb} value={gb}>
                  {gb} GB or more
                </option>
              ))}
            </Select>
            <Select
              aria-label='Maker'
              value={filter.vendor}
              onChange={(e) => setFilter({ vendor: e.target.value })}
            >
              <option value=''>All makers</option>
              <option value='NVIDIA'>NVIDIA</option>
              <option value='AMD'>AMD</option>
            </Select>
          </Popover>
          <div className='flex flex-wrap-reverse items-end justify-between gap-2'>
            <Tabs
              className='border-0'
              value={shelf}
              onChange={setShelf}
              items={[
                { id: 'available', label: 'Available' },
                { id: 'all', label: 'All' }
              ]}
            />
            <Button tone='outline' disabled={!cards.length} onClick={() => setComparing(true)}>
              <Scale size={14} /> Compare GPUs
            </Button>
          </div>
          {loading ? (
            <div
              className='grid grid-cols-1 gap-3.5 @lg:grid-cols-2 @4xl:grid-cols-3'
              aria-label='Loading GPUs'
            >
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className='h-[110px] animate-pulse rounded-[3.5px] bg-(--rp-raised)' />
              ))}
            </div>
          ) : cards.length === 0 ? (
            <div className='grid justify-items-center gap-3 py-10 text-center text-sm text-neutral-400'>
              {regionId
                ? `${cityOf(regionId)} has no GPU for this right now.`
                : 'No GPU matches your search and filters.'}
              <Button onClick={() => setFilter({ query: '', minVramGb: 0, vendor: '' })}>
                Clear filters
              </Button>
            </div>
          ) : (
            <div className='grid grid-cols-1 gap-3.5 @lg:grid-cols-2 @4xl:grid-cols-3'>
              {cards.map((card) => (
                <GpuTile
                  key={card.skuId}
                  card={card}
                  picked={card.skuId === picked?.skuId}
                  onPick={() => pick(card.skuId)}
                />
              ))}
            </div>
          )}
          <p className='text-xs text-neutral-500'>
            {shelf === 'available' && !loading && (
              <button
                type='button'
                onClick={() => setShelf('all')}
                className='mr-3 text-sm text-violet-300 hover:underline'
              >
                See all GPUs ›
              </button>
            )}
            {stale && `Runpod's price list cannot be reached right now. Prices as of ${dateOnly(stale)}.`}
          </p>
          {picked && (
            <div className='grid grid-cols-1 gap-3.5 border-t border-(--rp-line) pt-3.5'>
              <div>
                <h3 className='mb-2 text-sm text-neutral-50'>GPU count</h3>
                <Segmented
                  label='GPU count'
                  value={draft.gpuCount}
                  onChange={(gpuCount) => set({ gpuCount })}
                  items={[1, 2, 4, 8].map((n) => {
                    const free = [find(filter.cloud, n), find('spot', n)].some((o) => o && o.available > 0);
                    return {
                      id: n,
                      label: n,
                      disabled: !free,
                      title: free ? undefined : 'Not available on one host right now'
                    };
                  })}
                />
              </div>
              <div
                role='radiogroup'
                aria-label='Pricing'
                className='grid grid-cols-1 gap-3.5 @lg:grid-cols-2'
              >
                {prices.map(({ name, spot, offer, about }) => (
                  <button
                    key={name}
                    type='button'
                    role='radio'
                    aria-checked={draft.spot === spot}
                    disabled={!offer || offer.available < 1}
                    onClick={() => set({ spot })}
                    className={cn(
                      'rounded-[3.5px] border p-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-40',
                      draft.spot === spot
                        ? 'border-violet-500 bg-(--rp-picked)'
                        : 'border-(--rp-line) enabled:hover:border-(--rp-strong)'
                    )}
                  >
                    <span className='flex justify-between gap-2 text-sm font-[450] text-neutral-50'>
                      {name}
                      <span className='tabular-nums'>
                        {offer ? `${rate(cloud.priceOf(offer))}/hr` : 'Unavailable'}
                      </span>
                    </span>
                    <span className='mt-1 block text-xs text-neutral-400'>{about}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {comparing && <Compare cards={cards} onClose={() => setComparing(false)} />}
    </Section>
  );
}
