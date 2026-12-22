import { useState } from 'react';
import { HardDrive, MapPin, Maximize2, Plus, Trash2 } from 'lucide-react';
import { SECOND, useNow } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { count } from '@/ui/format';
import { bills, liveInstances } from '../engine/instances';
import {
  Badge,
  Empty,
  Field,
  Input,
  LinkButton,
  Modal,
  Note,
  Outline,
  Primary,
  Select
} from './kit/controls';
import { PageHead, Panel } from './kit/panel';
import { cash, day, rate } from './labels';
import type { VmVolume, VmVolumeRegion } from '@/contracts/compute';

type Go = (to: string, options?: { replace?: boolean }) => void;
const MONTH = 730;
const keyOf = (r: { operator: string; cluster: string }): string => `${r.operator}:${r.cluster}`;
/** Four digits: at two most hourly prices of storage would read as free. */
const hourly = (cents: number): string => `$${(cents / 100).toFixed(4)}`;

function CreateDialog({
  region,
  onClose
}: {
  region: string | null;
  onClose: () => void;
}): React.JSX.Element {
  const cloud = service('cloud');
  const regions = cloud.vmVolumeRegions();
  const [place, setPlace] = useState(
    () => regions.find((r) => keyOf(r) === region) ?? (regions[0] as VmVolumeRegion)
  );
  const [name, setName] = useState('');
  const [size, setSize] = useState('100');
  const [error, setError] = useState<string | null>(null);
  const sizeGb = Number(size);
  const cents = Number.isFinite(sizeGb) && sizeGb > 0 ? sizeGb * place.hourlyCentsPerGb : 0;
  const create = (): void => {
    const result = cloud.createVmVolume({
      name: name.trim(),
      sizeGb,
      operator: place.operator,
      cluster: place.cluster
    });
    if (!result.ok) return setError(result.message);
    toast('Volume created');
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Create Volume'
      hint='Storage that outlives your instances. Choose it when you deploy in the same region; it appears at /workspace.'
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary onClick={create}>Create Volume</Primary>
        </>
      }
    >
      <div className='grid gap-4'>
        <Field label='Name'>
          {(props) => (
            <Input
              {...props}
              autoFocus
              value={name}
              maxLength={50}
              placeholder='checkpoints'
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
        <Field
          label='Region'
          hint={`${place.type.replace('_', ' ')}. ${place.shared ? 'Several instances can use it at the same time.' : 'One instance at a time.'}`}
        >
          {({ id }) => (
            <Select
              id={id}
              label='Region'
              value={keyOf(place)}
              onChange={(key) => {
                setPlace(regions.find((r) => keyOf(r) === key) ?? place);
                setError(null);
              }}
              options={regions.map((r) => ({ value: keyOf(r), label: r.name, detail: r.operatorName }))}
            />
          )}
        </Field>
        <Field label='Size in GB' hint={`${count(place.minSizeGb)} to ${count(place.maxSizeGb)} GB`}>
          {(props) => (
            <Input
              {...props}
              value={size}
              inputMode='numeric'
              onChange={(event) => {
                setSize(event.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
        <p className='flex items-baseline justify-between gap-4 border-t border-(--hair) pt-4 text-xs text-(--muted)'>
          Billed while it exists, attached or not
          <span className='text-right font-mono text-sm text-(--ink)'>
            {hourly(cents)}/hr <span className='text-xs text-(--muted)'>{rate(cents * MONTH)}/month</span>
          </span>
        </p>
        {error && <Note tone='red'>{error}</Note>}
      </div>
    </Modal>
  );
}

function ResizeDialog({ volume, onClose }: { volume: VmVolume; onClose: () => void }): React.JSX.Element {
  const [size, setSize] = useState(String(volume.sizeGb));
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title='Resize volume'
      hint={`${volume.name} has ${count(volume.sizeGb)} GB. It can grow, but never shrink.`}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Cancel
          </Outline>
          <Primary
            onClick={() => {
              const result = service('cloud').resizeVmVolume(volume.id, Number(size));
              if (!result.ok) return setError(result.message ?? 'Enter another size.');
              toast('Volume resized');
              onClose();
            }}
          >
            Resize
          </Primary>
        </>
      }
    >
      <Field label='New size in GB' error={error}>
        {(props) => (
          <Input
            {...props}
            autoFocus
            value={size}
            inputMode='numeric'
            onChange={(event) => {
              setSize(event.target.value);
              setError(null);
            }}
          />
        )}
      </Field>
    </Modal>
  );
}

function DeleteDialog({ volume, onClose }: { volume: VmVolume; onClose: () => void }): React.JSX.Element {
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title='Delete volume'
      hint={`${volume.name} and everything on it are deleted. This cannot be undone.`}
      footer={
        <>
          <Outline className='h-9' onClick={onClose}>
            Keep it
          </Outline>
          <Outline
            danger
            className='h-9'
            onClick={() => {
              const result = service('cloud').removeVmVolume(volume.id);
              if (!result.ok) return setError(result.message ?? 'The volume could not be deleted.');
              toast('Volume deleted');
              onClose();
            }}
          >
            Delete Volume
          </Outline>
        </>
      }
    >
      {error && <Note tone='red'>{error}</Note>}
    </Modal>
  );
}

export function Volumes({
  creating,
  query,
  go
}: {
  creating: boolean;
  query: URLSearchParams;
  go: Go;
}): React.JSX.Element {
  useNow(SECOND);
  const cloud = service('cloud');
  const volumes = cloud.vmVolumes();
  const regions = cloud.vmVolumeRegions();
  const cost = bills();
  const machines = liveInstances().filter((m) => m.status !== 'terminated');
  const [open, setOpen] = useState<{ what: 'resize' | 'delete'; volume: VmVolume } | null>(null);
  const [, redraw] = useState(0);
  const close = (): void => {
    setOpen(null);
    redraw((n) => n + 1);
  };
  return (
    <>
      <PageHead
        title='Volumes'
        hint='Storage that stays when an instance ends.'
        aside={
          <Primary icon={<Plus size={14} />} onClick={() => go('/volumes/new')}>
            Create Volume
          </Primary>
        }
      />
      {volumes.length ? (
        <div className='mt-7 grid gap-4 @3xl:grid-cols-2'>
          {volumes.map((volume) => {
            const region = regions.find((r) => keyOf(r) === keyOf(volume));
            const users = machines.filter((m) => m.networkVolumeId === volume.id);
            return (
              <Panel key={volume.id} className='p-5'>
                <div className='flex items-start gap-3 pr-2'>
                  <HardDrive aria-hidden size={16} className='mt-1 text-(--accent-ink)' />
                  <div className='min-w-0 flex-1'>
                    <h2 className='truncate font-mono text-[15px] font-semibold'>{volume.name}</h2>
                    <p className='mt-0.5 flex items-center gap-1.5 text-xs text-(--muted)'>
                      <MapPin aria-hidden size={11} />
                      {region?.name}, {region?.operatorName}
                    </p>
                  </div>
                  <Badge tone={users.length ? 'blue' : 'grey'}>
                    {users.length ? 'Attached' : 'Available'}
                  </Badge>
                </div>
                <dl className='mt-4 grid grid-cols-3 gap-3 border-y border-(--hair) py-3 text-[11px] text-(--muted)'>
                  <div>
                    <dt>Size</dt>
                    <dd className='mt-0.5 font-mono text-[13px] text-(--ink)'>{count(volume.sizeGb)} GB</dd>
                  </div>
                  <div>
                    <dt>Price</dt>
                    <dd className='mt-0.5 font-mono text-[13px] text-(--ink)'>
                      {hourly(volume.hourlyCents)}/hr
                    </dd>
                  </div>
                  <div>
                    <dt>Cost so far</dt>
                    <dd className='mt-0.5 font-mono text-[13px] text-(--ink)'>
                      {cash(cost.get(volume.id)?.cents ?? 0)}
                    </dd>
                  </div>
                </dl>
                <p className='mt-3 text-xs leading-5 text-(--muted)'>
                  {users.length ? (
                    <>
                      Mounted at <code className='font-mono'>/workspace</code> on{' '}
                      {users.map((m, i) => (
                        <span key={m.id}>
                          {i > 0 && ', '}
                          <LinkButton onClick={() => go(`/instances/${m.id}`)}>{m.name}</LinkButton>
                        </span>
                      ))}
                    </>
                  ) : (
                    `Created ${day(volume.createdAt)}. Choose it when you deploy in ${region?.name}.`
                  )}
                </p>
                <div className='mt-4 flex justify-end gap-2'>
                  {volume.operator === 'data-crunch' && (
                    <Outline
                      icon={<Maximize2 size={12} />}
                      onClick={() => setOpen({ what: 'resize', volume })}
                    >
                      Resize
                    </Outline>
                  )}
                  <Outline
                    danger
                    icon={<Trash2 size={12} />}
                    onClick={() => setOpen({ what: 'delete', volume })}
                  >
                    Delete
                  </Outline>
                </div>
              </Panel>
            );
          })}
        </div>
      ) : (
        <div className='mt-7'>
          <Empty
            icon={<HardDrive size={18} />}
            title='No volumes'
            action={
              <Primary icon={<Plus size={14} />} onClick={() => go('/volumes/new')}>
                Create Volume
              </Primary>
            }
          >
            Keep datasets and checkpoints here. A volume is billed by the hour and survives the instance.
          </Empty>
        </div>
      )}
      {creating && (
        <CreateDialog region={query.get('region')} onClose={() => go('/volumes', { replace: true })} />
      )}
      {open?.what === 'resize' && <ResizeDialog volume={open.volume} onClose={close} />}
      {open?.what === 'delete' && <DeleteDialog volume={open.volume} onClose={close} />}
    </>
  );
}
