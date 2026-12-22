import { useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { Field, Input, Modal, Tabs, Textarea } from './kit';
import type { CloudTemplate, NetworkVolume } from '@/contracts/compute';
import type { PodBody } from './pod-body';

const whole = (text: string): number => Math.max(0, Math.round(Number(text) || 0));

/** Image, disks, ports, command and environment: the same form in the deploy page, templates and Edit Pod. */
export function TemplateFields({
  value,
  onChange,
  volume,
  volumeFloorGb = 0,
  disks = true
}: {
  value: PodBody;
  onChange: (value: PodBody) => void;
  volume?: NetworkVolume;
  /** A volume disk can grow but never shrink. */
  volumeFloorGb?: number;
  /** False where the disks have a place of their own. */
  disks?: boolean;
}): React.JSX.Element {
  const set = <K extends keyof PodBody>(key: K, next: PodBody[K]): void =>
    onChange({ ...value, [key]: next });
  return (
    <div className='grid grid-cols-1 gap-4'>
      <Field label='Container Image'>
        <Input
          name='image'
          className='font-mono text-[13px]!'
          value={value.image}
          onChange={(e) => set('image', e.target.value)}
        />
      </Field>
      <Field
        label='Container Start Command'
        hint='Replaces the command of the image. Leave empty to keep it.'
      >
        <Input
          name='start-command'
          className='font-mono text-[13px]!'
          value={value.startCommand}
          onChange={(e) => set('startCommand', e.target.value)}
        />
      </Field>
      {disks && (
        <div className='grid grid-cols-1 gap-4 @lg:grid-cols-2'>
          <Field label='Container Disk (GB)' hint='Temporary. Cleared when the Pod stops.'>
            <Input
              name='container-disk'
              type='number'
              min={5}
              value={value.containerDiskGb}
              onChange={(e) => set('containerDiskGb', whole(e.target.value))}
            />
          </Field>
          <Field
            label='Volume Disk (GB)'
            hint={
              volume
                ? `${volume.name} is mounted instead.`
                : volumeFloorGb
                  ? `Can grow, never shrink below ${volumeFloorGb} GB.`
                  : 'Kept while the Pod is stopped. Mounted at /workspace.'
            }
          >
            <Input
              name='volume-disk'
              type='number'
              min={volumeFloorGb}
              disabled={!!volume}
              value={volume ? volume.sizeGb : value.volumeGb}
              onChange={(e) => set('volumeGb', whole(e.target.value))}
            />
          </Field>
        </div>
      )}
      <Field
        label='Expose Ports'
        hint='Up to 10 HTTP ports through the proxy, and TCP ports. For example 8888/http,22/tcp'
      >
        <Input
          name='ports'
          className='font-mono text-[13px]!'
          value={value.ports}
          onChange={(e) => set('ports', e.target.value)}
        />
      </Field>
      <Field label='Environment Variables' hint='One NAME=value per line.'>
        <Textarea
          name='env'
          rows={4}
          className='font-mono text-[13px]!'
          placeholder='HF_TOKEN=...'
          value={value.env}
          onChange={(e) => set('env', e.target.value)}
        />
      </Field>
    </div>
  );
}

type Shelf = 'official' | 'mine';

export function TemplatePicker({
  open,
  templates,
  current,
  onClose,
  onPick
}: {
  open: boolean;
  templates: CloudTemplate[];
  current: string;
  onClose: () => void;
  onPick: (template: CloudTemplate) => void;
}): React.JSX.Element {
  const [shelf, setShelf] = useState<Shelf>('official');
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const shown = templates.filter(
    (t) =>
      t.official === (shelf === 'official') &&
      (!wanted || `${t.name} ${t.image}`.toLowerCase().includes(wanted))
  );
  return (
    <Modal open={open} onClose={onClose} title='Explore templates' wide>
      <div className='grid grid-cols-1 gap-3'>
        <span className='relative'>
          <Search
            size={14}
            className='absolute top-1/2 left-3 -translate-y-1/2 text-neutral-500'
            aria-hidden
          />
          <Input
            aria-label='Search templates'
            placeholder='Search for a template'
            className='pl-8.5!'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </span>
        <Tabs<Shelf>
          value={shelf}
          onChange={setShelf}
          items={[
            { id: 'official', label: 'Runpod Official' },
            { id: 'mine', label: 'My Templates' }
          ]}
        />
        {shown.length === 0 && (
          <p className='py-10 text-center text-sm text-neutral-400'>
            {shelf === 'mine' && !wanted
              ? 'You have not saved a template yet.'
              : 'No template matches your search.'}
          </p>
        )}
        <ul className='grid grid-cols-1 gap-2'>
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type='button'
                aria-current={t.id === current}
                onClick={() => onPick(t)}
                className={cn(
                  'w-full rounded-md border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-violet-500',
                  t.id === current
                    ? 'border-violet-500 bg-(--rp-picked)'
                    : 'border-(--rp-line) bg-(--rp-field) hover:border-(--rp-strong)'
                )}
              >
                <span className='flex items-center justify-between gap-3 text-sm font-medium text-neutral-100'>
                  <span className='truncate'>{t.name}</span>
                  <span className='shrink-0 text-xs font-normal text-neutral-500'>{t.category}</span>
                </span>
                <span className='mt-0.5 block truncate font-mono text-xs text-neutral-500'>{t.image}</span>
                <span className='mt-1 line-clamp-2 block text-xs text-neutral-400'>{t.readme}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
