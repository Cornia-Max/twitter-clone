import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { rate } from '../../shared/labels';
import { Button, IconButton, Input } from '../kit';
import { VolumeSelect } from './region';
import { Section, Segmented } from './section';
import type { NetworkVolume } from '@/contracts/compute';
import type { Draft } from './draft';

const whole = (text: string): number => Math.max(0, Math.round(Number(text) || 0));

function Size({
  label,
  gb,
  min,
  max,
  onChange
}: {
  label: string;
  gb: number;
  min: number;
  max: number;
  onChange: (gb: number) => void;
}): React.JSX.Element {
  return (
    <div className='flex items-center gap-3'>
      <Input
        type='number'
        aria-label={`${label} in gigabytes`}
        className='w-20!'
        min={min}
        value={gb}
        onChange={(e) => onChange(whole(e.target.value))}
      />
      <input
        type='range'
        aria-label={label}
        className='min-w-0 flex-1 accent-(--rp-accent)'
        min={min}
        max={Math.max(max, gb)}
        step={5}
        value={gb}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <span className='text-xs text-neutral-400'>GB</span>
    </div>
  );
}

export function StorageSection({
  draft,
  set,
  disks,
  volume,
  volumes,
  setVolume,
  go,
  open,
  onToggle
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  /** Cents per hour. */
  disks: { running: number; stopped: number };
  volume?: NetworkVolume;
  volumes: NetworkVolume[];
  setVolume: (id: string) => void;
  go: (to: string) => void;
  open: boolean;
  onToggle: () => void;
}): React.JSX.Element {
  const { body } = draft;
  const [wantsNetwork, setNetwork] = useState(false);
  const network = wantsNetwork || !!volume;
  const adding = network || body.volumeGb > 0;
  const setGb = (volumeGb: number): void => set({ body: { ...body, volumeGb } });
  return (
    <Section
      title='Storage'
      chip={`${body.containerDiskGb} GB disk · ${volume ? volume.name : body.volumeGb ? `${body.volumeGb} GB volume` : 'no volume'}`}
      open={open}
      onToggle={onToggle}
    >
      <div>
        <h3 className='text-sm text-neutral-50'>Container disk</h3>
        <p className='mt-0.5 mb-2 text-xs text-neutral-400'>
          The container&apos;s root filesystem that <b className='text-neutral-200'>will be erased</b> when
          the Pod is stopped.
        </p>
        <Size
          label='Container disk'
          gb={body.containerDiskGb}
          min={5}
          max={500}
          onChange={(containerDiskGb) => set({ body: { ...body, containerDiskGb } })}
        />
      </div>
      <div>
        <h3 className='text-sm text-neutral-50'>Persistent storage</h3>
        <p className='mt-0.5 mb-2 text-xs text-neutral-400'>
          Optional. Mount external volumes to store data independent of the Pod&apos;s lifecycle
        </p>
        {adding ? (
          <div className='grid grid-cols-1 gap-3 rounded-[3.5px] border border-(--rp-line) p-3.5'>
            <div className='flex items-center justify-between gap-2'>
              <Segmented
                label='Kind of volume'
                value={network ? 'network' : 'disk'}
                onChange={(kind) => {
                  setNetwork(kind === 'network');
                  if (kind === 'disk') {
                    setVolume('');
                    if (!body.volumeGb) setGb(50);
                  }
                }}
                items={[
                  { id: 'disk', label: 'Volume disk' },
                  { id: 'network', label: 'Network volume' }
                ]}
              />
              <IconButton
                label='Remove volume'
                onClick={() => {
                  setNetwork(false);
                  setVolume('');
                  setGb(0);
                }}
              >
                <Trash2 size={14} />
              </IconButton>
            </div>
            {network ? (
              <VolumeSelect volumes={volumes} value={volume?.id ?? ''} onChange={setVolume} go={go} />
            ) : (
              <Size label='Volume disk' gb={body.volumeGb} min={5} max={2000} onChange={setGb} />
            )}
            <p className='text-xs text-neutral-400'>
              Mounted at /workspace.{' '}
              {network
                ? 'It exists without a Pod, is billed by the month and can move to another Pod in its region.'
                : `Kept while the Pod is stopped, for ${rate(disks.stopped)}/hr, and deleted with the Pod.`}
            </p>
          </div>
        ) : (
          <Button tone='outline' className='h-11! w-full' onClick={() => setGb(50)}>
            <Plus size={15} /> Add volume
          </Button>
        )}
      </div>
    </Section>
  );
}
