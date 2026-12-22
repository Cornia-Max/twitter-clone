import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { SlidersHorizontal } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { plural } from '@/ui/format';
import { toast } from '@/os/api';
import { useAccount } from '@/world/accounts';
import { compute } from '../../engine';
import { dateOnly, skuName } from '../shared/labels';
import { Filters } from './filters';
import { Button, LineSelect, Modal, Note } from './kit';
import { countriesOf, NO_FILTER, searchOffers } from './market';
import { OfferRow } from './offer';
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

const PAGE = 20;

export function SearchPage({
  go,
  onLogin
}: {
  go: (to: string) => void;
  onLogin: () => void;
}): React.JSX.Element {
  const account = useAccount('vast');
  const { templateId, mine, diskGb, filter: saved } = vastState.use((s) => s);
  const template = templateById(templateId, mine);
  const filter = { ...NO_FILTER, ...saved };
  const [shown, setShown] = useState(PAGE);
  const [sheet, setSheet] = useState(false);
  const [renting, setRenting] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { offers: known, loading, refresh } = useMarket(filter.skuId);
  const now = useNow(MINUTE);
  const set = (patch: Partial<MarketFilter>): void => {
    vastState.set((s) => void (s.filter = { ...s.filter, ...patch }));
    setShown(PAGE);
  };
  // Stand-ins are only for a market that cannot be reached; next to real machines they would win with old prices.
  const real = known.filter((o) => o.live && (!filter.skuId || o.skuId === filter.skuId));
  const offers = real.length || loading ? real : known;
  const found = searchOffers(offers, filter, now, diskGb);
  const listed = found.find((o) => !o.live)?.priceAsOf;
  const models = [...new Set(known.map((o) => o.skuId))].sort((a, b) => skuName(a).localeCompare(skuName(b)));

  const rent = async (offer: CloudOffer, bidCents?: number): Promise<void> => {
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
      startCommand: template.onStart,
      bidCents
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
    <div className='flex gap-5 px-4 py-4 @3xl:px-6'>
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
                  filter.gpus === n && n !== null ? 'bg-[#2f5bff] text-white' : 'hover:bg-neutral-200'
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
            <ul className='@container/list grid grid-cols-1 gap-2.5'>
              {found.slice(0, shown).map((o) => (
                <OfferRow
                  key={o.id}
                  offer={o}
                  diskGb={diskGb}
                  now={now}
                  busy={renting === o.id}
                  onRent={(bidCents) => renting === null && void rent(o, bidCents)}
                />
              ))}
            </ul>
            <div className='grid grid-cols-1 justify-items-center gap-2 py-5 text-xs text-neutral-500'>
              {found.length > shown && <Button onClick={() => setShown(shown + PAGE)}>Show more</Button>}
              <p>
                {plural(found.length, 'machine')}
                {loading ? ', still loading' : ''}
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
            Show {plural(found.length, 'machine')}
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
