import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { ArrowDown, ArrowUp, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { compute, mustSku } from '../../engine';
import { dateOnly, rate, skuName } from '../shared/labels';
import { VastMark } from './brand';
import { Button, LineSelect, Modal, Note, Slider, Switch } from './kit';
import { countriesOf, NO_FILTER, placeOf, searchOffers, stayText, tflopsOf } from './market';
import { templateById, vastState } from './state';
import type { CloudOffer } from '@/contracts/compute';
import type { MarketFilter, OfferSort } from './market';

/** Asked for one by one, since the public listing is searched per model. The rest loads when it is picked. */
const POPULAR = [
  'rtx-5090',
  'rtx-4090',
  'h100-sxm',
  'rtx-3090',
  'h200-sxm',
  'a100-sxm-80',
  'rtx-pro-6000',
  'l40s'
];

function useMarket(skuId: string): { offers: CloudOffer[]; loading: boolean; refresh: () => void } {
  const [offers, setOffers] = useState<CloudOffer[]>([]);
  const [loading, setLoading] = useState(true);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      setLoading(true);
      for (const id of skuId ? [skuId] : POPULAR) {
        await compute.offers({ provider: 'vast', skuId: id });
        if (!alive) return;
        // Everything known so far, so the list fills while the slower models are still being asked for.
        setOffers(await compute.offers({ provider: 'vast' }));
      }
      if (alive) setLoading(false);
    })();
    return () => void (alive = false);
  }, [skuId, round]);
  return { offers, loading, refresh: useCallback(() => setRound((n) => n + 1), []) };
}

function OfferCard({
  offer,
  now,
  busy,
  onRent
}: {
  offer: CloudOffer;
  now: number;
  busy: boolean;
  onRent: () => void;
}): React.JSX.Element {
  const sku = mustSku(offer.skuId);
  const { host } = offer;
  return (
    <li className='grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 rounded-[2px] border border-neutral-200 bg-white p-3 text-xs shadow-[0_1px_3px_rgb(0_0_0/0.18)] @5xl:grid-cols-[64px_minmax(0,2fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.15fr)_116px] @5xl:items-center @5xl:py-1.5'>
      <div className='hidden justify-items-center gap-1 text-[10px] @5xl:grid'>
        <span className='grid size-9 place-items-center rounded-md bg-black text-white'>
          <VastMark size={22} />
        </span>
        <span>vast.ai</span>
      </div>
      <div className='min-w-0'>
        <p className='flex flex-wrap gap-x-4 text-[11px] text-neutral-700'>
          <span>m:{host?.id}</span>
          <span className='truncate'>{placeOf(offer.regionId)}</span>
        </p>
        <p className='truncate text-[21px] leading-7 text-neutral-900' title={skuName(offer.skuId)}>
          {offer.gpuCount}x {sku.name}
        </p>
        <p className='flex items-baseline gap-4 whitespace-nowrap'>
          <span>
            <b className='text-[15px] font-medium'>{tflopsOf(offer).toFixed(1)}</b>{' '}
            <span className='text-[10px]'>TFLOPS</span>
          </span>
          <span>
            <b className='font-medium'>{sku.vramGb} GB</b> <span className='text-[10px]'>VRAM</span>
          </span>
          <span className='hidden text-neutral-600 @lg:inline @4xl:hidden @7xl:inline'>
            {sku.memBwGBs} GB/s
          </span>
        </p>
      </div>
      <div className='order-4 text-neutral-800 @5xl:order-none'>
        <p className='flex items-center gap-1 font-medium'>
          <ArrowUp size={12} /> {host?.inetUpMbps} Mbps
        </p>
        <p className='flex items-center gap-1 font-medium'>
          <ArrowDown size={12} /> {host?.inetDownMbps} Mbps
        </p>
      </div>
      <div className='order-3 text-neutral-800 @5xl:order-none'>
        <p className='font-medium'>{offer.vcpus} vCPU</p>
        <p className='font-medium'>{offer.ramGb} GB RAM</p>
      </div>
      <div className='order-5 text-[11px] text-neutral-800 @5xl:order-none'>
        <p className={cn('font-medium', !host?.verified && 'text-[#b3590b]')}>
          {host?.verified ? 'verified' : 'unverified'}
        </p>
        <p>
          <span className='font-medium'>Max Duration</span> {host ? stayText(host.listedUntil - now) : ''}
        </p>
        <p>
          <span className='font-medium'>Reliability</span> {(offer.reliability * 100).toFixed(2)}%
        </p>
      </div>
      <div className='row-start-1 col-start-2 grid content-start justify-items-end gap-1.5 text-right @5xl:col-start-auto @5xl:row-start-auto @5xl:justify-items-stretch @5xl:text-center'>
        <p className='text-sm font-medium tabular-nums'>
          {rate(offer.hourlyCents)}/hr
          <span className='block text-[10px] font-normal text-neutral-500'>
            {offer.tier === 'spot' ? 'interruptible bid' : 'plus disk'}
          </span>
        </p>
        <Button tone='rent' className='h-7! rounded-[2px]! text-xs!' busy={busy} onClick={onRent}>
          RENT
        </Button>
      </div>
    </li>
  );
}

