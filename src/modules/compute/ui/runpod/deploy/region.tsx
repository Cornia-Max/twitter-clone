import { useMemo } from 'react';
import { HardDrive } from 'lucide-react';
import { regionById, useOffers } from '../../../engine';
import { cityOf } from '../../shared/labels';
import { Select } from '../kit';
import { Section, Segmented } from './section';
import type { NetworkVolume } from '@/contracts/compute';

export function VolumeSelect({
  volumes,
  value,
  onChange,
  go,
  className
}: {
  volumes: NetworkVolume[];
  value: string;
  onChange: (id: string) => void;
  go: (to: string) => void;
  className?: string;
}): React.JSX.Element {
  return (
    <Select
      aria-label='Network volume'
      className={className}
      icon={<HardDrive size={14} />}
      value={value}
      onChange={(e) => (e.target.value === 'new' ? go('/storage?new=1') : onChange(e.target.value))}
    >
      <option value=''>Network volume</option>
      {volumes.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name} ({v.sizeGb} GB, {v.regionId})
        </option>
      ))}
      <option value='new'>New network volume...</option>
    </Select>
  );
}

export function Region({
  regionId,
  setRegion,
  volume,
  volumes,
  setVolume,
  go,
  open,
  onToggle
}: {
  /** Undefined: any. Empty: a specific one that is not chosen yet. */
  regionId?: string;
  setRegion: (id?: string) => void;
  volume?: NetworkVolume;
  volumes: NetworkVolume[];
  setVolume: (id: string) => void;
  go: (to: string) => void;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const { offers } = useOffers({ provider: 'runpod', allRegions: true, gpuCount: 1 });
  const regions = useMemo(
    () =>
      [...new Set(offers.map((o) => o.regionId))]
        .map((id) => regionById(id))
        .filter((r) => !!r)
        .sort((a, b) => a.id.localeCompare(b.id)),
    [offers]
  );
  const place = volume?.regionId ?? regionId;
  const specific = place !== undefined;
  return (
    <Section title='Region' chip={place || 'Any region'} open={open} onToggle={onToggle}>
      <div className='flex flex-wrap items-center justify-between gap-2.5'>
        <Segmented
          label='Region'
          value={specific ? 'one' : 'any'}
          onChange={(id) => setRegion(id === 'any' ? undefined : (regionId ?? ''))}
          items={[
            { id: 'any', label: 'Any region', disabled: !!volume },
            { id: 'one', label: 'Specific region' }
          ]}
        />
        <VolumeSelect volumes={volumes} value={volume?.id ?? ''} onChange={setVolume} go={go} />
      </div>
      {specific && (
        <Select
          aria-label='Specific region'
          value={place}
          disabled={!!volume}
          onChange={(e) => setRegion(e.target.value)}
        >
          <option value=''>Select a region</option>
          {regions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.id} ({r.city})
            </option>
          ))}
        </Select>
      )}
      <p className='text-xs text-neutral-400'>
        {volume
          ? `The Pod runs in ${volume.regionId}, where ${volume.name} is.`
          : place
            ? `Only GPUs in ${cityOf(place)} are listed.`
            : 'You will be able to pick GPUs available across any region.'}
      </p>
    </Section>
  );
}
