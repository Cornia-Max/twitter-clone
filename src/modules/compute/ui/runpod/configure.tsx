import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { compute, mustSku, useCredits, useSshKeys } from '../../engine';
import { cityOf, diskRates, rate, skuName, totalVram } from '../shared/labels';
import { formatEnv } from './catalogue';
import { Button, Card, Checkbox, Fact, Field, Input, Note } from './kit';
import { podBody } from './pod-body';
import { audit } from './state';
import { TemplateFields, TemplatePicker } from './template-fields';
import type { CloudOffer, CloudTemplate, NetworkVolume } from '@/contracts/compute';
import type { PodBody } from './pod-body';
import type { CloudKind } from './catalogue';

const bodyOf = (template: CloudTemplate): PodBody => ({
  image: template.image,
  containerDiskGb: template.containerDiskGb,
  volumeGb: template.volumeGb,
  ports: template.ports,
  env: formatEnv(template.env),
  startCommand: template.startCommand ?? ''
});

/** Second half of the deploy page: GPU count, pricing, template, disks, keys, and the bill before it starts. */
export function Configure({
  title,
  skuId,
  cloudKind,
  offers,
  volume,
  templates,
  templateId,
  spendLimitCents,
  onSoldOut,
  go
}: {
  title: string;
  skuId: string;
  cloudKind: CloudKind;
  offers: CloudOffer[];
  volume?: NetworkVolume;
  templates: CloudTemplate[];
  templateId?: string;
  spendLimitCents: number;
  onSoldOut: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const keys = useSshKeys();
  const { balanceCents, burnRateCents } = useCredits();
  const root = useRef<HTMLDivElement>(null);
  const sku = mustSku(skuId);
  const first =
    templates.find((t) => t.id === templateId) ??
    templates.find((t) => t.official && t.category === (sku.vendor === 'AMD' ? 'AMD' : 'NVIDIA')) ??
    templates[0];
  const [template, setTemplate] = useState(first);
  const [body, setBody] = useState(() => bodyOf(first));
  const [custom, setCustom] = useState(false);
  const [picking, setPicking] = useState(false);
  const [name, setName] = useState('');
  const [count, setCount] = useState(1);
  const [spot, setSpot] = useState(false);
  const [ssh, setSsh] = useState(true);
  const [jupyter, setJupyter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    root.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const find = (tier: CloudOffer['tier'], n: number): CloudOffer | undefined =>
    offers.find((o) => o.skuId === skuId && o.tier === tier && o.gpuCount === n);
  const onDemand = find(cloudKind, count);
  const spotOffer = find('spot', count);
  const offer = spot ? spotOffer : onDemand;
  const disks = diskRates({
    diskGb: body.volumeGb,
    containerDiskGb: body.containerDiskGb,
    networkVolumeId: volume?.id
  });
  const total = (offer?.hourlyCents ?? 0) + disks.running;
  const hasJupyter = /(^|,)\s*8888\/http/.test(body.ports);

  const deploy = async (): Promise<void> => {
    if (!offer) return;
    const parsed = podBody(body, { ssh, jupyter: jupyter && hasJupyter });
    if (!parsed.ok) return setError(parsed.message);
    setBusy(true);
    setError(null);
    const result = await compute.rent(offer.id, {
      name: name || template.name.replace(/\s+/g, '-').toLowerCase(),
      image: body.image,
      diskGb: volume ? 0 : body.volumeGb,
      containerDiskGb: body.containerDiskGb,
      templateId: template.id,
      networkVolumeId: volume?.id,
      env: parsed.env,
      ports: parsed.ports,
      startCommand: body.startCommand || undefined,
      sshKeyIds: ssh ? undefined : []
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      onSoldOut();
      return;
    }
    audit('Pod', spot ? 'Deploy Spot Pod' : 'Deploy On-Demand Pod', result.machine.name);
    toast(`${result.machine.name} is being deployed`);
    go(`/pods/${result.machine.id}`);
  };

  return (
    <div ref={root} className='mt-8 grid grid-cols-1 scroll-mt-4 gap-5'>
      <h2 className='border-t border-[#262626] pt-6 text-lg font-medium text-neutral-50'>
        Configure deployment: {title}
      </h2>
      <div className='grid grid-cols-1 items-start gap-5 @5xl:grid-cols-[1fr_340px]'>
        <div className='grid grid-cols-1 min-w-0 gap-5'>
          <Card className='grid grid-cols-1 gap-4 p-4'>
            <Field label='Pod name'>
              <Input
                name='pod-name'
                placeholder={template.name.replace(/\s+/g, '-').toLowerCase()}
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <div className='flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#2c2c2c] bg-[#121212] p-3'>
              <div className='min-w-0 flex-1 basis-48'>
                <span className='block text-xs text-neutral-500'>Pod Template</span>
                <span className='block truncate text-sm text-neutral-100'>{template.name}</span>
                <span className='block truncate font-mono text-xs text-neutral-500'>{body.image}</span>
              </div>
              <div className='flex gap-2'>
                <Button onClick={() => setPicking(true)}>Change Template</Button>
                <Button aria-expanded={custom} onClick={() => setCustom(!custom)}>
                  {custom ? 'Done' : 'Edit'}
                </Button>
              </div>
            </div>
            {custom && <TemplateFields value={body} onChange={setBody} volume={volume} />}
          </Card>

          <Card className='grid grid-cols-1 gap-4 p-4'>
            <div>
              <h3 className='mb-2 text-[13px] font-medium text-neutral-200'>GPU Count</h3>
              <div role='radiogroup' aria-label='GPU count' className='flex flex-wrap gap-2'>
                {[1, 2, 4, 8].map((n) => {
                  const there = find(cloudKind, n) ?? find('spot', n);
                  const free = !!there && there.available > 0;
                  return (
                    <button
                      key={n}
                      type='button'
                      role='radio'
                      aria-checked={n === count}
                      disabled={!free}
                      title={free ? undefined : 'Not available on one host right now'}
                      onClick={() => setCount(n)}
                      className={cn(
                        'h-9 min-w-12 rounded-[5px] border text-sm outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-35',
                        n === count
                          ? 'border-violet-500 bg-[#1f1833] text-white'
                          : 'border-[#363636] bg-[#121212] text-neutral-300 enabled:hover:border-[#555]'
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <h3 className='mb-2 text-[13px] font-medium text-neutral-200'>Instance Pricing</h3>
              <div
                role='radiogroup'
                aria-label='Instance pricing'
                className='grid grid-cols-1 gap-2 @lg:grid-cols-2'
              >
                {(
                  [
                    [
                      'On-Demand',
                      onDemand,
                      false,
                      'Non-interruptible. Pay as you go, with costs based on actual usage time.'
                    ],
                    [
                      'Spot',
                      spotOffer,
                      true,
                      'Interruptible at any time: stopped with 5 seconds notice when someone needs the GPU.'
                    ]
                  ] as const
                ).map(([label, o, isSpot, about]) => (
                  <button
                    key={label}
                    type='button'
                    role='radio'
                    aria-checked={spot === isSpot}
                    disabled={!o || o.available < 1}
                    onClick={() => setSpot(isSpot)}
                    className={cn(
                      'rounded-md border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-violet-500 disabled:opacity-40',
                      spot === isSpot
                        ? 'border-violet-500 bg-[#1f1833]'
                        : 'border-[#363636] bg-[#121212] enabled:hover:border-[#555]'
                    )}
                  >
                    <span className='flex justify-between gap-2 text-sm font-medium text-neutral-100'>
                      {label}
                      <span className='tabular-nums'>{o ? `${rate(o.hourlyCents)}/hr` : 'Unavailable'}</span>
                    </span>
                    <span className='mt-1 block text-xs leading-4.5 text-neutral-400'>{about}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className='grid grid-cols-1 gap-3'>
              <Checkbox checked={ssh} onChange={setSsh}>
                SSH Terminal Access
              </Checkbox>
              <Checkbox checked={jupyter && hasJupyter} onChange={setJupyter}>
                <span className={cn(!hasJupyter && 'text-neutral-500')}>
                  Start Jupyter Notebook{!hasJupyter && ' (this template does not expose port 8888)'}
                </span>
              </Checkbox>
            </div>
            {ssh && keys.length === 0 && (
              <Note
                action={
                  <Button small onClick={() => go('/settings#ssh')}>
                    Add a key
                  </Button>
                }
              >
                You have no SSH public key saved. You can deploy without one and use the web terminal; a key
                added later only reaches new Pods.
              </Note>
            )}
          </Card>
        </div>

        <Card className='grid grid-cols-1 gap-4 p-4 @5xl:sticky @5xl:top-4'>
          <div>
            <h3 className='mb-1 text-sm font-medium text-neutral-100'>Pricing Summary</h3>
            <dl>
              <Fact label={spot ? 'GPU Cost (Spot)' : 'GPU Cost'}>
                {offer ? `${rate(offer.hourlyCents)} / hr` : 'Unavailable'}
              </Fact>
              <Fact label='Running Pod Disk Cost'>{rate(disks.running)} / hr</Fact>
              <Fact label='Exited Pod Disk Cost'>{rate(disks.stopped)} / hr</Fact>
            </dl>
          </div>
          <div>
            <h3 className='mb-1 text-sm font-medium text-neutral-100'>Pod Summary</h3>
            <dl>
              <Fact label='GPU'>
                {count}x {skuName(skuId)} ({sku.vramGb * count} GB VRAM)
              </Fact>
              {offer && (
                <>
                  <Fact label='RAM'>
                    {offer.ramGb} GB RAM / {offer.vcpus} vCPU
                  </Fact>
                  <Fact label='Location'>
                    {offer.regionId} ({cityOf(offer.regionId)})
                  </Fact>
                </>
              )}
              <Fact label='Total Disk'>
                {body.containerDiskGb + (volume ? volume.sizeGb : body.volumeGb)} GB
              </Fact>
            </dl>
            <p className='mt-1 text-xs text-neutral-500'>
              {body.containerDiskGb} GB container disk is cleared when the Pod stops.{' '}
              {volume
                ? `/workspace lives on ${volume.name}.`
                : body.volumeGb > 0
                  ? `${body.volumeGb} GB volume disk at /workspace is kept.`
                  : 'Without a volume disk nothing survives a stop.'}
            </p>
          </div>
          {error && (
            <Note
              tone='error'
              action={
                /balance/i.test(error) && (
                  <Button small onClick={() => go('/billing')}>
                    Add credits
                  </Button>
                )
              }
            >
              {error}
            </Note>
          )}
          {!error && balanceCents < total && (
            <Note
              tone='warning'
              action={
                <Button small onClick={() => go('/billing')}>
                  Add credits
                </Button>
              }
            >
              You need at least one hour of runtime ({rate(total)}) in credits to deploy this Pod.
            </Note>
          )}
          {!error && burnRateCents + total > spendLimitCents && (
            <Note
              tone='warning'
              action={
                <Button small onClick={() => go('/billing')}>
                  Raise limit
                </Button>
              }
            >
              This Pod would exceed your spend limit of {rate(spendLimitCents)} per hour.
            </Note>
          )}
          <Button
            tone='primary'
            className='h-10! w-full'
            busy={busy}
            disabled={!offer}
            onClick={() => void deploy()}
          >
            {spot ? 'Deploy Spot' : 'Deploy On-Demand'}
          </Button>
          <p className='text-center text-xs text-neutral-500'>
            {totalVram({ skuId, gpuCount: count })} GB VRAM for {rate(total)}/hr while running
          </p>
        </Card>
      </div>
      <TemplatePicker
        open={picking}
        templates={templates}
        current={template.id}
        onClose={() => setPicking(false)}
        onPick={(t) => {
          setTemplate(t);
          setBody(bodyOf(t));
          setPicking(false);
        }}
      />
    </div>
  );
}