function Filters({
  filter,
  set,
  refresh,
  go
}: {
  filter: MarketFilter;
  set: (patch: Partial<MarketFilter>) => void;
  refresh: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const { templateId, mine, diskGb } = vastState.use((s) => s);
  const template = templateById(templateId, mine);
  return (
    <div className='grid grid-cols-1 gap-5'>
      <div className='grid min-h-44 grid-cols-1 content-center justify-items-center gap-3 rounded-lg border border-dashed border-neutral-300 p-4 text-center'>
        {template ? (
          <>
            <span className='grid size-12 place-items-center rounded-lg bg-black text-white'>
              <VastMark size={28} />
            </span>
            <p className='font-medium'>{template.name}</p>
            <p className='max-w-full truncate text-xs text-neutral-500'>{template.image}</p>
            <Button onClick={() => go('/templates/')}>Change Template</Button>
          </>
        ) : (
          <>
            <p className='text-sm'>No template selected</p>
            <Button tone='primary' onClick={() => go('/templates/')}>
              Select Template
            </Button>
          </>
        )}
      </div>
      <div className='flex items-center justify-between'>
        <h2 className='text-[13px] font-semibold'>Filter Options</h2>
        <div className='flex gap-2'>
          <Button className='h-8!' onClick={() => set({ ...NO_FILTER, tier: filter.tier })}>
            Reset
          </Button>
          <Button tone='rent' className='h-8! px-2.5!' aria-label='Refresh offers' onClick={refresh}>
            <RefreshCw size={15} />
          </Button>
        </div>
      </div>
      <div className='flex items-center justify-between rounded-lg border border-neutral-200 bg-white px-3 py-3.5 text-[13px] font-semibold'>
        Show Verified Hosts Only
        <Switch
          label='Verified hosts only'
          on={filter.verifiedOnly}
          onChange={(on) => set({ verifiedOnly: on })}
        />
      </div>
      <section className='grid grid-cols-1 gap-2'>
        <h3 className='text-center text-[13px] font-semibold'>Disk Space</h3>
        <Slider
          label='Container Size'
          text={`${diskGb} GB`}
          min={8}
          max={1000}
          step={8}
          value={diskGb}
          onChange={(gb) => vastState.set((s) => void (s.diskGb = gb))}
        />
      </section>
      <section className='grid grid-cols-1 gap-2'>
        <h3 className='text-center text-[13px] font-semibold'>Reliability</h3>
        <Slider
          label='Host Reliability (Current)'
          text={`${(filter.minReliability * 100).toFixed(2)}%`}
          min={0.6}
          max={0.999}
          step={0.001}
          value={filter.minReliability}
          onChange={(minReliability) => set({ minReliability })}
        />
      </section>
      <section className='grid grid-cols-1 gap-2 border-t border-neutral-200 pt-4'>
        <h3 className='text-center text-[13px] font-semibold'>Duration</h3>
        <Slider
          label='Max Instance Duration'
          text={filter.minStayMs ? stayText(filter.minStayMs) : 'Any'}
          min={0}
          max={90}
          value={filter.minStayMs / DAY}
          onChange={(days) => set({ minStayMs: days * DAY })}
        />
      </section>
      <section className='grid grid-cols-1 gap-2 border-t border-neutral-200 pt-4'>
        <h3 className='text-center text-[13px] font-semibold'>Price and Machine</h3>
        <Slider
          label='$/Hour'
          text={filter.maxHourlyCents === null ? 'Any' : `up to ${rate(filter.maxHourlyCents)}`}
          min={10}
          max={3000}
          step={10}
          value={filter.maxHourlyCents ?? 3000}
          onChange={(cents) => set({ maxHourlyCents: cents >= 3000 ? null : cents })}
        />
        <Slider
          label='Per GPU RAM'
          text={filter.minVramGb ? `${filter.minVramGb} GB or more` : 'Any'}
          min={0}
          max={192}
          step={8}
          value={filter.minVramGb}
          onChange={(minVramGb) => set({ minVramGb })}
        />
        <Slider
          label='Inet Down'
          text={filter.minDownMbps ? `${filter.minDownMbps} Mbps or more` : 'Any'}
          min={0}
          max={5000}
          step={100}
          value={filter.minDownMbps}
          onChange={(minDownMbps) => set({ minDownMbps })}
        />
      </section>
    </div>
  );
}

const PAGE = 20;

export function SearchPage({
  go,
  onLogin
}: {
  go: (to: string) => void;
  onLogin: () => void;
}): React.JSX.Element {
  const account = useAccount('vast');
  const { templateId, mine, diskGb } = vastState.use((s) => s);
  const template = templateById(templateId, mine);
  const [filter, setFilter] = useState(NO_FILTER);
  const [shown, setShown] = useState(PAGE);
  const [sheet, setSheet] = useState(false);
  const [renting, setRenting] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { offers, loading, refresh } = useMarket(filter.skuId);
  const now = useNow(MINUTE);
  const set = (patch: Partial<MarketFilter>): void => {
    setFilter((old) => ({ ...old, ...patch }));
    setShown(PAGE);
  };
  const found = searchOffers(offers, filter, now);
  const listed = found.find((o) => !o.live)?.priceAsOf;
  const models = [...new Set(offers.map((o) => o.skuId))].sort((a, b) =>
    skuName(a).localeCompare(skuName(b))
  );

  const rent = async (offer: CloudOffer): Promise<void> => {
    if (!account) return onLogin();
    if (!template) return go('/templates/');
    setRenting(offer.id);
    const result = await compute.rent(offer.id, {
      name: template.name,
      image: template.image,
      diskGb: 0,
      containerDiskGb: diskGb,
      templateId: template.id,
      ports: template.ports,
      env: template.env,
      startCommand: template.onStart
    });
    setRenting(null);
    if (!result.ok) {
      setFailed(result.message);
      refresh();
      return;
    }
    toast('Instance created');
    go(`/instances/${result.machine.id}`);
  };

  const filters = <Filters filter={filter} set={set} refresh={refresh} go={go} />;
  return (
    <div className='mx-auto flex max-w-[1240px] gap-5 px-4 py-4 @3xl:px-6'>
      <aside className='hidden w-[320px] shrink-0 @4xl:block'>{filters}</aside>
      <div className='min-w-0 flex-1'>
        <div className='mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs'>
          <Button className='h-8! @4xl:hidden' onClick={() => setSheet(true)}>
            <SlidersHorizontal size={14} /> Template and filters
          </Button>
          <div role='radiogroup' aria-label='Number of GPUs' className='flex items-center gap-1 font-medium'>
            <span className='mr-1 text-[10px]'>#GPUs:</span>
            {([null, 1, 2, 4, 8, 9] as const).map((n) => (
              <button
                key={n ?? 'any'}
                type='button'
                role='radio'
                aria-checked={filter.gpus === n}
                onClick={() => set({ gpus: n })}
                className={cn(
                  'h-7 rounded px-1.5',
                  filter.gpus === n ? 'bg-[#2f5bff] text-white' : 'hover:bg-neutral-200'
                )}
              >
                {n === null ? 'ANY' : n === 9 ? '9X+' : `${n}X`}
              </button>
            ))}
          </div>
          <LineSelect
            aria-label='Instance type'
            value={filter.tier}
            onChange={(e) => set({ tier: e.target.value as MarketFilter['tier'] })}
          >
            <option value='community'>On-Demand</option>
            <option value='spot'>Interruptible</option>
          </LineSelect>
          <LineSelect
            aria-label='GPU model'
            className='w-32'
            value={filter.skuId}
            onChange={(e) => set({ skuId: e.target.value })}
          >
            <option value=''>Any GPU</option>
            {models.map((id) => (
              <option key={id} value={id}>
                {skuName(id)}
              </option>
            ))}
          </LineSelect>
          <LineSelect
            aria-label='Country'
            className='w-32'
            value={filter.country}
            onChange={(e) => set({ country: e.target.value })}
          >
            <option value=''>Planet Earth</option>
            {countriesOf(offers).map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </LineSelect>
          <LineSelect
            aria-label='Sort'
            value={filter.sort}
            onChange={(e) => set({ sort: e.target.value as OfferSort })}
          >
            <option value='auto'>Auto Sort</option>
            <option value='price'>Price (inc.)</option>
            <option value='price-desc'>Price (dec.)</option>
            <option value='reliability'>Reliability</option>
            <option value='tflops'>TFLOPS</option>
            <option value='vram'>GPU RAM</option>
            <option value='download'>Inet Down</option>
          </LineSelect>
        </div>
        {filter.tier === 'spot' && (
          <div className='mb-3'>
            <Note>
              Interruptible instances run at your bid and are paused when somebody outbids you or rents the
              machine on demand. Your data stays on the host.
            </Note>
          </div>
        )}
        {found.length === 0 ? (
          loading ? (
            <ul className='grid grid-cols-1 gap-2.5' aria-label='Loading offers'>
              {Array.from({ length: 6 }, (_, i) => (
                <li key={i} className='h-[100px] animate-pulse rounded-[2px] bg-white shadow-sm' />
              ))}
            </ul>
          ) : (
            <div className='grid grid-cols-1 justify-items-center gap-3 py-20 text-center text-sm text-neutral-600'>
              No machines match your search.
              <Button onClick={() => set({ ...NO_FILTER })}>Reset filters</Button>
            </div>
          )
        ) : (
          <>
            <ul className='grid grid-cols-1 gap-2.5'>
              {found.slice(0, shown).map((o) => (
                <OfferCard
                  key={o.id}
                  offer={o}
                  now={now}
                  busy={renting === o.id}
                  onRent={() => renting === null && void rent(o)}
                />
              ))}
            </ul>
            <div className='grid grid-cols-1 justify-items-center gap-2 py-5 text-xs text-neutral-500'>
              {found.length > shown && <Button onClick={() => setShown(shown + PAGE)}>Show more</Button>}
              <p>
                {found.length} machines{loading ? ', still loading' : ''}
                {listed !== undefined &&
                  !loading &&
                  `. Some models cannot be looked up right now and show simulated hosts at typical prices of ${dateOnly(listed)}`}
              </p>
            </div>
          </>
        )}
      </div>
      <Modal
        open={sheet}
        onClose={() => setSheet(false)}
        title='Template and filters'
        wide
        footer={
          <Button tone='primary' onClick={() => setSheet(false)}>
            Show {found.length} machines
          </Button>
        }
      >
        {filters}
      </Modal>
      <Modal
        open={failed !== null}
        onClose={() => setFailed(null)}
        title='The instance could not be created'
        footer={
          <>
            <Button onClick={() => setFailed(null)}>Close</Button>
            {/balance|credit/i.test(failed ?? '') && (
              <Button tone='primary' onClick={() => go('/billing/')}>
                Add credit
              </Button>
            )}
          </>
        }
      >
        <Note tone='error'>{(failed ?? '').replace('this Pod', 'this instance')}</Note>
      </Modal>
    </div>
  );
}
