import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cloud, mustSku, useNetworkVolumes, useStatusHistory } from '../../engine';
import { cityOf, dateTime, diskRates, gpuLabel, rate, totalVram } from '../shared/labels';
import { Card, Fact } from './kit';
import { STATUS } from './pod-status';
import type { CloudTemplate, Machine } from '@/contracts/compute';

const TIER = { secure: 'Secure Cloud', community: 'Community Cloud', spot: 'Spot', owned: 'Owned' };

export function Details({ pod, template }: { pod: Machine; template?: CloudTemplate }): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const disk = diskRates(pod);
  const volume = useNetworkVolumes().find((v) => v.id === pod.networkVolumeId);
  const history = useStatusHistory(pod.id);
  const env = Object.entries(pod.env ?? {});
  return (
    <>
      <Card className='p-4'>
        <h3 className='mb-1 text-sm font-medium text-neutral-100'>Pod Details</h3>
        <dl>
          <Fact label='GPU'>
            {gpuLabel(pod)} ({totalVram(pod)} GB VRAM)
          </Fact>
          <Fact label='CPU and memory'>
            {pod.vcpus} vCPU / {pod.ramGb} GB RAM
          </Fact>
          <Fact label='Cloud'>{TIER[pod.tier ?? 'secure']}</Fact>
          <Fact label='Location'>
            {pod.regionId} ({cityOf(pod.regionId)})
          </Fact>
          <Fact label='Power limit'>{mustSku(pod.skuId).tdpWatts} W per GPU</Fact>
          <Fact label='Created'>{dateTime(pod.createdAt)}</Fact>
        </dl>
      </Card>
      <Card className='p-4'>
        <h3 className='mb-1 text-sm font-medium text-neutral-100'>Pricing</h3>
        <dl>
          <Fact label='Compute'>{rate(cloud.billedCents(pod))} / hr</Fact>
          <Fact label='Running disk'>{rate(disk.running)} / hr</Fact>
          <Fact label='Exited disk'>{rate(disk.stopped)} / hr</Fact>
        </dl>
      </Card>
      <Card className='p-4'>
        <h3 className='mb-1 text-sm font-medium text-neutral-100'>Container</h3>
        <dl>
          <Fact label='Image'>
            <span className='font-mono text-[13px] break-all'>{pod.image}</span>
          </Fact>
          <Fact label='Template'>{template?.name ?? 'None'}</Fact>
          <Fact label='Container disk'>{pod.containerDiskGb ?? 0} GB</Fact>
          <Fact label={volume ? 'Network volume' : 'Volume disk'}>
            {volume ? `${volume.name} (${volume.sizeGb} GB)` : `${pod.diskGb} GB`} at /workspace
          </Fact>
          {pod.startCommand && (
            <Fact label='Start command'>
              <span className='font-mono text-[13px] break-all'>{pod.startCommand}</span>
            </Fact>
          )}
        </dl>
      </Card>
      <Card className='p-4'>
        <div className='mb-2 flex items-center justify-between'>
          <h3 className='text-sm font-medium text-neutral-100'>Environment Variables</h3>
          {env.length > 0 && (
            <button
              type='button'
              onClick={() => setShown(!shown)}
              className='flex items-center gap-1.5 text-xs text-neutral-400 hover:text-neutral-50'
            >
              {shown ? <EyeOff size={13} /> : <Eye size={13} />} {shown ? 'Hide values' : 'Show values'}
            </button>
          )}
        </div>
        {env.length ? (
          <ul className='grid grid-cols-1 gap-1 font-mono text-[13px]'>
            {env.map(([key, value]) => (
              <li key={key} className='flex min-w-0 gap-2'>
                <span className='shrink-0 text-neutral-400'>{key}</span>
                <span className='truncate text-neutral-200'>{shown ? value : '••••••••'}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-neutral-500'>None set.</p>
        )}
      </Card>
      {history.length > 0 && (
        <Card className='p-4'>
          <h3 className='mb-2 text-sm font-medium text-neutral-100'>Status History</h3>
          <ol className='grid grid-cols-1 gap-1.5 text-[13px]'>
            {[...history]
              .reverse()
              .slice(0, 12)
              .map((change, i) => (
                <li key={`${change.at}-${i}`} className='flex flex-wrap justify-between gap-x-4'>
                  <span className='text-neutral-200'>
                    {STATUS[change.status]}
                    {change.reason && <span className='text-neutral-500'> {change.reason}</span>}
                  </span>
                  <time className='text-neutral-500 tabular-nums'>{dateTime(change.at)}</time>
                </li>
              ))}
          </ol>
        </Card>
      )}
    </>
  );
}
