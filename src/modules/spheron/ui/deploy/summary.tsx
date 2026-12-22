import { count } from '@/ui/format';
import { HOUR } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { regionName } from '../../engine/catalog';
import { minimumCents } from '../../engine/deploy';
import { isSpot, perGpu } from '../../engine/filters';
import { useBalance } from '../hooks';
import { LinkButton } from '../kit/controls';
import { VendorMark } from '../kit/icons';
import { Caps, Panel, Square } from '../kit/panel';
import { cash, moment, rate, span } from '../labels';
import { draft } from './draft';
import type { ReactNode } from 'react';
import type { VmOffer } from '../../engine/catalog';

export const Line = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <div className='flex items-baseline justify-between gap-4 py-1.5 text-xs'>
    <dt className='shrink-0 text-(--muted)'>{label}</dt>
    <dd className='min-w-0 text-right break-words'>{children}</dd>
  </div>
);

export function Summary({
  offer,
  onAddCredits,
  children
}: {
  offer: VmOffer;
  onAddCredits: () => void;
  /** The buttons. */
  children: ReactNode;
}): React.JSX.Element {
  const os = draft.use((s) => s.os) || offer.vm.osOptions[0];
  const { balanceCents, burnCents } = useBalance();
  const short = balanceCents < minimumCents(offer);
  const price = service('cloud').priceOf(offer);
  const lasts = (balanceCents / (price + burnCents)) * HOUR;
  return (
    <Panel className='p-5'>
      <p className='flex items-center gap-2'>
        <Square />
        <Caps>Order Summary</Caps>
      </p>
      <p className='mt-1.5 text-xs text-(--muted)'>Live preview of your GPU instance</p>
      <p className='mt-5 flex items-baseline gap-1.5 font-mono'>
        <span className='text-[34px] leading-none'>{rate(price)}</span>
        <span className='text-xs text-(--muted)'>/hr</span>
        <span className='ml-auto text-xs text-(--muted)'>{rate(price * 168)} / week</span>
      </p>
      {price < offer.hourlyCents && (
        <p className='mt-1.5 text-[11px] text-(--good)'>
          Your agreed price. List price {rate(offer.hourlyCents)}/hr.
        </p>
      )}
      {offer.gpuCount > 1 && price === offer.hourlyCents && (
        <p className='mt-1.5 font-mono text-[11px] text-(--muted)'>{rate(perGpu(offer))} per GPU</p>
      )}
      {!offer.live && offer.priceAsOf && (
        <p className='mt-1.5 text-[11px] text-(--warn)'>Last known price, {moment(offer.priceAsOf)}</p>
      )}
      <div className='mt-5 border-y border-(--hair) py-3 text-xs'>
        <p className='flex items-baseline justify-between'>
          <span className='text-(--muted)'>Current Balance</span>
          <span className={`font-mono text-sm ${short ? 'text-(--warn)' : 'text-(--good)'}`}>
            {cash(balanceCents)}
          </span>
        </p>
        <p className='mt-1.5 leading-5 text-(--muted)'>
          {short ? (
            <>
              This instance needs {rate(minimumCents(offer))} for its first{' '}
              {Math.max(offer.vm.minimumMinutes, 20)} minutes.{' '}
              <LinkButton onClick={onAddCredits}>Add credits</LinkButton>
            </>
          ) : Number.isFinite(lasts) ? (
            `Covers about ${span(lasts)} at this rate.`
          ) : (
            'Nothing is charged for it.'
          )}
        </p>
      </div>
      <dl className='py-2.5'>
        <Line label='GPU'>
          <span className='inline-flex items-center gap-2 font-mono'>
            <VendorMark gpu={offer.vm.gpuType} />
            {offer.gpuCount}x {offer.vm.gpuName}
          </span>
        </Line>
        <Line label='CPU and memory'>
          {offer.vcpus} vCPUs, {offer.ramGb} GB
        </Line>
        <Line label='Location'>{regionName(offer.vm.cluster)}</Line>
        <Line label='OS'>{os}</Line>
        <Line label='Storage'>{count(offer.vm.storageGb)} GB, Included</Line>
        <Line label='Provider'>{offer.vm.operatorName}</Line>
        <Line label='Type'>
          {isSpot(offer) ? 'Spot' : 'Dedicated'} {offer.vm.bareMetal ? 'Bare Metal' : 'VM'}
        </Line>
      </dl>
      <div className='mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-2.5'>{children}</div>
    </Panel>
  );
}
