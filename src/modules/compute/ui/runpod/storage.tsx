import { useEffect, useState } from 'react';
import { HardDrive, Plus, Trash2 } from 'lucide-react';
import { toast } from '@/os/api';
import { vfs } from '@/kernel/vfs';
import { bytes } from '@/ui/format';
import { usd } from '@/world/money';
import { allRegions, cloud, useMachines, useNetworkVolumes } from '../../engine';
import { cityOf, dateOnly } from '../shared/labels';
import { Button, Card, Empty, Fact, Field, IconButton, Input, Modal, Note, Page, Select } from './kit';
import { audit } from './state';
import type { NetworkVolume } from '@/contracts/compute';

/** Runpod's published prices per GB and month: the first terabyte, then the rest. */
const monthlyCents = (gb: number): number => Math.min(gb, 1000) * 7 + Math.max(0, gb - 1000) * 5;

function Create({ onClose, go }: { onClose: () => void; go: (to: string) => void }): React.JSX.Element {
  const regions = allRegions()
    .filter((r) => r.kind === 'runpod')
    .sort((a, b) => a.id.localeCompare(b.id));
  const [name, setName] = useState('');
  const [size, setSize] = useState('100');
  const [regionId, setRegion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const gb = Math.max(0, Number(size) || 0);
  const create = (): void => {
    const result = cloud.createVolume({ name, sizeGb: gb, regionId });
    if (!result.ok) return setError(result.message);
    audit('Network Volume', 'Create Network Volume', result.volume.name);
    toast(`${result.volume.name} was created`);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='New Network Volume'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' onClick={create}>
            Create Network Volume
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <Field label='Datacenter' hint='Pods using this volume have to run here.'>
          <Select className='w-full' value={regionId} onChange={(e) => setRegion(e.target.value)}>
            <option value=''>Choose a data center</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.id} ({r.city})
              </option>
            ))}
          </Select>
        </Field>
        <Field label='Name'>
          <Input name='volume-name' value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field
          label='Size (GB)'
          hint='From 10 GB to 4 TB. $0.07 per GB and month, $0.05 above the first terabyte.'
        >
          <Input
            name='volume-size'
            type='number'
            min={10}
            max={4000}
            value={size}
            onChange={(e) => setSize(e.target.value)}
          />
        </Field>
        <p className='text-sm text-neutral-300'>
          Cost:{' '}
          <strong className='font-medium text-neutral-50 tabular-nums'>
            {usd(Math.round(monthlyCents(gb)))}
          </strong>{' '}
          per month, billed by the hour.
        </p>
        {error && (
          <Note
            tone='error'
            action={
              /credits/i.test(error) && (
                <Button small onClick={() => go('/billing')}>
                  Add credits
                </Button>
              )
            }
          >
            {error}
          </Note>
        )}
      </div>
    </Modal>
  );
}

function Volume({
  volume,
  onDelete,
  go
}: {
  volume: NetworkVolume;
  onDelete: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const users = useMachines('pod').filter((m) => m.networkVolumeId === volume.id);
  const [used, setUsed] = useState<number>();
  useEffect(() => {
    let alive = true;
    const read = async (): Promise<void> => {
      const size = await vfs.usage(volume.volume);
      if (alive) setUsed(size);
    };
    void read().catch(() => undefined);
    return () => void (alive = false);
  }, [volume.volume]);
  return (
    <Card className='p-4'>
      <div className='flex items-start justify-between gap-3'>
        <div className='min-w-0'>
          <h2 className='truncate text-sm font-medium text-neutral-100'>{volume.name}</h2>
          <p className='font-mono text-xs text-neutral-500'>{volume.id}</p>
        </div>
        <IconButton label={`Delete ${volume.name}`} onClick={onDelete}>
          <Trash2 size={15} />
        </IconButton>
      </div>
      <dl className='my-2'>
        <Fact label='Size'>{volume.sizeGb} GB</Fact>
        <Fact label='Used'>{used === undefined ? '' : bytes(used)}</Fact>
        <Fact label='Datacenter'>
          {volume.regionId} ({cityOf(volume.regionId)})
        </Fact>
        <Fact label='Cost'>{usd(Math.round(monthlyCents(volume.sizeGb)))} / month</Fact>
        <Fact label='Created'>{dateOnly(volume.createdAt)}</Fact>
        <Fact label='Pods'>{users.length ? users.map((u) => u.name).join(', ') : 'None'}</Fact>
      </dl>
      <Button className='w-full' onClick={() => go(`/deploy?volume=${volume.id}`)}>
        Deploy Pod with Volume
      </Button>
    </Card>
  );
}

export function Storage({
  startNew,
  go
}: {
  /** Opens with the form for a new volume. */
  startNew?: boolean;
  go: (to: string) => void;
}): React.JSX.Element {
  const volumes = useNetworkVolumes();
  const [creating, setCreating] = useState(!!startNew);
  const [doomed, setDoomed] = useState<NetworkVolume | null>(null);
  const [error, setError] = useState<string | null>(null);
  const add = (
    <Button tone='primary' onClick={() => setCreating(true)}>
      <Plus size={16} /> New Network Volume
    </Button>
  );
  return (
    <Page
      title='Storage'
      about='Network volumes keep data independently of any Pod.'
      action={volumes.length > 0 && add}
    >
      {volumes.length ? (
        <div className='grid grid-cols-1 gap-4 @3xl:grid-cols-2 @7xl:grid-cols-3'>
          {volumes.map((v) => (
            <Volume key={v.id} volume={v} go={go} onDelete={() => (setError(null), setDoomed(v))} />
          ))}
        </div>
      ) : (
        <Empty icon={<HardDrive size={30} />} title='No network volumes' action={add}>
          A network volume is mounted at /workspace and can move from one Pod to the next within its data
          center.
        </Empty>
      )}
      {creating && <Create onClose={() => setCreating(false)} go={go} />}
      <Modal
        open={!!doomed}
        onClose={() => setDoomed(null)}
        title='Delete Network Volume'
        footer={
          <>
            <Button onClick={() => setDoomed(null)}>Cancel</Button>
            <Button
              tone='danger'
              onClick={() => {
                if (!doomed) return;
                const result = cloud.removeVolume(doomed.id);
                if (!result.ok) return setError(result.message ?? 'The volume could not be deleted.');
                audit('Network Volume', 'Delete Network Volume', doomed.name);
                setDoomed(null);
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <div className='grid grid-cols-1 gap-3 text-sm text-neutral-300'>
          <p>
            All data on <strong className='text-neutral-100'>{doomed?.name}</strong> will be permanently
            deleted. This cannot be undone.
          </p>
          {error && <Note tone='error'>{error}</Note>}
        </div>
      </Modal>
    </Page>
  );
}
