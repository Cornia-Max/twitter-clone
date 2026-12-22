import { useMemo, useState } from 'react';
import cn from 'clsx';
import { Globe, HardDrive, MemoryStick, Search, Shield, Users } from 'lucide-react';
import { regionById, useCredits, useNetworkVolumes, useOffers, useTemplates } from '../../engine';
import { cityOf, dateOnly, rate, skuName } from '../shared/labels';
import { cardsOf, groupCards } from './catalogue';
import { Configure } from './configure';
import { Checkbox, Empty, Input, Page, Select } from './kit';
import type { CloudKind, GpuCard } from './catalogue';

const STOCK = {
  High: 'text-green-400',
  Medium: 'text-amber-300',
  Low: 'text-orange-400',
  None: 'text-neutral-500'
};

function Card({
  card,
  picked,
  onPick
}: {
  card: GpuCard;
  picked: boolean;
  onPick: () => void;
}): React.JSX.Element {
  const gone = card.stock === 'None';
  return (
    <button
      type='button'
      aria-pressed={picked}
      disabled={gone}
      onClick={onPick}
      className={cn(
        'grid gap-2 rounded-md border p-3.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-violet-500 disabled:cursor-not-allowed disabled:opacity-50',
        picked
          ? 'border-violet-500 bg-[#1f1833]'
          : 'border-[#2a2a2a] bg-[#171717] enabled:hover:border-[#454545] enabled:hover:bg-[#1c1c1c]'
      )}
    >
      <span className='flex items-start justify-between gap-2'>
        <span className='font-medium text-neutral-50'>{card.name}</span>
        <span className='text-sm font-medium whitespace-nowrap text-neutral-100 tabular-nums'>
          {rate(card.fromCents)}
          <span className='text-xs font-normal text-neutral-500'>/hr</span>
        </span>
      </span>
      <span className='flex items-center justify-between gap-2 text-xs text-neutral-400'>
        <span className='flex items-center gap-1.5'>
          <MemoryStick size={13} aria-hidden /> {card.vramGb} GB VRAM
        </span>
        <span>Max {card.maxGpuCount}</span>
      </span>
      <span className='flex items-center justify-between gap-2 text-xs'>
        <span className={cn('flex items-center gap-1.5', STOCK[card.stock])}>
          <span className='size-1.5 rounded-full bg-current' /> {gone ? 'Unavailable' : card.stock}
        </span>
        {card.spotCents !== undefined && (
          <span className='text-neutral-500'>Spot from {rate(card.spotCents)}</span>
        )}
      </span>
    </button>
  );
}

