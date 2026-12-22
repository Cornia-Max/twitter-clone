import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Info } from 'lucide-react';
import { toast } from '@/os/api';
import { cloud, compute, useCredits } from '../../../engine';
import { rate } from '../../shared/labels';
import { Button, Note } from '../kit';
import { podBody } from '../pod-body';
import { audit } from '../state';
import type { CloudOffer, NetworkVolume } from '@/contracts/compute';
import type { Draft } from './draft';

const Line = ({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element => (
  <div className='flex justify-between gap-3'>
    <dt className='text-neutral-400'>{label}</dt>
    <dd className='text-right text-neutral-50 tabular-nums'>{children}</dd>
  </div>
);

/** The bill before it starts, and the button that starts it. */
export function Summary({
  draft,
  offer,
  disks,
  volume,
  onRefused,
  go
}: {
  draft: Draft;
  offer?: CloudOffer;
  /** Cents per hour. */
  disks: { running: number; stopped: number };
  volume?: NetworkVolume;
  onRefused: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const { balanceCents, burnRateCents, spendLimitCents } = useCredits();
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { template, body } = draft;
  const gpu = offer ? cloud.priceOf(offer) : 0;
  const total = offer ? gpu + disks.running : 0;
  const jupyter = draft.jupyter && /(^|,)\s*8888\/http/.test(body.ports);

  const deploy = async (): Promise<void> => {
    if (!offer) return;
    const parsed = podBody(body, { ssh: draft.ssh, jupyter });
    if (!parsed.ok) return setError(parsed.message);
    if (!draft.name.trim()) return setError('Pod name is required.');
    setBusy(true);
    setError(null);
    const result = await compute.rent(offer.id, {
      name: draft.name,
      image: body.image,
      diskGb: volume ? 0 : body.volumeGb,
      containerDiskGb: body.containerDiskGb,
      templateId: template.id,
      networkVolumeId: volume?.id,
      env: parsed.env,
      ports: parsed.ports,
      startCommand: body.startCommand || undefined,
      sshKeyIds: draft.ssh ? undefined : []
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      onRefused();
      return;
    }
    audit('Pod', draft.spot ? 'Deploy Spot Pod' : 'Deploy On-Demand Pod', result.machine.name);
    toast(`${result.machine.name} is being deployed`);
    go(`/pods/${result.machine.id}`);
  };
  const credits = (
    <Button small onClick={() => go('/billing')}>
      Add credits
    </Button>
  );

  return (
    <aside
      aria-label='Summary'
      className='grid grid-cols-1 gap-1.5 rounded-[3.5px] border border-(--rp-line) bg-(--rp-card) p-3.5 text-xs leading-[17.5px] @5xl:sticky @5xl:top-[21px]'
    >
      <p className='text-neutral-400'>Deploying</p>
      <h2 className='truncate text-[17.5px] leading-6 font-semibold text-neutral-50'>{template.name}</h2>
      <p className='mt-4 text-neutral-400'>Total / hour</p>
      <p className='text-[21px] leading-7 font-semibold text-neutral-50 tabular-nums'>
        {rate(total)} <span className='text-[15.75px] font-normal'>USD</span>
      </p>
      <p
        className='flex items-center gap-1 text-neutral-400'
        title='Charged while the Pod runs. Stopped Pods pay only for their volume.'
      >
        Billed per millisecond <Info size={12} aria-hidden />
      </p>
      <button
        type='button'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className='mt-3.5 flex items-center justify-between text-neutral-400 outline-none focus-visible:text-neutral-50'
      >
        Breakdown
        <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <dl className='grid grid-cols-1 gap-[7px]'>
          <Line label='Total disk'>{body.containerDiskGb + (volume ? volume.sizeGb : body.volumeGb)} GB</Line>
          <Line label={draft.spot ? 'GPU cost (Spot)' : 'GPU cost'}>{rate(gpu)}/hour</Line>
          {offer && gpu < offer.hourlyCents && (
            <Line label='Reserved for you'>instead of {rate(offer.hourlyCents)}/hour</Line>
          )}
          <Line label={body.volumeGb && !volume ? 'Disk cost' : 'Container disk cost'}>
            {rate(disks.running)}/hour
          </Line>
          {disks.stopped > 0 && <Line label='While stopped'>{rate(disks.stopped)}/hour</Line>}
          {offer && (
            <>
              <Line label='RAM, vCPU'>
                {offer.ramGb} GB, {offer.vcpus} vCPU
              </Line>
              <Line label='Location'>{offer.regionId}</Line>
            </>
          )}
        </dl>
      )}
      {error && (
        <Note tone='error' className='mt-2' action={/balance/i.test(error) && credits}>
          {error}
        </Note>
      )}
      {!error && offer && balanceCents < total && (
        <Note tone='warning' className='mt-2' action={credits}>
          You need at least one hour of runtime ({rate(total)}) in credits to deploy this Pod.
        </Note>
      )}
      {!error && offer && burnRateCents + total > spendLimitCents && (
        <Note tone='warning' className='mt-2'>
          This Pod would exceed your spend limit of {rate(spendLimitCents)} per hour.
        </Note>
      )}
      <Button
        tone='primary'
        className='mt-2 h-[35px]! w-full font-semibold'
        busy={busy}
        disabled={!offer || offer.available < 1}
        onClick={() => void deploy()}
      >
        Deploy Pod
      </Button>
      {!offer && <p className='text-center text-neutral-400'>Select compute to deploy</p>}
    </aside>
  );
}
