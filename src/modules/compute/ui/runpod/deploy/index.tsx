import { useState } from 'react';
import { mustSku, useNetworkVolumes, useOffers } from '../../../engine';
import { diskRates } from '../../shared/labels';
import { cardsOf } from '../catalogue';
import { Compute } from './compute';
import { useDraft } from './draft';
import { Region } from './region';
import { StorageSection } from './storage';
import { Summary } from './summary';
import { Workload } from './workload';
import type { GpuFilter } from './compute';

const FILTER: GpuFilter = {
  cloud: 'secure',
  minVramGb: 0,
  vendor: '',
  query: '',
  sort: 'vram',
  ascending: false
};

/** One form from top to bottom: what runs, where, on what, with which disks. The bill stands beside it. */
export function Deploy({
  query,
  go
}: {
  query: URLSearchParams;
  go: (to: string) => void;
}): React.JSX.Element {
  const volumes = useNetworkVolumes();
  const { draft, set, choose, templates } = useDraft(query.get('template') ?? undefined);
  const [volumeId, setVolume] = useState(query.get('volume') ?? '');
  const [region, setRegion] = useState<string>();
  const [skuId, setSku] = useState(query.get('gpu') ?? '');
  const [chosen, setChosen] = useState(FILTER);
  const [closed, setClosed] = useState<Record<string, boolean>>({ region: true, storage: !volumeId });
  const volume = volumes.find((v) => v.id === volumeId);
  const regionId = volume?.regionId ?? (region || undefined);
  // Network volumes only exist in the secure cloud.
  const filter: GpuFilter = volume ? { ...chosen, cloud: 'secure' } : chosen;
  const { offers, loading, refresh } = useOffers(
    regionId ? { provider: 'runpod', regionId } : { provider: 'runpod' }
  );
  const picked = cardsOf(offers, { ...FILTER, cloud: filter.cloud, hideSoldOut: true }).find(
    (c) => c.skuId === skuId
  );
  const offer =
    picked &&
    offers.find(
      (o) =>
        o.skuId === picked.skuId &&
        o.tier === (draft.spot ? 'spot' : filter.cloud) &&
        o.gpuCount === draft.gpuCount
    );
  const disks = diskRates({
    diskGb: draft.body.volumeGb,
    containerDiskGb: draft.body.containerDiskGb,
    networkVolumeId: volume?.id
  });

  const pick = (id: string): void => {
    setSku(id);
    set({ gpuCount: 1, spot: false });
    const maker = mustSku(id).vendor === 'AMD' ? 'AMD' : 'NVIDIA';
    // An official image for the other maker would not find the card.
    const fitting = templates.find((t) => t.official && t.category === maker);
    if (draft.template.official && draft.template.category !== maker && fitting) choose(fitting);
  };
  const section = (name: string): { open: boolean; onToggle: () => void } => ({
    open: !closed[name],
    onToggle: () => setClosed({ ...closed, [name]: !closed[name] })
  });
  const places = { volume, volumes, setVolume, go };

  return (
    <div className='mx-auto grid w-full max-w-[1400px] grid-cols-1 items-start gap-3.5 p-[21px] @5xl:grid-cols-[minmax(0,1fr)_297px]'>
      <h1 className='sr-only'>Deploy a Pod</h1>
      <div className='grid min-w-0 grid-cols-1 gap-3.5'>
        <Workload
          draft={draft}
          set={set}
          choose={choose}
          templates={templates}
          go={go}
          {...section('workload')}
        />
        <Region regionId={region} setRegion={setRegion} {...places} {...section('region')} />
        <Compute
          offers={offers}
          loading={loading}
          filter={filter}
          setFilter={(patch) => setChosen({ ...chosen, ...patch })}
          picked={picked}
          pick={pick}
          draft={draft}
          set={set}
          regionId={regionId}
          {...places}
          {...section('compute')}
        />
        <StorageSection draft={draft} set={set} disks={disks} {...places} {...section('storage')} />
      </div>
      <Summary draft={draft} offer={offer} disks={disks} volume={volume} onRefused={refresh} go={go} />
    </div>
  );
}
