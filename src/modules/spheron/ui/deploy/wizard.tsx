import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ArrowRight, Bell, PackageX } from 'lucide-react';
import { service } from '@/kernel/services';
import { toast } from '@/os/api';
import { Spinner } from '@/ui/spinner';
import { SERVICE } from '../../engine/account';
import { deploy } from '../../engine/deploy';
import { useMarket } from '../hooks';
import { css } from '../kit/theme';
import { Empty, LinkButton, Modal, Note, Outline, Primary } from '../kit/controls';
import { PageHead } from '../kit/panel';
import { cash, moment, rate } from '../labels';
import { Access } from './access';
import { Configure } from './configure';
import { chosenKey, clearDraft, draft, maxCents, pick, timersOf } from './draft';
import { NotifyDialog } from './notify';
import { Summary } from './summary';
import type { Id } from '@/contracts/common';
import type { VmOffer } from '../../engine/catalog';
import type { FieldError } from './access';

type Go = (to: string, options?: { replace?: boolean }) => void;
type Step = 'configure' | 'ssh';
const STEPS: { id: Step; label: string }[] = [
  { id: 'configure', label: 'Configure' },
  { id: 'ssh', label: 'SSH Key' }
];

export function Wizard({
  offerId,
  query,
  go
}: {
  offerId: Id;
  query: URLSearchParams;
  go: Go;
}): React.JSX.Element {
  const market = useMarket();
  const d = draft.use((s) => s);
  const step: Step = query.get('step') === 'ssh' ? 'ssh' : 'configure';
  const offer = market.offers.find((o) => o.id === offerId && o.available > 0);
  const [error, setError] = useState<FieldError | null>(null);
  const [short, setShort] = useState<{ need: number; have: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (offer && draft.get().offerId !== offer.id) pick(offer);
  }, [offer]);
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'start' });
  }, [step]);
  // On a phone the field that is wrong is a long way above the button.
  useEffect(() => {
    if (error)
      top.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [error]);

  const to = (id: Id, next: Step = step): string =>
    `/deploy/${encodeURIComponent(id)}${next === 'ssh' ? '?step=ssh' : ''}`;
  const head = (
    <PageHead
      title='Deploy GPUs'
      hint='Configure, deploy, and scale your GPU instances with our streamlined wizard.'
    />
  );
  if (market.loading)
    return (
      <>
        {head}
        <div className='grid place-items-center py-24'>
          <Spinner size={26} color='var(--accent)' />
        </div>
      </>
    );

  if (!offer) {
    const gone = d.offerId === offerId ? { gpuType: d.gpuType, gpuName: d.gpuName } : null;
    const others = gone ? market.offers.filter((o) => o.available > 0 && o.vm.gpuType === gone.gpuType) : [];
    const next = others.sort((a, b) => a.hourlyCents - b.hourlyCents)[0] as VmOffer | undefined;
    return (
      <>
        {head}
        <div className='mt-8'>
          <Empty
            icon={<PackageX size={18} />}
            title='This offer is no longer available'
            action={
              <div className='flex flex-wrap justify-center gap-2.5'>
                {next && (
                  <Primary icon={<span />} onClick={() => go(to(next.id), { replace: true })}>
                    Use {next.vm.operatorName} at {rate(next.hourlyCents)}/hr
                  </Primary>
                )}
                {gone && !next && (
                  <Primary icon={<Bell size={14} />} onClick={() => setAsking(true)}>
                    Notify me
                  </Primary>
                )}
                <Outline className='h-9' onClick={() => go('/deploy')}>
                  Browse all GPUs
                </Outline>
              </div>
            }
          >
            {next
              ? `Somebody else took it. There ${others.length === 1 ? 'is 1 more offer' : `are ${others.length} more offers`} with ${gone?.gpuName}. Your other settings are kept.`
              : gone
                ? `${gone.gpuName} just sold out. We can tell you when it is back.`
                : 'It was sold out or taken off the list. Pick another one from the catalogue.'}
          </Empty>
        </div>
        <NotifyDialog
          gpu={asking && gone ? { ...gone, vramGb: 0, gpuCounts: [] } : null}
          onClose={() => setAsking(false)}
        />
      </>
    );
  }

  const group = market.groups.find((g) => g.offers.some((o) => o.id === offer.id));
  const keys = service('cloud').sshKeys(SERVICE);
  const launch = async (): Promise<void> => {
    const maximum = maxCents(d, offer);
    if (maximum === null) return setError({ field: 'maxHourlyRate', text: 'Enter a price above $0.' });
    setBusy(true);
    setError(null);
    const result = await deploy({
      offer,
      name: d.name,
      os: offer.vm.osOptions.includes(d.os) ? d.os : offer.vm.osOptions[0],
      sshKeyId: chosenKey(d, keys)?.id,
      startup: offer.vm.startupScripts ? d.script : '',
      volumeId: d.volumeId ?? undefined,
      timers: timersOf(d),
      maxHourlyCents: maximum
    });
    setBusy(false);
    if (result.ok) {
      toast('Deployment Started');
      clearDraft();
      return go(`/instances/${result.machine.id}`, { replace: true });
    }
    if (result.code === 'insufficient_credits' && result.requiredCents !== undefined)
      return setShort({ need: result.requiredCents, have: result.balanceCents ?? 0 });
    if (result.code === 'offer_unavailable') await market.reload();
    setError({ field: fieldOf(result.field, result.message), text: result.message });
  };
  const shown = error && [
    'sshKeyId',
    'stopAfterHours',
    'terminateIfCannotStop',
    'terminateAt',
    'maxHourlyRate'
  ];
  const loose = error && !shown?.includes(error.field) ? error.text : null;

  return (
    <div ref={top} className='scroll-mt-20'>
      {head}
      <div className='mt-6 flex flex-wrap items-center gap-x-5 gap-y-3'>
        <LinkButton className='flex items-center gap-1.5 text-xs' onClick={() => go('/deploy')}>
          <ArrowLeft size={13} /> All GPUs
        </LinkButton>
        <ol className='flex items-center gap-2 font-mono text-xs'>
          {STEPS.map(({ id, label }, i) => (
            <li key={id} className='flex items-center gap-2'>
              {i > 0 && <span aria-hidden className='h-px w-6 bg-(--line)' />}
              <button
                type='button'
                aria-current={id === step ? 'step' : undefined}
                onClick={() => go(to(offer.id, id), { replace: true })}
                className='flex cursor-pointer items-center gap-2 outline-none focus-visible:underline'
              >
                <span
                  className={cn(
                    'grid h-6 w-7 place-items-center text-[11px]',
                    id === step ? cn(css.blue, 'text-white') : 'bg-(--raised) text-(--muted)'
                  )}
                >{`0${i + 1}`}</span>
                <span className={id === step ? '' : 'text-(--muted)'}>{label}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <div className='mt-7 grid items-start gap-7 @4xl:grid-cols-[minmax(0,1fr)_320px]'>
        <div className='min-w-0'>
          {step === 'configure' && group ? (
            <Configure
              group={group}
              offer={offer}
              go={go}
              onOffer={(next) => {
                pick(next);
                go(to(next.id), { replace: true });
              }}
            />
          ) : (
            <Access offer={offer} error={error} />
          )}
        </div>
        <div className='grid gap-4 @4xl:sticky @4xl:top-6'>
          {!market.live && (
            <Note tone='amber'>
              The live offer list cannot be reached. You see the last known price from {moment(market.at)}.
            </Note>
          )}
          {loose && <Note tone='red'>{loose}</Note>}
          <Summary offer={offer} onAddCredits={() => go('/billing')}>
            <Outline
              className='h-10'
              onClick={() =>
                step === 'ssh' ? go(to(offer.id, 'configure'), { replace: true }) : go('/deploy')
              }
            >
              Back
            </Outline>
            {step === 'configure' ? (
              <Primary
                className='h-10 px-3'
                icon={<span />}
                onClick={() => go(to(offer.id, 'ssh'), { replace: true })}
              >
                Next <ArrowRight aria-hidden size={14} />
              </Primary>
            ) : (
              <Primary className='h-10 px-3' busy={busy} onClick={() => void launch()}>
                Deploy Instance
              </Primary>
            )}
          </Summary>
        </div>
      </div>
      <Modal
        open={!!short}
        onClose={() => setShort(null)}
        title='Insufficient credits'
        hint={
          short &&
          `You have ${cash(short.have)} and need at least ${rate(short.need)} for the minimum runtime of ${Math.max(offer.vm.minimumMinutes, 20)} minutes. What you filled in here is kept.`
        }
        footer={
          <>
            <Outline className='h-9' onClick={() => setShort(null)}>
              Cancel
            </Outline>
            <Primary
              onClick={() => {
                setShort(null);
                go('/billing');
              }}
            >
              Add credits
            </Primary>
          </>
        }
      />
    </div>
  );
}

/** The timers answer without naming their field. */
function fieldOf(field: string | undefined, message: string): string {
  if (field) return field;
  if (/hours|cannot be stopped/i.test(message)) return 'stopAfterHours';
  return /from now/i.test(message) ? 'terminateAt' : '';
}