/** Pick a cloud, a place and a GPU; the configuration follows below, as in the real console. */
export function Deploy({
  query,
  go
}: {
  query: URLSearchParams;
  go: (to: string) => void;
}): React.JSX.Element {
  const templates = useTemplates();
  const volumes = useNetworkVolumes();
  const { spendLimitCents } = useCredits();
  const [kind, setKind] = useState<CloudKind>('secure');
  const [volumeId, setVolumeId] = useState(query.get('volume') ?? '');
  const volume = volumes.find((v) => v.id === volumeId);
  const [region, setRegion] = useState('');
  const regionId = volume?.regionId ?? region;
  const [search, setSearch] = useState('');
  const [minVramGb, setMinVram] = useState(0);
  const [vendor, setVendor] = useState('');
  const [hideSoldOut, setHide] = useState(false);
  const [skuId, setSku] = useState(query.get('gpu') ?? '');

  const { offers, loading, refresh } = useOffers(
    regionId ? { provider: 'runpod', regionId } : { provider: 'runpod' }
  );
  const { offers: everywhere } = useOffers({ provider: 'runpod', allRegions: true, gpuCount: 1 });
  const regions = useMemo(
    () =>
      [...new Set(everywhere.map((o) => o.regionId))]
        .map((id) => regionById(id))
        .filter((r) => !!r)
        .sort((a, b) => a.id.localeCompare(b.id)),
    [everywhere]
  );
  const cloudKind = volume ? 'secure' : kind;
  const cards = cardsOf(offers, { cloud: cloudKind, minVramGb, vendor, query: search, hideSoldOut });
  const picked = cards.find((c) => c.skuId === skuId && c.stock !== 'None');
  const stale = cards.find((c) => !c.live)?.priceAsOf;

  return (
    <Page
      title='Deploy a Pod'
      about='Choose a GPU, configure your deployment, and connect in a minute or two.'
    >
      <div className='mb-6 grid grid-cols-1 gap-3'>
        <div className='flex flex-wrap gap-2'>
          <div
            role='radiogroup'
            aria-label='Cloud'
            className='flex w-full rounded-[5px] border border-[#363636] bg-[#121212] p-0.5 @lg:w-auto'
          >
            {(['secure', 'community'] as const).map((k) => (
              <button
                key={k}
                type='button'
                role='radio'
                aria-checked={cloudKind === k}
                disabled={!!volume && k === 'community'}
                onClick={() => setKind(k)}
                className={cn(
                  'flex h-8 flex-1 items-center justify-center gap-2 rounded-[4px] px-3 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-40',
                  cloudKind === k ? 'bg-[#2d2d2d] text-white' : 'text-neutral-400 hover:text-white'
                )}
              >
                {k === 'secure' ? <Shield size={14} /> : <Users size={14} />}
                {k === 'secure' ? 'Secure Cloud' : 'Community Cloud'}
              </button>
            ))}
          </div>
          <Select
            aria-label='Network volume'
            className='flex-1 basis-44 @lg:flex-none'
            icon={<HardDrive size={14} />}
            value={volumeId}
            onChange={(e) => (e.target.value === 'new' ? go('/storage?new=1') : setVolumeId(e.target.value))}
          >
            <option value=''>Network volume</option>
            {volumes.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({v.sizeGb} GB, {v.regionId})
              </option>
            ))}
            <option value='new'>New network volume...</option>
          </Select>
          <Select
            aria-label='Region'
            className='flex-1 basis-44 @lg:flex-none'
            icon={<Globe size={14} />}
            value={regionId}
            disabled={!!volume}
            onChange={(e) => setRegion(e.target.value)}
          >
            <option value=''>Any region</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} ({r.city})
              </option>
            ))}
          </Select>
        </div>
        <div className='flex flex-wrap items-center gap-2'>
          <span className='relative min-w-0 flex-1 basis-52 @3xl:max-w-xs'>
            <Search
              size={14}
              className='absolute top-1/2 left-3 -translate-y-1/2 text-neutral-500'
              aria-hidden
            />
            <Input
              aria-label='Search for a GPU'
              placeholder='Search for a GPU'
              className='pl-8.5!'
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </span>
          <Select aria-label='VRAM' value={minVramGb} onChange={(e) => setMinVram(Number(e.target.value))}>
            <option value={0}>Any VRAM</option>
            {[16, 24, 48, 80, 128].map((gb) => (
              <option key={gb} value={gb}>
                {gb} GB or more
              </option>
            ))}
          </Select>
          <Select aria-label='Maker' value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value=''>All makers</option>
            <option value='NVIDIA'>NVIDIA</option>
            <option value='AMD'>AMD</option>
          </Select>
          <Checkbox checked={hideSoldOut} onChange={setHide}>
            Only available
          </Checkbox>
        </div>
      </div>

      {loading ? (
        <div
          className='grid grid-cols-1 gap-3 @lg:grid-cols-2 @3xl:grid-cols-3 @7xl:grid-cols-4'
          aria-label='Loading GPUs'
        >
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className='h-[102px] animate-pulse rounded-md bg-[#171717]' />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <Empty
          icon={<Search size={28} />}
          title='No GPUs match your filters'
          action={
            <button
              type='button'
              className='text-sm text-violet-300 hover:underline'
              onClick={() => (setSearch(''), setMinVram(0), setVendor(''), setHide(false), setRegion(''))}
            >
              Clear filters
            </button>
          }
        >
          {regionId
            ? `${cityOf(regionId)} does not carry this in ${cloudKind} cloud.`
            : 'Try another cloud or less VRAM.'}
        </Empty>
      ) : (
        <div className='grid grid-cols-1 gap-7'>
          {groupCards(cards).map((group) => (
            <section key={group.title}>
              <h2 className='mb-2.5 text-sm text-neutral-400'>{group.title}</h2>
              <div className='grid grid-cols-1 gap-3 @lg:grid-cols-2 @3xl:grid-cols-3 @7xl:grid-cols-4'>
                {group.cards.map((card) => (
                  <Card
                    key={card.skuId}
                    card={card}
                    picked={card.skuId === picked?.skuId}
                    onPick={() => setSku(card.skuId)}
                  />
                ))}
              </div>
            </section>
          ))}
          <p className='text-xs text-neutral-500'>
            {stale
              ? `Runpod's price list cannot be reached right now. Prices as of ${dateOnly(stale)}.`
              : "Prices from Runpod's public price list, refreshed as it changes."}
          </p>
        </div>
      )}

      {picked && (
        <Configure
          key={`${picked.skuId}:${cloudKind}`}
          title={skuName(picked.skuId)}
          skuId={picked.skuId}
          cloudKind={cloudKind}
          offers={offers}
          volume={volume}
          templates={templates}
          templateId={query.get('template') ?? undefined}
          spendLimitCents={spendLimitCents}
          onSoldOut={refresh}
          go={go}
        />
      )}
    </Page>
  );
}
